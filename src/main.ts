import './style.css';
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
    <a class="button" href="${import.meta.env.BASE_URL}midi-test.html">Test MIDI</a>
  </header>
  <p id="status" class="status" role="status"></p>
  <main id="score" class="score"></main>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const zoomLabel = $<HTMLSpanElement>('zoom');
const view = new ScoreView($<HTMLElement>('score'));

let timingsText = '';

function showStatus(): void {
  zoomLabel.textContent = `${Math.round(view.zoom * 100)} %`;
  if (!view.isLoaded) return;
  const position = view.atEnd ? 'fin de la partition' : `mesure ${view.currentMeasure}`;
  status.textContent = `${timingsText} · Curseur : ${position}`;
}

function formatTimings({ loadMs, renderMs }: RenderTimings): string {
  return `Chargement ${loadMs.toFixed(0)} ms, affichage ${renderMs.toFixed(0)} ms`;
}

async function open(content: string | Blob, title?: string): Promise<void> {
  status.textContent = 'Chargement…';
  status.classList.remove('error');
  try {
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
    showStatus();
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
  showStatus();
});

showStatus();
void openSample();
