import type { Note } from 'opensheetmusicdisplay';
import { linkNotes, makeExcerpt, type Excerpt } from '../correct/excerpt';
import { CorrectionError, ScoreCorrector, chordOf, isRest, midiOfNote, nameOfNote } from '../correct/score-corrector';
import { readScoreFile, writeScoreFile } from '../correct/score-file';
import { MidiInput, MidiUnavailableError } from '../midi/midi';
import { SoundChooser } from '../midi/sound';
import { Player, type PlayerState } from '../score/player';
import { ScoreView } from '../score/score-view';
import { getFile, getScore, revertCorrection, saveCorrection } from '../storage/library';
import { $, appRoot, base, button } from '../ui/dom';
import { homeLink, icon, labelled, setIcon } from '../ui/icons';
import { VirtualKeyboard } from '../ui/keyboard';
import { errorText, plural } from '../text';
import { urlOf } from '../views';

/**
 * Écran Corriger : changer, ajouter ou supprimer des notes d'une partition existante, directement dans son fichier.
 * Seul un extrait est dessiné, pour que chaque correction s'affiche vite. Écran à part, avec son propre code : rien
 * n'en est chargé par la lecture ni par les exercices.
 */
const query = new URLSearchParams(location.search);
const scoreId = query.get('id') ?? '';
/** Mesures dessinées, et combien le sont avant celle qu'on corrige. */
const SHOWN = 8;
const BEFORE = 2;

const app = appRoot();
document.body.classList.add('score-page');
app.innerHTML = `
  <div class="topbar">
    <header class="toolbar">
      ${homeLink('Accueil : retour à la bibliothèque (les corrections sont enregistrées au fur et à mesure)')}
      <a id="open-score" class="button icon-button" href="#" ${labelled('Partition', 'Retour à l’écran Partition')}>${icon('score')}</a>
      <span class="separator"></span>
      <button id="undo" type="button" class="icon-button" ${labelled('Annuler', 'Annuler la dernière correction (Ctrl+Z)')} disabled>${icon('undo')}</button>
      <button id="redo" type="button" class="icon-button" ${labelled('Rétablir', 'Rétablir la correction annulée (Ctrl+Y)')} disabled>${icon('redo')}</button>
      <button id="listen" type="button" class="icon-button" ${labelled('Écouter', 'Écouter la mesure en boucle (P)')}>${icon('play')}</button>
      <span class="separator"></span>
      <button id="zoom-out" type="button" class="icon-button" ${labelled('Zoom arrière', 'Zoom arrière (-)')}>${icon('zoomOut')}</button>
      <span id="zoom" class="value"></span>
      <button id="zoom-in" type="button" class="icon-button" ${labelled('Zoom avant', 'Zoom avant (+)')}>${icon('zoomIn')}</button>
      <span class="separator"></span>
      <button id="connect" type="button" class="icon-button" ${labelled('Piano', 'Connecter le piano (MIDI)')}>${icon('plug')}</button>
      <a class="button icon-button" href="${urlOf('aide', { hash: 'corriger' })}" ${labelled('Aide', 'Aide de l’écran Corriger')}>${icon('help')}</a>
    </header>
    <div class="subbar correct-bar">
      <span class="group">
        <button id="back" type="button" title="Mesures précédentes (Page préc.)">◀ Mesures</button>
        <span id="range" class="value"></span>
        <button id="forward" type="button" title="Mesures suivantes (Page suiv.)">Mesures ▶</button>
      </span>
      <span class="group">
        <button id="add" type="button" aria-pressed="false" title="Chaque touche jouée s’ajoute à l’accord de la note choisie (A)">Ajouter à l’accord</button>
        <button id="delete" type="button" title="Supprimer la note choisie (Suppr)">Supprimer</button>
        <button id="flip" type="button" title="Changer l’écriture : do♯ ↔ ré♭ (F)">♯ ↔ ♭</button>
      </span>
      <span id="done" class="group correct-done" hidden>
        <span id="done-list"></span>
        <button id="revert" type="button" title="Effacer toutes les corrections de cette partition">Revenir à l’original</button>
      </span>
    </div>
  </div>
  <p id="status" class="status" role="status">Chargement…</p>
  <main id="score" class="score"></main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const status = $<HTMLParagraphElement>('status');
let excerpt: Excerpt | undefined;
let links = new Map<Note, Element>();
const view = new ScoreView($('score'), {
  onSheet: (sheet) => {
    links = linkNotes(sheet, excerpt?.sources ?? []);
    sheet.Title = undefined as unknown as typeof sheet.Title; // pas de titre au-dessus d'un extrait : il est dans la ligne d'état
  },
});
const keyboard = new VirtualKeyboard($('keyboard'));
const midi = new MidiInput();
const sounds = new SoundChooser(midi);
const listenButton = $<HTMLButtonElement>('listen');
const player = new Player(view, showPlayer);

let title = '';
let corrector: ScoreCorrector | undefined;
/** Note choisie, dans le fichier : elle survit aux dessins successifs. */
let selected: Element | undefined;
/** Rang de la première mesure dessinée, et de celle qu'on corrige. */
let first = 0;
let current = 0;
let adding = false;
let rendering: Promise<void> = Promise.resolve();

/** Redessine l'extrait, puis remontre la note choisie. */
function render(): Promise<void> {
  rendering = rendering.then(async () => {
    if (!corrector) return;
    excerpt = makeExcerpt(corrector.doc, first, first + SHOWN - 1);
    try {
      await view.load(excerpt.xml);
    } catch (error) {
      showError(`Affichage impossible : ${errorText(error)}`);
      return;
    }
    showSelection();
  });
  return rendering;
}

function showSelection(): void {
  const chain = new Set(selected ? chainOf(selected) : []);
  view.setSelection(new Set([...links].filter(([, source]) => chain.has(source)).map(([note]) => note)));
  if (view.isLoaded) view.goToMeasureIndex(current - first);
  showState();
}

/** Une note et celles que des liaisons de durée prolongent : une seule note pour l'oreille, corrigée en entier. */
function chainOf(source: Element): Element[] {
  const note = [...links].find(([, element]) => element === source)?.[0];
  const tied = note?.NoteTie?.Notes.map((other) => links.get(other)) ?? [];
  if (tied.length < 2 || !tied.includes(source)) return [source];
  if (tied.some((element) => !element)) throw new CorrectionError('Note liée non retrouvée dans le fichier : pas modifiable ici.');
  return tied as Element[];
}

/** La liaison sort de l'extrait : la note ne serait changée qu'en partie. */
function leavesExcerpt(chain: Element[]): boolean {
  const tie = (note: Element, type: string) => [...note.children].some((node) => node.localName === 'tie' && node.getAttribute('type') === type);
  const last = chain.at(-1)!;
  return (tie(chain[0], 'stop') && first > 0 && corrector!.rankOf(chain[0]) === first) || (tie(last, 'start') && corrector!.rankOf(last) === first + SHOWN - 1);
}

function showError(message: string): void {
  status.textContent = message;
  status.classList.add('error');
}

function showState(): void {
  refreshKeyboard();
  $('zoom').textContent = `${Math.round(view.zoom * 100)} %`;
  if (!corrector) return;
  const last = Math.min(first + SHOWN, corrector.measureCount) - 1;
  $('range').textContent = `${corrector.measureName(first)} à ${corrector.measureName(last)}`;
  $<HTMLButtonElement>('back').disabled = first === 0;
  $<HTMLButtonElement>('forward').disabled = last >= corrector.measureCount - 1;
  $<HTMLButtonElement>('undo').disabled = !corrector.canUndo;
  $<HTMLButtonElement>('redo').disabled = !corrector.canRedo;
  $<HTMLButtonElement>('delete').disabled = !selected || isRest(selected);
  $<HTMLButtonElement>('flip').disabled = !selected || isRest(selected);
  $<HTMLButtonElement>('add').disabled = !selected;
  $('add').classList.toggle('active', adding);
  $('add').setAttribute('aria-pressed', String(adding));

  const { corrected } = corrector;
  $('done').hidden = corrected.length === 0;
  $('done-list').replaceChildren(
    `${plural(corrected.length, 'mesure corrigée', 'mesures corrigées')} : `,
    ...corrected.map((rank) => button(corrector!.measureName(rank), () => goTo(rank))),
  );

  status.classList.remove('error');
  if (!selected) {
    status.textContent = `« ${title} » · touche la note à corriger`;
    return;
  }
  const chord = chordOf(selected);
  const where = `mesure ${corrector.measureName(corrector.rankOf(selected))}`;
  const inChord = chord.length > 1 ? `, dans l’accord ${chord.map(nameOfNote).join(' ')}` : '';
  const hint = adding ? 'joue les notes à ajouter' : isRest(selected) ? 'joue la note à écrire à sa place' : 'joue la bonne note pour la remplacer';
  status.textContent = `${nameOfNote(selected)} (${where}${inChord}) · ${hint}`;
}

/** Affiche la mesure de rang `rank`, avec quelques-unes autour. */
function goTo(rank: number): void {
  if (!corrector) return;
  player.pause();
  current = Math.min(Math.max(rank, 0), corrector.measureCount - 1);
  first = Math.max(0, Math.min(current - BEFORE, corrector.measureCount - SHOWN));
  selected = undefined;
  void render();
}

/** Applique une correction, redessine et enregistre ; un refus est expliqué et ne change rien. */
function correct(action: (corrector: ScoreCorrector, note: Element, chain: Element[]) => void): void {
  if (!corrector || !selected) return;
  player.pause();
  try {
    const chain = chainOf(selected);
    if (leavesExcerpt(chain)) throw new CorrectionError('Cette note est liée à une mesure non affichée : avance ou recule d’une page pour la voir en entier.');
    action(corrector, selected, chain);
  } catch (error) {
    if (!(error instanceof CorrectionError)) throw error;
    showError(error.message);
    return;
  }
  void render();
  scheduleSave();
}

function enter(pitches: number[]): void {
  if (!selected) {
    showError('Touche d’abord la note à corriger.');
    return;
  }
  if (adding) {
    correct((corrector, note) => {
      for (const pitch of pitches) {
        const added = corrector.addToChord(note, pitch);
        if (isRest(note)) note = added;
      }
    });
  } else if (pitches.length > 1) {
    showError('Joue une seule touche pour remplacer la note, ou « Ajouter à l’accord ».');
  } else {
    correct((corrector, _note, chain) => corrector.setPitch(chain, pitches[0]));
  }
}

function remove(): void {
  correct((corrector, note, chain) => {
    const others = chordOf(note).filter((other) => other !== note);
    corrector.remove(chain);
    selected = others[0] ?? (note.isConnected ? note : undefined);
  });
}

/** Annuler ou rétablir remplace les mesures touchées : la note choisie n'y est plus. */
function travel(way: 'undo' | 'redo'): void {
  if (!corrector || !(way === 'undo' ? corrector.canUndo : corrector.canRedo)) return;
  player.pause();
  corrector[way]();
  selected = undefined;
  void render();
  scheduleSave();
}

// Notes jouées : les touches enfoncées ensemble comptent quand toutes sont relâchées.
const held = new Set<number>();
let played = new Set<number>();
midi.onEvent((event) => {
  if (event.kind === 'note-on') {
    held.add(event.note);
    if (!player.state.playing) played.add(event.note);
  } else if (event.kind === 'note-off') {
    held.delete(event.note);
    if (held.size === 0 && played.size > 0) {
      const pitches = [...played];
      played = new Set();
      enter(pitches);
    }
  }
  refreshKeyboard();
});
keyboard.onPress(async (note) => {
  const sound = await sounds.prepare();
  const now = performance.now();
  sound.noteOn(note, 80, now);
  sound.noteOff(note, now + 400);
  enter([note]);
});

function refreshKeyboard(): void {
  if (player.state.playing) {
    keyboard.update({ expected: player.state.sounding, pressed: midi.pressedNotes });
    return;
  }
  const midiNote = selected && midiOfNote(selected);
  keyboard.update({ expected: midiNote === undefined ? [] : [midiNote], pressed: [...held], isCorrect: () => true });
}

// Enregistrement, peu après chaque correction.
let saveTimer: number | undefined;
let dirty = false;
let saving: Promise<void> = Promise.resolve();
function scheduleSave(): void {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(save, 400);
}
function save(): Promise<void> {
  clearTimeout(saveTimer);
  if (!dirty || !corrector) return saving;
  dirty = false;
  const { doc, corrected } = corrector;
  // Tout annulé : la partition redevient l'original, sans trace.
  saving = (corrected.length ? saveCorrection(scoreId, writeScoreFile(doc), corrected) : revertCorrection(scoreId)).catch((error: unknown) => {
    dirty = true;
    showError(`Corrections non enregistrées : ${errorText(error)}`);
  });
  return saving;
}
window.addEventListener('pagehide', () => void save());
// L'écran suivant relit le fichier : l'enregistrement doit être fini avant de partir.
for (const link of document.querySelectorAll<HTMLAnchorElement>('.toolbar a')) {
  link.addEventListener('click', async (event) => {
    if (!dirty || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    await save();
    location.assign(link.href);
  });
}

async function revert(): Promise<void> {
  if (!corrector || !confirm('Effacer toutes les corrections de cette partition et revenir à l’original ?')) return;
  player.pause();
  clearTimeout(saveTimer);
  dirty = false;
  await saving;
  await revertCorrection(scoreId);
  const file = await getFile(scoreId);
  if (!file) return;
  corrector = new ScoreCorrector(await readScoreFile(file));
  goTo(current);
}

// Écoute de la mesure choisie, en boucle.
function showPlayer(state: PlayerState): void {
  const { playing } = state;
  if (listenButton.classList.contains('active') !== playing) {
    setIcon(listenButton, playing ? 'stop' : 'play', playing ? 'Arrêter' : 'Écouter', playing ? 'Arrêter l’écoute (P)' : 'Écouter la mesure en boucle (P)');
    listenButton.classList.toggle('active', playing);
    if (!playing) {
      view.setLoop(undefined);
      showSelection();
    }
  }
  refreshKeyboard();
}
async function toggleListen(): Promise<void> {
  if (player.state.playing) {
    player.pause();
    return;
  }
  await rendering;
  const sound = await sounds.prepare();
  if (!view.isLoaded || player.state.playing) return;
  const measure = view.measureNumber(current - first);
  view.setLoop({ from: measure, to: measure });
  view.goToMeasureIndex(current - first);
  player.start(sound);
}

// Toucher une note la choisit ; ailleurs, la mesure touchée devient celle qu'on corrige et qu'on écoute.
$('score').addEventListener('click', (event) => {
  if (!corrector) return;
  player.pause();
  const hit = view.noteAt(event.clientX, event.clientY);
  const source = hit && links.get(hit.note);
  const rank = view.measureIndexAt(event.clientX, event.clientY);
  if (source) current = corrector.rankOf(source);
  else if (rank !== undefined) current = first + rank;
  if (selected !== source) adding = false;
  selected = source;
  showSelection();
  if (hit && !source) showError('Ce signe n’est pas une note du fichier : pas modifiable ici.');
});

const commands: Record<string, () => void> = {
  undo: () => travel('undo'),
  redo: () => travel('redo'),
  listen: () => void toggleListen(),
  back: () => goTo(first - SHOWN + BEFORE),
  forward: () => goTo(first + SHOWN + BEFORE),
  add: () => {
    if (!selected) return;
    adding = !adding;
    showState();
  },
  delete: remove,
  flip: () => correct((corrector, _note, chain) => corrector.flip(chain)),
  revert: () => void revert(),
  'zoom-in': () => {
    view.zoomIn();
    showState();
  },
  'zoom-out': () => {
    view.zoomOut();
    showState();
  },
};
for (const [id, action] of Object.entries(commands)) $(id).addEventListener('click', action);

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  const control = event.ctrlKey || event.metaKey;
  if (event.altKey) return;
  const keys: Record<string, () => void> = control
    ? { z: event.shiftKey ? commands.redo : commands.undo, y: commands.redo }
    : {
        delete: commands.delete,
        backspace: commands.delete,
        a: commands.add,
        f: commands.flip,
        p: commands.listen,
        pageup: commands.back,
        pagedown: commands.forward,
        '+': commands['zoom-in'],
        '-': commands['zoom-out'],
      };
  const action = keys[key];
  if (!action) return;
  event.preventDefault();
  action();
});

// Piano.
const connectButton = $<HTMLButtonElement>('connect');
function showPiano(connected: { name: string }[]): void {
  const [piano] = connected;
  setIcon(connectButton, 'plug', piano ? 'Piano connecté' : 'Aucun piano', piano ? `Piano connecté : ${piano.name}` : 'Aucun appareil MIDI détecté : toucher pour réessayer');
  connectButton.classList.toggle('connected', !!piano);
  connectButton.disabled = !!piano;
}
async function connectPiano(): Promise<void> {
  connectButton.disabled = true;
  try {
    await midi.connect();
    showPiano(midi.devices.filter((device) => device.connected));
  } catch (error) {
    showError(error instanceof MidiUnavailableError ? error.message : String(error));
    connectButton.disabled = false;
  }
}
connectButton.addEventListener('click', () => void connectPiano());
midi.onDevicesChange((devices) => showPiano(devices.filter((device) => device.connected)));

async function start(): Promise<void> {
  const entry = scoreId ? await getScore(scoreId) : undefined;
  const file = entry && (await getFile(entry.id));
  if (!entry || !file || entry.model) {
    status.innerHTML = `Partition introuvable, ou saisie au piano (à corriger avec « Saisir »). <a href="${base}">Retour à la bibliothèque</a>`;
    status.classList.add('error');
    return;
  }
  title = entry.title;
  document.title = `Corriger — ${entry.title} — pianoApp`;
  $<HTMLAnchorElement>('open-score').href = urlOf('partition', { id: entry.id });
  try {
    corrector = new ScoreCorrector(await readScoreFile(file), entry.corrected);
  } catch (error) {
    showError(`Partition non modifiable : ${errorText(error)}`);
    return;
  }
  // Mesure demandée par son numéro écrit (une levée porte souvent le 0).
  const asked = query.get('mesures')?.split('-')[0];
  const names = Array.from({ length: corrector.measureCount }, (_, rank) => corrector!.measureName(rank));
  goTo(asked ? Math.max(0, names.indexOf(asked)) : 0);
  if (await MidiInput.isAllowed()) await connectPiano();
}
void start();
