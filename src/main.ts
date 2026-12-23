import './style.css';
import { MidiInput, MidiUnavailableError, frenchNoteName } from './midi';
import { Practice, type PracticeState } from './practice';
import { ScoreView, type RenderTimings } from './score-view';

const SAMPLE_URL = `${import.meta.env.BASE_URL}samples/exercice-do-majeur.musicxml`;

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

app.innerHTML = `
  <header class="toolbar">
    <h1>pianoApp</h1>
    <label class="button">
      Ouvrir une partition…
      <input id="file" type="file" accept=".musicxml,.xml,.mxl" hidden />
    </label>
    <button id="sample" type="button">Exemple</button>
    <span class="separator"></span>
    <button id="reset" type="button" title="Début (Origine)">⏮</button>
    <button id="prev" type="button" title="Précédent (←)">◀</button>
    <button id="next" type="button" title="Suivant (→ ou Espace)">▶</button>
    <span class="separator"></span>
    <button id="zoom-out" type="button" title="Zoom arrière (-)">−</button>
    <span id="zoom" class="value"></span>
    <button id="zoom-in" type="button" title="Zoom avant (+)">+</button>
    <span class="separator"></span>
    <button id="connect" type="button">Connecter le piano</button>
    <button id="practice" type="button" disabled>Mode attente</button>
    <span class="separator"></span>
    <a class="button" href="${import.meta.env.BASE_URL}entrainement.html">Entraînement</a>
    <a class="button" href="${import.meta.env.BASE_URL}midi-test.html">Test MIDI</a>
  </header>
  <p id="status" class="status" role="status"></p>
  <p id="practice-status" class="status practice-status" role="status" hidden></p>
  <main id="score" class="score"></main>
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

let timingsText = '';

function showStatus(): void {
  zoomLabel.textContent = `${Math.round(view.zoom * 100)} %`;
  if (!view.isLoaded) return;
  const position = view.atEnd ? 'fin de la partition' : `mesure ${view.currentMeasure}`;
  status.textContent = `${timingsText} · Curseur : ${position}`;
}

function showPractice(state: PracticeState): void {
  practiceButton.textContent = state.active ? 'Arrêter' : 'Mode attente';
  practiceButton.classList.toggle('active', state.active);
  practiceStatus.hidden = !state.active && state.stats.hits + state.stats.lateHits + state.stats.wrongs === 0;
  const { hits, lateHits, wrongs } = state.stats;
  const counters = `justes ${hits} · après erreur ${lateHits} · fausses notes ${wrongs}`;
  if (state.finished) {
    practiceStatus.textContent = `Terminé ! ${counters}`;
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

async function open(content: string | Blob, title?: string): Promise<void> {
  status.textContent = 'Chargement…';
  status.classList.remove('error');
  try {
    practice.stop();
    timingsText = formatTimings(await view.load(content, title));
    showStatus();
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return; // une autre partition a été ouverte entre-temps
    status.textContent = `Impossible d'ouvrir la partition : ${error instanceof Error ? error.message : String(error)}`;
    status.classList.add('error');
  }
}

async function openSample(): Promise<void> {
  const response = await fetch(SAMPLE_URL);
  await open(await response.text());
}

$<HTMLInputElement>('file').addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  if (file) void open(file, file.name);
  input.value = ''; // pour pouvoir rouvrir le même fichier
});
$('sample').addEventListener('click', () => void openSample());

connectButton.addEventListener('click', async () => {
  connectButton.disabled = true;
  try {
    await midi.connect();
    const devices = midi.devices.filter((device) => device.connected);
    connectButton.textContent = devices.length ? `Piano : ${devices[0].name}` : 'Aucun piano détecté';
    connectButton.disabled = devices.length > 0;
    practiceButton.disabled = false;
  } catch (error) {
    status.textContent = error instanceof MidiUnavailableError ? error.message : String(error);
    status.classList.add('error');
    connectButton.disabled = false;
  }
});
midi.onDevicesChange((devices) => {
  const connected = devices.filter((device) => device.connected);
  connectButton.textContent = connected.length ? `Piano : ${connected[0].name}` : 'Aucun piano détecté';
  connectButton.disabled = connected.length > 0;
});

practiceButton.addEventListener('click', () => {
  if (practice.state.active) practice.stop();
  else practice.start();
});

const actions: Record<string, () => void> = {
  reset: () => view.reset(),
  prev: () => view.previous(),
  next: () => view.next(),
  'zoom-in': () => view.zoomIn(),
  'zoom-out': () => view.zoomOut(),
};
for (const [id, action] of Object.entries(actions)) {
  $(id).addEventListener('click', () => {
    action();
    afterCursorMove();
  });
}

const keys: Record<string, () => void> = {
  ArrowRight: actions.next,
  ' ': actions.next,
  ArrowLeft: actions.prev,
  Home: actions.reset,
  '+': actions['zoom-in'],
  '-': actions['zoom-out'],
};
document.addEventListener('keydown', (event) => {
  const action = keys[event.key];
  if (!action || event.target instanceof HTMLInputElement) return;
  event.preventDefault();
  action();
  afterCursorMove();
});

function afterCursorMove(): void {
  practice.syncToCursor();
  showStatus();
}

showStatus();
void openSample();
