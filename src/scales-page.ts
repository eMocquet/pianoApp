import './style.css';
import { icon, labelled } from './icons';
import { ScoreView } from './score-view';
import { saveExerciseScore } from './library';
import {
  KINDS,
  isMinor,
  octaveFingers,
  scaleKey,
  scaleMusicXml,
  frenchTonic,
  tonicsFor,
  type ScaleHands,
  type ScaleKind,
  type ScaleOptions,
  type ScaleRhythm,
} from './scales';

const base = import.meta.env.BASE_URL;
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

const TEMPOS = [40, 50, 60, 70, 80, 90, 100, 110, 120];

app.innerHTML = `
  <header class="toolbar">
    <h1>pianoApp — gammes et arpèges</h1>
    <button id="random" type="button" title="Tonalité tirée au hasard, mêmes réglages">Au hasard</button>
    <span class="separator"></span>
    <a class="button icon-button" href="${base}" ${labelled('Bibliothèque')}>${icon('library')}</a>
    <a class="button icon-button" href="${base}aide.html#gammes" ${labelled('Aide')}>${icon('help')}</a>
  </header>
  <p id="status" class="status" role="status">Choisis l'exercice, puis travaille-le dans l'écran Partition : mode attente, en mesure, boucle, montée de tempo.</p>
  <main class="panel scales">
    <section class="options">
      <label>Exercice :
        <select id="kind">${KINDS.map(({ kind, label }) => `<option value="${kind}">${label}</option>`).join('')}</select>
      </label>
      <label>Tonalité : <select id="tonic"></select></label>
      <label>Mains :
        <select id="hands">
          <option value="right">main droite</option>
          <option value="left">main gauche</option>
          <option value="both">les deux (à l'octave)</option>
        </select>
      </label>
      <label>Étendue :
        <select id="octaves">
          <option value="1">1 octave</option>
          <option value="2">2 octaves</option>
        </select>
      </label>
      <label>Rythme :
        <select id="rhythm">
          <option value="quarter">noires</option>
          <option value="eighth">croches</option>
        </select>
      </label>
      <label>Tempo : ♩ =
        <select id="bpm">${TEMPOS.map((bpm) => `<option value="${bpm}">${bpm}</option>`).join('')}</select>
      </label>
      <label class="choice"><input id="fingering" type="checkbox" checked /> doigtés</label>
    </section>
    <section class="scale-preview">
      <h2 id="scale-title"></h2>
      <p id="fingering-note" class="muted"></p>
      <div id="scale-staff" class="scale-staff"></div>
      <div class="scale-actions">
        <button id="work-tempo" type="button" class="primary">${icon('metronome')}Travailler en mesure</button>
        <button id="work-wait" type="button">${icon('target')}Mode attente</button>
      </div>
    </section>
  </main>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const kindSelect = $<HTMLSelectElement>('kind');
const tonicSelect = $<HTMLSelectElement>('tonic');
const handsSelect = $<HTMLSelectElement>('hands');
const octavesSelect = $<HTMLSelectElement>('octaves');
const rhythmSelect = $<HTMLSelectElement>('rhythm');
const bpmSelect = $<HTMLSelectElement>('bpm');
const fingeringBox = $<HTMLInputElement>('fingering');
const status = $<HTMLParagraphElement>('status');
// Compact : sans titre (déjà au-dessus) ni curseur, qui n'a rien à suivre dans un aperçu.
const view = new ScoreView($<HTMLElement>('scale-staff'), { compact: true });

// Derniers réglages, gardés d'une visite à l'autre.
const STORAGE_KEY = 'pianoApp.scales';
const DEFAULTS: ScaleOptions = { kind: 'major', tonic: 'C', hands: 'right', octaves: 1, rhythm: 'quarter', bpm: 60, fingering: true };

function fillTonics(kind: ScaleKind, selected: string): void {
  const tonics = tonicsFor(kind);
  const minor = isMinor(kind);
  tonicSelect.innerHTML = tonics
    .map((tonic) => `<option value="${tonic}">${frenchTonic(tonic)} ${minor ? 'mineur' : 'majeur'}</option>`)
    .join('');
  tonicSelect.value = tonics.includes(selected) ? selected : tonics[0];
}

function readOptions(): ScaleOptions {
  return {
    kind: kindSelect.value as ScaleKind,
    tonic: tonicSelect.value,
    hands: handsSelect.value as ScaleHands,
    octaves: Number(octavesSelect.value) as 1 | 2,
    rhythm: rhythmSelect.value as ScaleRhythm,
    bpm: Number(bpmSelect.value),
    fingering: fingeringBox.checked,
  };
}

function applyOptions(options: ScaleOptions): void {
  kindSelect.value = options.kind;
  fillTonics(options.kind, options.tonic);
  handsSelect.value = options.hands;
  octavesSelect.value = String(options.octaves);
  rhythmSelect.value = options.rhythm;
  bpmSelect.value = String(options.bpm);
  fingeringBox.checked = options.fingering;
}

{
  let saved: Partial<ScaleOptions> = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ScaleOptions>;
  } catch {
    // réglages illisibles : valeurs par défaut
  }
  applyOptions({ ...DEFAULTS, ...saved });
}

let rendering = Promise.resolve();

/** Redessine l'aperçu (et garde les réglages). */
function refresh(): void {
  const options = readOptions();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  const { xml, title } = scaleMusicXml(options);
  $('scale-title').textContent = title;
  // Doigté inconnu pour cette tonalité : dit plutôt que deviné.
  const hands: ('right' | 'left')[] = options.hands === 'both' ? ['right', 'left'] : [options.hands];
  const missing = options.fingering && hands.some((hand) => !octaveFingers(options.kind, options.tonic, hand));
  $('fingering-note').textContent = missing ? 'Pas de doigté indiqué pour cette tonalité : celui de ton professeur ou de ta méthode.' : '';
  rendering = rendering.then(() => view.load(xml, title).then(() => undefined)).catch((error) => {
    status.textContent = `Aperçu impossible : ${error instanceof Error ? error.message : String(error)}`;
  });
}

kindSelect.addEventListener('change', () => {
  fillTonics(kindSelect.value as ScaleKind, tonicSelect.value);
  refresh();
});
for (const control of [tonicSelect, handsSelect, octavesSelect, rhythmSelect, bpmSelect, fingeringBox]) {
  control.addEventListener('change', refresh);
}
$('random').addEventListener('click', () => {
  const tonics = tonicsFor(kindSelect.value as ScaleKind).filter((tonic) => tonic !== tonicSelect.value);
  tonicSelect.value = tonics[Math.floor(Math.random() * tonics.length)];
  refresh();
});

/** Enregistre l'exercice dans la bibliothèque (même fiche pour les mêmes réglages) et l'ouvre dans l'écran Partition. */
async function work(mode: 'mesure' | 'attente'): Promise<void> {
  const options = readOptions();
  const { xml, title, measures } = scaleMusicXml(options);
  try {
    const entry = await saveExerciseScore(scaleKey(options), title, xml, measures);
    localStorage.setItem('pianoApp.exercise', mode);
    location.assign(`${base}partition.html?id=${encodeURIComponent(entry.id)}`);
  } catch (error) {
    status.textContent = `Enregistrement impossible : ${error instanceof Error ? error.message : String(error)}`;
  }
}
$('work-tempo').addEventListener('click', () => void work('mesure'));
$('work-wait').addEventListener('click', () => void work('attente'));

refresh();
