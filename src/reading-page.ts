import './style.css';
import { trackPractice } from './practice-log';
import { showRoutineBar } from './routine-session';
import { homeLink, icon, labelled } from './icons';
import { MidiInput, MidiUnavailableError, frenchNoteName } from './midi';
import { midiOf } from './chords';
import { VirtualKeyboard } from './keyboard';
import { ScoreView } from './score-view';
import {
  LEVELS,
  MAX_LEVEL,
  hardestNotes,
  isRightKey,
  noteKey,
  notePool,
  noteToMusicXml,
  pickNote,
  readingName,
  readyForNextLevel,
  recordFound,
  type Answer,
  type ClefChoice,
  type NoteStats,
  type ReadingNote,
} from './reading';
import { pupilStorage } from './pupils';

const base = import.meta.env.BASE_URL;
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

app.innerHTML = `
  <header class="toolbar">
    ${homeLink()}
    <h1>pianoApp — lecture</h1>
    <button id="connect" type="button">Connecter le piano</button>
    <button id="start" type="button">Commencer</button>
    <button id="skip" type="button" disabled title="Autre note, sans la compter">Passer</button>
    <span class="separator"></span>
    <a class="button icon-button" href="${base}aide.html#lecture" ${labelled('Aide')}>${icon('help')}</a>
  </header>
  <div id="routine-bar" hidden></div>
  <p id="status" class="status" role="status">Joue la note affichée au piano, ou touche-la sur le clavier à l'écran.</p>
  <main class="panel training">
    <section class="options">
      <label>Clé :
        <select id="clef">
          <option value="G">sol (main droite)</option>
          <option value="F">fa (main gauche)</option>
          <option value="both">les deux</option>
        </select>
      </label>
      <label>Niveau :
        <select id="level">${LEVELS.map(({ level, label }) => `<option value="${level}">${level} — ${label}</option>`).join('')}</select>
      </label>
      <label class="choice" title="Pour débuter : un do à n'importe quelle octave est accepté pour un do">
        <input id="any-octave" type="checkbox" /> n'importe quelle octave
      </label>
      <label class="choice hint-toggle"><input id="hint" type="checkbox" /> Afficher le nom</label>
    </section>
    <section class="chord-card reading-card">
      <div id="note-staff" class="chord-staff reading-staff"></div>
      <p id="note-name" class="chord-notes" hidden></p>
      <p id="feedback" class="feedback" role="status"></p>
    </section>
    <section>
      <p id="stats" class="stats muted">Trouvées 0 · erreurs 0</p>
      <p id="hardest" class="stats muted"></p>
      <button id="reset-stats" type="button" class="link-button" title="Oublie quelles notes sont difficiles">Remettre les statistiques à zéro</button>
    </section>
  </main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const connectButton = $<HTMLButtonElement>('connect');
const startButton = $<HTMLButtonElement>('start');
const skipButton = $<HTMLButtonElement>('skip');
const clefSelect = $<HTMLSelectElement>('clef');
const levelSelect = $<HTMLSelectElement>('level');
const anyOctaveBox = $<HTMLInputElement>('any-octave');
const hint = $<HTMLInputElement>('hint');
const noteName = $<HTMLParagraphElement>('note-name');
const feedback = $<HTMLParagraphElement>('feedback');
const card = document.querySelector<HTMLElement>('.reading-card')!;

const midi = new MidiInput();
trackPractice(midi, () => ({ kind: 'reading' }));
const staff = new ScoreView($<HTMLElement>('note-staff'), { compact: true });
staff.setZoom(1);
const keyboard = new VirtualKeyboard($<HTMLElement>('keyboard'));

// Réglages et statistiques par note, gardés d'une séance à l'autre.
const STORE_KEY = 'pianoApp.reading';
interface Saved {
  clef: ClefChoice;
  level: number;
  anyOctave: boolean;
  hint: boolean;
  stats: Record<string, NoteStats>;
}
const saved: Saved = { clef: 'G', level: 1, anyOctave: false, hint: false, stats: {}, ...JSON.parse(pupilStorage.getItem(STORE_KEY) ?? '{}') };
const save = () => pupilStorage.setItem(STORE_KEY, JSON.stringify(saved));
clefSelect.value = saved.clef;
levelSelect.value = String(saved.level);
anyOctaveBox.checked = saved.anyOctave;
hint.checked = saved.hint;

let current: ReadingNote | undefined;
let shownAt = 0;
let missedThis = false;
let waitingNext = false;
let found = 0;
let errors = 0;
let answers: Answer[] = [];

function pool(): ReadingNote[] {
  const clefs = saved.clef === 'both' ? (['G', 'F'] as const) : [saved.clef];
  return clefs.flatMap((clef) => notePool(clef, saved.level));
}

function refreshKeyboard(): void {
  keyboard.update({
    expected: current && hint.checked ? [midiOf(current)] : [],
    pressed: midi.pressedNotes,
    isCorrect: current ? (note) => isRightKey(current!, note, saved.anyOctave) : undefined,
  });
}
midi.onEvent((event) => {
  refreshKeyboard();
  if (event.kind === 'note-on') answer(event.note);
});
keyboard.onPress((note) => answer(note));

/**
 * Recadre le dessin sur la portée : OSMD laisse une grande page blanche autour, et son zoom s'arrête à 200 %. Fenêtre
 * fixe de 3 interlignes au-dessus et au-dessous des 5 lignes (deux lignes supplémentaires et la clé y tiennent), pour
 * que toutes les notes s'affichent à la même taille.
 */
function fitStaff(): void {
  const svg = $<HTMLElement>('note-staff').querySelector('svg');
  const stave = svg?.querySelector<SVGGraphicsElement>('.vf-stave');
  if (!svg || !stave) return;
  const lines = stave.getBBox();
  const all = svg.getBBox();
  const space = lines.height / 4;
  svg.setAttribute('viewBox', `${all.x - space} ${lines.y - 3 * space} ${all.width + 2 * space} ${lines.height + 6 * space}`);
  svg.removeAttribute('width');
  svg.removeAttribute('height');
}
// OSMD redessine quand la fenêtre change de taille : recadrage refait ensuite.
let fitTimer: number | undefined;
window.addEventListener('resize', () => {
  clearTimeout(fitTimer);
  fitTimer = window.setTimeout(fitStaff, 300);
});

async function nextNote(): Promise<void> {
  current = pickNote(pool(), saved.stats, current);
  missedThis = false;
  waitingNext = false;
  card.dataset.check = 'empty';
  feedback.textContent = '';
  noteName.textContent = readingName(current);
  noteName.hidden = !hint.checked;
  await staff.load(noteToMusicXml(current));
  fitStaff();
  shownAt = performance.now();
  refreshKeyboard();
}

/** Secondes à la française : « 1,8 s ». */
const seconds = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

function answer(note: number): void {
  if (!current || waitingNext) return;
  if (isRightKey(current, note, saved.anyOctave)) {
    const ms = Math.round(performance.now() - shownAt);
    const key = noteKey(current);
    saved.stats[key] = recordFound(saved.stats[key], ms);
    found++;
    answers.push({ firstTry: !missedThis, ms });
    card.dataset.check = 'correct';
    feedback.textContent = `${readingName(current)} ✓ en ${seconds(ms)}`;
    waitingNext = true;
    if (readyForNextLevel(answers) && saved.level < MAX_LEVEL) {
      saved.level++;
      levelSelect.value = String(saved.level);
      answers = [];
      status.textContent = `Bravo ! Niveau ${saved.level} : ${LEVELS[saved.level - 1].label}.`;
    }
    save();
    showStats();
    window.setTimeout(() => void nextNote(), 500);
  } else {
    errors++;
    if (!missedThis) {
      const key = noteKey(current);
      const stats = saved.stats[key] ?? { seen: 0, misses: 0 };
      saved.stats[key] = { ...stats, misses: stats.misses + 1 };
      save();
    }
    missedThis = true;
    card.dataset.check = 'wrong';
    feedback.textContent = `Non : ${frenchNoteName(note)}`;
    showStats();
  }
}

function showStats(): void {
  const recent = answers.slice(-20);
  const average = recent.length ? ` · temps moyen ${seconds(recent.reduce((sum, a) => sum + a.ms, 0) / recent.length)}` : '';
  $('stats').textContent = `Trouvées ${found} · erreurs ${errors}${average}`;
  const hardest = hardestNotes(pool(), saved.stats);
  $('hardest').textContent = hardest.length ? `À revoir : ${hardest.map(readingName).join(', ')}` : '';
}

function restart(): void {
  answers = [];
  skipButton.disabled = false;
  startButton.textContent = 'Recommencer';
  showStats();
  void nextNote();
}

startButton.addEventListener('click', () => {
  found = errors = 0;
  status.textContent = 'Joue la note affichée.';
  restart();
});
skipButton.addEventListener('click', () => void nextNote());
clefSelect.addEventListener('change', () => {
  saved.clef = clefSelect.value as ClefChoice;
  save();
  if (current) restart();
});
levelSelect.addEventListener('change', () => {
  saved.level = Number(levelSelect.value);
  save();
  if (current) restart();
});
anyOctaveBox.addEventListener('change', () => {
  saved.anyOctave = anyOctaveBox.checked;
  save();
});
hint.addEventListener('change', () => {
  saved.hint = hint.checked;
  noteName.hidden = !hint.checked;
  save();
  refreshKeyboard();
});
$('reset-stats').addEventListener('click', () => {
  if (!confirm('Remettre à zéro les statistiques de lecture (notes difficiles, temps) ?')) return;
  saved.stats = {};
  save();
  showStats();
});
showStats();
void showRoutineBar($('routine-bar'));

async function connectPiano(): Promise<void> {
  connectButton.disabled = true;
  status.classList.remove('error');
  try {
    await midi.connect();
    const connected = midi.devices.filter((device) => device.connected);
    connectButton.textContent = connected.length ? `Piano : ${connected[0].name}` : 'Aucun piano détecté';
    connectButton.disabled = connected.length > 0;
  } catch (error) {
    status.textContent = error instanceof MidiUnavailableError ? error.message : String(error);
    status.classList.add('error');
    connectButton.disabled = false;
  }
}
connectButton.addEventListener('click', () => void connectPiano());
// Piano déjà autorisé (une page précédente l'a connecté) : reconnecté sans clic.
void MidiInput.isAllowed().then((allowed) => (allowed ? connectPiano() : undefined));
