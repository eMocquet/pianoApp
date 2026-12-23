import './style.css';
import { MidiInput, MidiUnavailableError, frenchNoteName } from './midi';
import { VirtualKeyboard } from './keyboard';
import { Player, type MyHands, type PlayerState } from './player';
import { Practice, type PracticeReport, type PracticeState } from './practice';
import { SoundChooser } from './sound';
import { ScoreView, type NoteNames, type RenderTimings } from './score-view';
import { bestAccuracy, getFile, getScore, updateScore, type ScoreSettings } from './library';

const base = import.meta.env.BASE_URL;
/** Partition ouverte : son identifiant dans la bibliothèque, passé dans l'adresse (partition.html?id=…). */
const scoreId = new URLSearchParams(location.search).get('id') ?? '';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');
// Mise en page pleine hauteur : la partition occupe l'espace entre le bloc du haut et le clavier, et y défile.
document.body.classList.add('score-page');

app.innerHTML = `
  <div class="topbar">
  <header class="toolbar">
    <a class="button" href="${base}" title="Retour à la bibliothèque des partitions">Bibliothèque</a>
    <span class="separator"></span>
    <button id="reset" type="button" title="Début (Origine)">⏮</button>
    <button id="prev" type="button" title="Précédent (←)">◀</button>
    <button id="next" type="button" title="Suivant (→ ou Espace)">▶</button>
    <span class="separator"></span>
    <button id="zoom-out" type="button" title="Zoom arrière (-)">−</button>
    <span id="zoom" class="value"></span>
    <button id="zoom-in" type="button" title="Zoom avant (+)">+</button>
    <button id="names" type="button" title="Noms des notes sous les têtes (N)"></button>
    <button id="hands" type="button" title="Couleur par main : droite en bleu, gauche en violet (M)">Mains</button>
    <button id="loop-toggle" type="button" title="Réglages : boucle, mains jouées, tempo (B)" aria-expanded="false">Réglages</button>
    <span class="separator"></span>
    <button id="connect" type="button" title="Connecter le piano (MIDI)">Piano</button>
    <button id="practice" type="button" disabled>Mode attente</button>
    <button id="play" type="button" title="Lecture automatique avec le son (P)">▶ Lecture</button>
    <span class="separator"></span>
    <a class="button" href="${base}entrainement.html" title="Entraînement aux accords">Accords</a>
    <a class="button" href="${base}midi-test.html" title="Test de la liaison MIDI">MIDI</a>
  </header>
  <div id="loop-panel" class="subbar" hidden>
    <span class="group">
      <span>Boucle : mesures</span>
      <input id="loop-from" type="number" inputmode="numeric" min="1" value="1" aria-label="Première mesure" />
      <button id="loop-from-cursor" type="button" title="Première mesure = mesure du curseur">A = curseur</button>
      <span>à</span>
      <input id="loop-to" type="number" inputmode="numeric" min="1" value="1" aria-label="Dernière mesure" />
      <button id="loop-to-cursor" type="button" title="Dernière mesure = mesure du curseur">B = curseur</button>
      <span id="loop-count" class="muted"></span>
      <button id="loop-apply" type="button">Activer</button>
    </span>
    <label class="group">Je joue :
      <select id="my-hands">
        <option value="both">les deux mains</option>
        <option value="right">main droite (l'app joue la gauche)</option>
        <option value="left">main gauche (l'app joue la droite)</option>
      </select>
    </label>
    <span class="group">
      <label>Tempo : <input id="tempo" type="range" min="50" max="120" step="5" value="100" /></label>
      <span id="tempo-value" class="value"></span>
    </span>
    <span class="group">Son : <span id="sound-label"></span></span>
  </div>
  <p id="practice-status" class="status practice-status" role="status" hidden></p>
  </div>
  <p id="status" class="status" role="status"></p>
  <dialog id="report" class="report" aria-labelledby="report-title">
    <h2 id="report-title"></h2>
    <p id="report-accuracy" class="report-accuracy"></p>
    <p id="report-details" class="muted"></p>
    <p id="report-best" class="report-best"></p>
    <div id="report-measures"></div>
    <div class="report-actions">
      <button id="report-restart" type="button">Recommencer</button>
      <button id="report-close" type="button">Fermer</button>
    </div>
  </dialog>
  <main id="score" class="score"></main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const zoomLabel = $<HTMLSpanElement>('zoom');
const view = new ScoreView($<HTMLElement>('score'));
const midi = new MidiInput();
const connectButton = $<HTMLButtonElement>('connect');
const practiceButton = $<HTMLButtonElement>('practice');
const practiceStatus = $<HTMLParagraphElement>('practice-status');
const practice = new Practice(view, midi, showPractice);
const keyboard = new VirtualKeyboard($<HTMLElement>('keyboard'));
const sounds = new SoundChooser(midi);
practice.sound = () => sounds.current;
const playButton = $<HTMLButtonElement>('play');
const player = new Player(view, showPlayer);

function showPlayer(state: PlayerState): void {
  playButton.textContent = state.playing ? '⏸ Pause' : '▶ Lecture';
  playButton.classList.toggle('active', state.playing);
  showStatus();
}

async function togglePlay(): Promise<void> {
  if (player.state.playing) {
    player.pause();
    return;
  }
  if (practice.state.active) practice.stop();
  player.start(await sounds.prepare()); // préparer le son dans le geste de l'utilisateur (clic, touche)
}
playButton.addEventListener('click', () => void togglePlay());

// Mains jouées par l'utilisateur et tempo, propres à chaque partition (gardés dans la bibliothèque).
const myHandsSelect = $<HTMLSelectElement>('my-hands');
const tempoInput = $<HTMLInputElement>('tempo');
function applyMyHands(hands: MyHands): void {
  myHandsSelect.value = hands;
  player.myHands = practice.myHands = hands;
  practice.syncToCursor();
}
function applyTempo(percent: number): void {
  tempoInput.value = String(percent);
  player.tempoFactor = practice.tempoFactor = percent / 100;
  showStatus();
}
myHandsSelect.addEventListener('change', () => applyMyHands(myHandsSelect.value as MyHands));
tempoInput.addEventListener('input', () => applyTempo(Number(tempoInput.value)));

// Noms des notes : non → do ré mi → C D E, choix gardé d'une visite à l'autre.
const NAMES_KEY = 'pianoApp.noteNames';
const NAMES_CYCLE: NoteNames[] = ['off', 'fr', 'en'];
const NAMES_LABELS: Record<NoteNames, string> = { off: 'Noms', fr: 'do ré mi', en: 'C D E' };
const namesButton = $<HTMLButtonElement>('names');
function applyNoteNames(names: NoteNames): void {
  view.setNoteNames(names);
  namesButton.textContent = NAMES_LABELS[names];
  namesButton.classList.toggle('active', names !== 'off');
  localStorage.setItem(NAMES_KEY, names);
}
function cycleNoteNames(): void {
  applyNoteNames(NAMES_CYCLE[(NAMES_CYCLE.indexOf(view.noteNamesMode) + 1) % NAMES_CYCLE.length]);
}
namesButton.addEventListener('click', cycleNoteNames);

// Couleur par main, choix gardé d'une visite à l'autre.
const HANDS_KEY = 'pianoApp.handColors';
const handsButton = $<HTMLButtonElement>('hands');
function applyHandColors(on: boolean): void {
  view.setHandColors(on);
  handsButton.classList.toggle('active', on);
  handsButton.setAttribute('aria-pressed', String(on));
  localStorage.setItem(HANDS_KEY, on ? 'on' : 'off');
  refreshKeyboard();
}
const toggleHandColors = () => applyHandColors(!view.handColorsOn);

// Boucle sur un passage : panneau sous la barre d'outils.
const loopToggle = $<HTMLButtonElement>('loop-toggle');
const loopPanel = $<HTMLDivElement>('loop-panel');
const loopFrom = $<HTMLInputElement>('loop-from');
const loopTo = $<HTMLInputElement>('loop-to');
const loopApply = $<HTMLButtonElement>('loop-apply');

function showLoop(): void {
  const loop = view.loop;
  loopToggle.classList.toggle('active', !!loop);
  loopToggle.textContent = loop ? `Boucle ${loop.from}–${loop.to}` : 'Réglages';
  loopApply.textContent = loop ? 'Désactiver' : 'Activer';
  loopApply.classList.toggle('active', !!loop);
  const { first, last } = view.measureRange;
  loopFrom.min = loopTo.min = String(first);
  loopFrom.max = loopTo.max = String(last);
  $('loop-count').textContent = `(${first} à ${last})`;
  if (loop) {
    loopFrom.value = String(loop.from);
    loopTo.value = String(loop.to);
  }
}

function toggleLoopPanel(): void {
  loopPanel.hidden = !loopPanel.hidden;
  loopToggle.setAttribute('aria-expanded', String(!loopPanel.hidden));
  if (!loopPanel.hidden && !view.loop) {
    // Proposition par défaut : 4 mesures à partir de celle du curseur.
    const from = view.currentMeasure;
    loopFrom.value = String(from);
    loopTo.value = String(Math.min(from + 3, view.measureRange.last));
  }
  showLoop();
}

function changeLoop(range: { from: number; to: number } | undefined): void {
  view.setLoop(range);
  if (practice.state.active) practice.restartLoop();
  else if (range) view.goToMeasure(view.loop!.from);
  showLoop();
  showStatus();
}

loopToggle.addEventListener('click', toggleLoopPanel);
$('loop-from-cursor').addEventListener('click', () => {
  loopFrom.value = String(view.currentMeasure);
  if (view.loop) changeLoop({ from: view.currentMeasure, to: view.loop.to });
});
$('loop-to-cursor').addEventListener('click', () => {
  loopTo.value = String(view.currentMeasure);
  if (view.loop) changeLoop({ from: view.loop.from, to: view.currentMeasure });
});
loopApply.addEventListener('click', () => {
  changeLoop(view.loop ? undefined : { from: Number(loopFrom.value), to: Number(loopTo.value) });
});
// Bornes modifiées pendant que la boucle est active : appliquées tout de suite.
for (const input of [loopFrom, loopTo]) {
  input.addEventListener('change', () => {
    if (view.loop) changeLoop({ from: Number(loopFrom.value), to: Number(loopTo.value) });
  });
}
handsButton.addEventListener('click', toggleHandColors);
applyHandColors(localStorage.getItem(HANDS_KEY) === 'on');
const savedNames = localStorage.getItem(NAMES_KEY) as NoteNames | null;
applyNoteNames(savedNames && NAMES_CYCLE.includes(savedNames) ? savedNames : 'off');

/**
 * Touches à jouer : en mode attente, celles qui restent à trouver, une touche enfoncée étant juste si elle fait partie
 * du pas en cours ; sinon les notes sous le curseur.
 */
function refreshKeyboard(): void {
  if (player.state.playing) {
    keyboard.update({ expected: player.state.sounding, pressed: midi.pressedNotes });
    return;
  }
  const state = practice.state;
  const step = view.currentStep();
  // Couleur par main : chaque touche à jouer prend la couleur de la main qui la joue.
  const hands = view.handColorsOn
    ? new Map(step.flatMap((note) => (note.hand ? [[note.midi, note.hand] as const] : [])))
    : undefined;
  if (state.active && !state.finished) {
    const inStep = new Set(state.stepNotes);
    keyboard.update({ expected: state.remaining, hands, pressed: midi.pressedNotes, isCorrect: (note) => inStep.has(note) });
  } else {
    keyboard.update({ expected: step.map((note) => note.midi), hands, pressed: midi.pressedNotes });
  }
}
midi.onEvent(refreshKeyboard);

let timingsText = '';

function showStatus(): void {
  refreshKeyboard();
  const percent = Math.round(player.tempoFactor * 100);
  $('tempo-value').textContent = `${percent} % (♩ = ${Math.round(view.currentBpm * player.tempoFactor)})`;
  $('sound-label').textContent = sounds.label;
  zoomLabel.textContent = `${Math.round(view.zoom * 100)} %`;
  if (!view.isLoaded) return;
  scheduleSave();
  const position = view.atEnd ? 'fin de la partition' : `mesure ${view.currentMeasure}`;
  status.textContent = `${timingsText} · Curseur : ${position}`;
}

const reportDialog = $<HTMLDialogElement>('report');
let reportShown = false;

const formatDuration = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
};

/** Fenêtre de fin de morceau : pourcentage de justes, détails et mesures à retravailler (chacune mise en boucle d'un clic). */
function showReport(report: PracticeReport): void {
  const title = report.accuracy >= 95 ? 'Excellent !' : report.accuracy >= 80 ? 'Bien joué !' : 'Morceau terminé';
  $('report-title').textContent = title;
  $('report-accuracy').textContent = `${report.accuracy} %`;
  $('report-details').textContent =
    `justes du premier coup · ${report.notes} notes, ${report.wrongs} fausse${report.wrongs > 1 ? 's' : ''} note${report.wrongs > 1 ? 's' : ''}, ` +
    `en ${formatDuration(report.durationMs)}`;
  const measures = $('report-measures');
  measures.innerHTML = '';
  if (report.measuresToRework.length === 0) {
    measures.innerHTML = '<p>Aucune mesure à retravailler.</p>';
  } else {
    const intro = document.createElement('p');
    intro.textContent = 'Mesures à retravailler (un clic pour les mettre en boucle) :';
    measures.append(intro);
    for (const { measure, wrongs } of report.measuresToRework.slice(0, 5)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rework';
      button.textContent = `Mesure ${measure} — ${wrongs} fausse${wrongs > 1 ? 's' : ''} note${wrongs > 1 ? 's' : ''}`;
      button.addEventListener('click', () => {
        reportDialog.close();
        changeLoop({ from: measure, to: measure }); // relance le mode attente s'il est actif
        if (!practice.state.active) practice.start();
      });
      measures.append(button);
    }
  }
  $('report-best').textContent = '';
  reportDialog.showModal();
  void recordResult(report);
}

/** Garde le score du passage dans la fiche de la partition, et dit s'il bat le meilleur précédent. */
async function recordResult(report: PracticeReport): Promise<void> {
  let previousBest: number | undefined;
  const entry = await updateScore(scoreId, (entry) => {
    previousBest = bestAccuracy(entry);
    entry.results.push({
      date: new Date().toISOString(),
      accuracy: report.accuracy,
      notes: report.notes,
      wrongs: report.wrongs,
      durationMs: report.durationMs,
    });
  });
  if (!entry) return;
  $('report-best').textContent =
    previousBest === undefined
      ? 'Premier passage enregistré.'
      : report.accuracy > previousBest
        ? `Nouveau record ! (précédent : ${previousBest} %)`
        : `Meilleur score : ${previousBest} %`;
}

$('report-restart').addEventListener('click', () => {
  reportDialog.close();
  practice.start();
});
$('report-close').addEventListener('click', () => reportDialog.close());

function showPractice(state: PracticeState): void {
  // La fenêtre de fin s'ouvre une seule fois par morceau terminé.
  if (state.finished && state.report && !reportShown) {
    reportShown = true;
    showReport(state.report);
  } else if (!state.finished) {
    reportShown = false;
  }
  practiceButton.textContent = state.active ? 'Arrêter' : 'Mode attente';
  practiceButton.classList.toggle('active', state.active);
  practiceStatus.hidden = !state.active && state.stats.hits + state.stats.lateHits + state.stats.wrongs === 0;
  const { hits, lateHits, wrongs } = state.stats;
  const lastPass = state.lastPassAccuracy === undefined ? '' : ` (précédent : ${state.lastPassAccuracy} %)`;
  const loop = view.loop ? `Boucle ${view.loop.from}–${view.loop.to}, passage ${state.loopPass}${lastPass} · ` : '';
  const counters = `${loop}justes ${hits} · après erreur ${lateHits} · fausses notes ${wrongs}`;
  if (state.finished) {
    practiceStatus.textContent = `Terminé ! ${state.report ? `${state.report.accuracy} % · ` : ''}${counters}`;
  } else if (state.active) {
    const toPlay = state.remaining.map(frenchNoteName).join(' ');
    const wrong = state.lastWrong === undefined ? '' : ` · fausse note : ${frenchNoteName(state.lastWrong)}`;
    practiceStatus.textContent = `À jouer : ${toPlay}${wrong} · ${counters}`;
  } else {
    practiceStatus.textContent = `Arrêté · ${counters}`;
  }
  showStatus();
}

function formatTimings({ loadMs, renderMs }: RenderTimings): string {
  return `Chargement ${loadMs.toFixed(0)} ms, affichage ${renderMs.toFixed(0)} ms`;
}

function showError(message: string): void {
  status.textContent = message;
  status.classList.add('error');
}

/** Ouvre la partition de la bibliothèque et lui rend ses réglages (mesure, zoom, boucle, tempo, mains jouées). */
async function openFromLibrary(): Promise<void> {
  const entry = scoreId ? await getScore(scoreId) : undefined;
  const file = entry && (await getFile(entry.id));
  if (!entry || !file) {
    status.innerHTML = `Partition introuvable dans la bibliothèque. <a href="${base}">Retour à la bibliothèque</a>`;
    status.classList.add('error');
    return;
  }
  document.title = `${entry.title} — pianoApp`;
  status.textContent = 'Chargement…';
  const settings = entry.settings;
  if (settings.zoom) view.setZoom(settings.zoom); // avant le chargement : un seul rendu
  applyMyHands(settings.myHands ?? 'both');
  applyTempo(settings.tempo ?? 100);
  try {
    timingsText = formatTimings(await view.load(file, entry.fileName));
  } catch (error) {
    showError(`Impossible d'ouvrir la partition : ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const { last } = view.measureRange;
  if (settings.loop && settings.loop.to <= last) view.setLoop(settings.loop);
  if (settings.measure !== undefined && settings.measure <= last) view.goToMeasure(settings.measure);
  lastSaved = JSON.stringify(currentSettings());
  showLoop();
  showStatus();
  void updateScore(entry.id, (saved) => {
    saved.openedAt = new Date().toISOString();
  });
}

// Réglages de la partition, enregistrés peu après chaque changement (et en quittant la page).
let lastSaved = '';
let saveTimer: number | undefined;

function currentSettings(): ScoreSettings {
  return {
    measure: view.atEnd ? undefined : view.currentMeasure,
    zoom: view.zoom,
    loop: view.loop ? { from: view.loop.from, to: view.loop.to } : undefined,
    tempo: Math.round(player.tempoFactor * 100),
    myHands: player.myHands,
  };
}

function saveSettings(): void {
  clearTimeout(saveTimer);
  if (!view.isLoaded) return;
  const settings = currentSettings();
  const json = JSON.stringify(settings);
  if (json === lastSaved) return;
  lastSaved = json;
  void updateScore(scoreId, (entry) => {
    entry.settings = settings;
  });
}

function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveSettings, 800);
}
window.addEventListener('pagehide', saveSettings);

async function connectPiano(): Promise<void> {
  connectButton.disabled = true;
  try {
    await midi.connect();
    showPiano(midi.devices.filter((device) => device.connected));
    practiceButton.disabled = false;
  } catch (error) {
    showError(error instanceof MidiUnavailableError ? error.message : String(error));
    connectButton.disabled = false;
  }
}
connectButton.addEventListener('click', () => void connectPiano());
midi.onDevicesChange((devices) => showPiano(devices.filter((device) => device.connected)));

function showPiano(connected: { name: string }[]): void {
  connectButton.textContent = connected.length ? 'Piano ✓' : 'Aucun piano';
  connectButton.title = connected.length ? `Connecté : ${connected[0].name}` : 'Aucun appareil MIDI détecté';
  connectButton.disabled = connected.length > 0;
  showStatus(); // la source du son peut changer (piano branché ou débranché)
}

practiceButton.addEventListener('click', async () => {
  if (practice.state.active) {
    practice.stop();
    return;
  }
  player.pause();
  if (practice.myHands !== 'both') await sounds.prepare(); // l'accompagnement a besoin du son
  practice.start();
});

/** Déplacements du curseur : le mode attente reprend à la nouvelle position. */
const moveCursor = (move: () => void) => () => {
  move();
  practice.syncToCursor();
  showStatus();
};
/** Zoom : la partition est redessinée, le pas en cours du mode attente continue (fausses notes comprises). */
const zoom = (change: () => void) => () => {
  change();
  showStatus();
};

const actions: Record<string, () => void> = {
  reset: moveCursor(() => view.reset()),
  prev: moveCursor(() => view.previous()),
  next: moveCursor(() => view.next()),
  'zoom-in': zoom(() => view.zoomIn()),
  'zoom-out': zoom(() => view.zoomOut()),
};
for (const [id, action] of Object.entries(actions)) $(id).addEventListener('click', action);

const keys: Record<string, () => void> = {
  ArrowRight: actions.next,
  ' ': actions.next,
  ArrowLeft: actions.prev,
  Home: actions.reset,
  '+': actions['zoom-in'],
  '-': actions['zoom-out'],
  n: cycleNoteNames,
  N: cycleNoteNames,
  m: toggleHandColors,
  M: toggleHandColors,
  b: toggleLoopPanel,
  B: toggleLoopPanel,
  p: () => void togglePlay(),
  P: () => void togglePlay(),
};
document.addEventListener('keydown', (event) => {
  const action = keys[event.key];
  if (!action || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  event.preventDefault();
  action();
});

showStatus();
void openFromLibrary();
// Piano déjà autorisé (une page précédente l'a connecté) : reconnecté sans clic.
void MidiInput.isAllowed().then((allowed) => (allowed ? connectPiano() : undefined));
