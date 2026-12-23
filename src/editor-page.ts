import './style.css';
import { icon, labelled, setIcon } from './icons';
import { MidiInput, MidiUnavailableError } from './midi';
import { VirtualKeyboard } from './keyboard';
import { Player, type PlayerState } from './player';
import { SoundChooser } from './sound';
import { ScoreView } from './score-view';
import { getScore, saveScoreModel, type ScoreEntry } from './library';
import {
  BASE_NAMES,
  BASE_UNITS,
  BASE_VALUES,
  ScoreEditor,
  UNITS_PER_QUARTER,
  durationName,
  measureUnits,
  modelToMusicXml,
  spelledName,
  type BaseValue,
  type Hand,
} from './score-model';

const base = import.meta.env.BASE_URL;
/** Partition saisie : son identifiant dans la bibliothèque, passé dans l'adresse (saisie.html?id=…). */
const scoreId = new URLSearchParams(location.search).get('id') ?? '';
const UNITS_PER_WHOLE = UNITS_PER_QUARTER * 4;
const HAND_NAMES: Record<Hand, string> = { right: 'Main droite', left: 'Main gauche' };

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');
document.body.classList.add('score-page');

/** Petite icône de valeur de note (tête, hampe, crochets), dessinée en SVG pour ne dépendre d'aucune police. */
function noteIcon(value: BaseValue): string {
  const filled = value !== 'whole' && value !== 'half';
  const flags = value === 'eighth' ? 1 : value === '16th' ? 2 : 0;
  let shapes = `<ellipse cx="8" cy="19" rx="5.2" ry="3.6" transform="rotate(-20 8 19)" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6"/>`;
  if (value !== 'whole') shapes += '<line x1="12.6" y1="18" x2="12.6" y2="2.5" stroke="currentColor" stroke-width="1.5"/>';
  for (let flag = 0; flag < flags; flag++) {
    shapes += `<path d="M12.6 ${2.5 + flag * 5} q 6 3 4 10" fill="none" stroke="currentColor" stroke-width="1.6"/>`;
  }
  return `<svg class="note-icon" viewBox="0 0 22 24" width="22" height="24" aria-hidden="true">${shapes}</svg>`;
}

const durationButtons = BASE_VALUES.map(
  (value, index) =>
    `<button type="button" class="duration" data-value="${value}" title="${BASE_NAMES[value]} (${index + 1})" aria-label="${BASE_NAMES[value]}">${noteIcon(value)}</button>`,
).join('');

app.innerHTML = `
  <div class="topbar">
    <header class="toolbar">
      <a class="button icon-button" href="${base}" ${labelled('Bibliothèque', 'Retour à la bibliothèque (la saisie est enregistrée au fur et à mesure)')}>${icon('library')}</a>
      <span class="separator"></span>
      <button id="undo" type="button" class="icon-button" ${labelled('Annuler', 'Annuler la dernière modification (Ctrl+Z)')}>${icon('undo')}</button>
      <button id="listen" type="button" class="icon-button" ${labelled('Écouter', 'Écouter depuis le début (P)')}>${icon('play')}</button>
      <span class="separator"></span>
      <button id="zoom-out" type="button" class="icon-button" ${labelled('Zoom arrière', 'Zoom arrière (-)')}>${icon('zoomOut')}</button>
      <span id="zoom" class="value"></span>
      <button id="zoom-in" type="button" class="icon-button" ${labelled('Zoom avant', 'Zoom avant (+)')}>${icon('zoomIn')}</button>
      <span class="separator"></span>
      <button id="connect" type="button" class="icon-button" ${labelled('Piano', 'Connecter le piano (MIDI)')}>${icon('plug')}</button>
      <a id="play-score" class="button icon-button" href="#" ${labelled('Jouer la partition', "Jouer la partition : l'ouvrir dans l'écran Partition (mode attente, lecture, boucle)")}>${icon('score')}</a>
      <a class="button icon-button" href="${base}aide.html#saisie" ${labelled('Aide', 'Aide de la saisie et raccourcis')}>${icon('help')}</a>
    </header>
    <div class="subbar editor-bar">
      <span class="group">
        <button id="hand-right" type="button" title="Saisir la main droite (D)">Main droite</button>
        <button id="hand-left" type="button" title="Saisir la main gauche (G)">Main gauche</button>
      </span>
      <span class="group">
        ${durationButtons}
        <button id="dot" type="button" title="Durée pointée (.)">Pointée</button>
        <button id="rest" type="button" title="Ajouter un silence de la durée choisie (0)">Silence</button>
      </span>
      <span class="group">
        <button id="prev" type="button" title="Sélectionner la note précédente (←)">◀</button>
        <button id="next" type="button" title="Sélectionner la note suivante ; après la dernière, ajout à la fin (→)">▶</button>
        <button id="insert" type="button" title="La prochaine note s'insère avant la sélection au lieu de la remplacer (I)">Insérer avant</button>
        <button id="delete" type="button" title="Supprimer la sélection, ou la dernière note (Suppr)">Supprimer</button>
        <button id="flip" type="button" title="Changer l'orthographe : do♯ ↔ ré♭ (F)">♯ ↔ ♭</button>
      </span>
    </div>
  </div>
  <p id="status" class="status" role="status">Chargement…</p>
  <main id="score" class="score"></main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const view = new ScoreView($<HTMLElement>('score'));
const keyboard = new VirtualKeyboard($<HTMLElement>('keyboard'));
const midi = new MidiInput();
const sounds = new SoundChooser(midi);
const listenButton = $<HTMLButtonElement>('listen');
const player = new Player(view, showPlayer);

let entry: ScoreEntry | undefined;
let editor: ScoreEditor | undefined;
let shownXml = '';
let rendering: Promise<void> = Promise.resolve();

const toWhole = (units: number) => units / UNITS_PER_WHOLE;

/** Affiche la partition (seulement si elle a changé), puis le curseur de saisie et la sélection. */
function refresh(): void {
  rendering = rendering.then(async () => {
    if (!editor || !entry) return;
    // Une mesure de plus que la position de saisie, pour que le curseur ait toujours une place.
    const { xml } = modelToMusicXml(editor.model, entry, editor.insertionTime + 1);
    if (xml !== shownXml) {
      try {
        await view.load(xml);
        shownXml = xml;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
        showError(`Affichage impossible : ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
    }
    placeCursor();
  });
}

function placeCursor(): void {
  if (!editor) return;
  const start = editor.insertionTime;
  view.goToTime(toWhole(start));
  const selected = editor.selectedEvent;
  view.setSelection(selected ? { hand: editor.hand, from: toWhole(start), to: toWhole(start + selected.units) } : undefined);
  showState();
}

function showError(message: string): void {
  status.textContent = message;
  status.classList.add('error');
}

/** Ligne d'état et boutons : main, position, sélection, durée choisie. */
function showState(): void {
  refreshKeyboard();
  $('zoom').textContent = `${Math.round(view.zoom * 100)} %`;
  if (!editor) return;
  for (const hand of ['right', 'left'] as const) {
    const button = $<HTMLButtonElement>(`hand-${hand}`);
    button.classList.toggle('active', editor.hand === hand);
    button.setAttribute('aria-pressed', String(editor.hand === hand));
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('.duration')) {
    button.classList.toggle('active', button.dataset.value === editor.base);
  }
  $('dot').classList.toggle('active', editor.dotted);
  $('insert').classList.toggle('active', editor.insertBefore);
  $<HTMLButtonElement>('insert').disabled = editor.selected === undefined;
  $<HTMLButtonElement>('undo').disabled = !editor.canUndo;

  const model = editor.model;
  const time = editor.insertionTime;
  const perMeasure = measureUnits(model);
  const beatUnits = (UNITS_PER_QUARTER * 4) / model.beatType;
  const where = `mesure ${Math.floor(time / perMeasure) + 1}, temps ${Math.floor((time % perMeasure) / beatUnits) + 1}`;
  const selected = editor.selectedEvent;
  let text: string;
  if (selected) {
    const pitches = selected.pitches.length
      ? selected.pitches.map((pitch) => spelledName(pitch, model.fifths, selected.flip?.includes(pitch))).join(' ')
      : 'silence';
    text = `${HAND_NAMES[editor.hand]} · sélection : ${pitches} (${durationName(selected.units)}), ${where} · `;
    text += editor.insertBefore
      ? 'la prochaine note sera insérée avant'
      : 'joue pour la remplacer, ou choisis une durée pour la changer';
  } else {
    text = `${HAND_NAMES[editor.hand]} · ajout à la fin : ${where} · durée : ${durationName(editor.units)}`;
  }
  status.textContent = text;
  status.classList.remove('error');
}

// Saisie au piano : les touches enfoncées ensemble forment un accord, écrit quand toutes sont relâchées.
const held = new Set<number>();
let chord = new Set<number>();

midi.onEvent((event) => {
  if (event.kind === 'note-on') {
    held.add(event.note);
    chord.add(event.note);
  } else if (event.kind === 'note-off') {
    held.delete(event.note);
    if (held.size === 0 && chord.size > 0) {
      const pitches = [...chord];
      chord = new Set();
      enter(pitches);
    }
  }
  refreshKeyboard();
});

function refreshKeyboard(): void {
  if (player.state.playing) {
    keyboard.update({ expected: player.state.sounding, pressed: midi.pressedNotes });
    return;
  }
  // Touches de la sélection en bleu ; touches enfoncées grisées (rien n'est jugé pendant la saisie).
  keyboard.update({ expected: editor?.selectedEvent?.pitches ?? [], pressed: [...held], isCorrect: () => true });
}

/** Modification du modèle : affichage, puis enregistrement peu après. */
function changed(): void {
  refresh();
  scheduleSave();
}

function enter(pitches: number[]): void {
  if (!editor) return;
  player.pause();
  editor.enter(pitches);
  changed();
}

// Clavier virtuel : une touche touchée est saisie aussitôt (note seule), et jouée pour l'entendre.
keyboard.onPress(async (note) => {
  const sound = await sounds.prepare();
  const now = performance.now();
  sound.noteOn(note, 80, now);
  sound.noteOff(note, now + 400);
  enter([note]);
});

// Enregistrement.
let saveTimer: number | undefined;
let dirty = false;
function scheduleSave(): void {
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(save, 400);
}
function save(): void {
  clearTimeout(saveTimer);
  if (!dirty || !editor) return;
  dirty = false;
  void saveScoreModel(scoreId, editor.model);
}
window.addEventListener('pagehide', save);

// Commandes.
function chooseDuration(value: BaseValue, dotted?: boolean): void {
  if (!editor) return;
  const before = JSON.stringify(editor.model.hands);
  editor.setDuration(value, dotted);
  if (JSON.stringify(editor.model.hands) !== before) changed();
  else showState();
}

/** Une sélection montre sa durée dans la palette (sans rien changer). */
function syncPalette(): void {
  const event = editor?.selectedEvent;
  if (!editor || !event) return;
  for (const value of BASE_VALUES) {
    for (const dotted of [false, true]) {
      if (event.units === BASE_UNITS[value] * (dotted ? 1.5 : 1)) {
        editor.base = value;
        editor.dotted = dotted;
      }
    }
  }
}

const command = (action: (editor: ScoreEditor) => boolean | void, modifies = false) => () => {
  if (!editor) return;
  player.pause();
  const result = action(editor);
  if (result === false) return;
  syncPalette();
  if (modifies) changed();
  else refresh();
};

const commands: Record<string, () => void> = {
  'hand-right': command((editor) => editor.setHand('right')),
  'hand-left': command((editor) => editor.setHand('left')),
  dot: () => editor && chooseDuration(editor.base, !editor.dotted),
  rest: () => enter([]),
  prev: command((editor) => editor.move(-1)),
  next: command((editor) => editor.move(1)),
  insert: command((editor) => editor.toggleInsertBefore()),
  delete: command((editor) => {
    if (editor.events.length === 0) return false;
    editor.remove();
  }, true),
  flip: command((editor) => editor.flipSpelling(), true),
  undo: command((editor) => editor.undo(), true),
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
for (const button of document.querySelectorAll<HTMLButtonElement>('.duration')) {
  // Choisir une valeur retire le point (« Pointée » se rajoute ensuite).
  button.addEventListener('click', () => chooseDuration(button.dataset.value as BaseValue, false));
}

// Toucher une note de la partition la sélectionne (dans sa main) ; toucher après la fin d'une main y revient en ajout.
$('score').addEventListener('click', (event) => {
  if (!editor || player.state.playing) return;
  const hit = view.noteAt(event.clientX, event.clientY);
  if (!hit) return;
  if (!editor.select(hit.hand, Math.round(hit.time * UNITS_PER_WHOLE))) editor.setHand(hit.hand);
  syncPalette();
  refresh();
});

// Écoute : depuis le début, avec le lecteur de l'écran Partition.
function showPlayer(state: PlayerState): void {
  setIcon(listenButton, state.playing ? 'stop' : 'play', state.playing ? 'Arrêter' : 'Écouter', state.playing ? "Arrêter l'écoute (P)" : 'Écouter depuis le début (P)');
  listenButton.classList.toggle('active', state.playing);
  if (!state.playing) placeCursor();
  else refreshKeyboard();
}

async function toggleListen(): Promise<void> {
  if (player.state.playing) {
    player.pause();
    return;
  }
  await rendering;
  view.setSelection(undefined);
  view.reset();
  player.start(await sounds.prepare());
}
listenButton.addEventListener('click', () => void toggleListen());

// Piano.
const connectButton = $<HTMLButtonElement>('connect');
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
function showPiano(connected: { name: string }[]): void {
  setIcon(
    connectButton,
    'plug',
    connected.length ? 'Piano connecté' : 'Aucun piano',
    connected.length ? `Piano connecté : ${connected[0].name}` : 'Aucun appareil MIDI détecté : toucher pour réessayer',
  );
  connectButton.classList.toggle('connected', connected.length > 0);
  connectButton.disabled = connected.length > 0;
}
connectButton.addEventListener('click', () => void connectPiano());
midi.onDevicesChange((devices) => showPiano(devices.filter((device) => device.connected)));

// Raccourcis clavier (PC).
document.addEventListener('keydown', (event) => {
  if (!editor || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  const key = event.key;
  let action: (() => void) | undefined;
  if ((event.ctrlKey || event.metaKey) && key.toLowerCase() === 'z') action = commands.undo;
  else if (event.ctrlKey || event.metaKey || event.altKey) return;
  else if (key >= '1' && key <= '5') {
    const value = BASE_VALUES[Number(key) - 1];
    action = () => chooseDuration(value, false);
  } else {
    const keys: Record<string, () => void> = {
      '.': commands.dot,
      '0': commands.rest,
      ArrowLeft: commands.prev,
      ArrowRight: commands.next,
      Delete: commands.delete,
      Backspace: commands.delete,
      i: commands.insert,
      d: commands['hand-right'],
      g: commands['hand-left'],
      f: commands.flip,
      Escape: command((editor) => editor.deselect()),
      p: () => void toggleListen(),
      '+': commands['zoom-in'],
      '-': commands['zoom-out'],
    };
    action = keys[key] ?? keys[key.toLowerCase()];
  }
  if (!action) return;
  event.preventDefault();
  action();
});

async function start(): Promise<void> {
  entry = scoreId ? await getScore(scoreId) : undefined;
  if (!entry?.model) {
    status.innerHTML = `Partition introuvable, ou pas saisie au piano. <a href="${base}">Retour à la bibliothèque</a>`;
    status.classList.add('error');
    return;
  }
  document.title = `Saisie — ${entry.title} — pianoApp`;
  $<HTMLAnchorElement>('play-score').href = `${base}partition.html?id=${encodeURIComponent(entry.id)}`;
  editor = new ScoreEditor(entry.model);
  refresh();
  // Piano déjà autorisé : connecté sans clic.
  if (await MidiInput.isAllowed()) await connectPiano();
}
void start();
