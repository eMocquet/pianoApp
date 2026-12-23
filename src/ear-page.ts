import './style.css';
import { trackPractice } from './practice-log';
import { icon, labelled } from './icons';
import { MidiInput, MidiUnavailableError, frenchNoteName } from './midi';
import { VirtualKeyboard } from './keyboard';
import { ScoreView } from './score-view';
import { SoundChooser } from './sound';
import {
  EarRound,
  KEYS,
  LEVELS,
  MAX_LEVEL,
  degreePitches,
  keyId,
  midiOfPitch,
  nextPhrase,
  phraseMusicXml,
  readyForNextLevel,
  type EarKey,
} from './ear';

const base = import.meta.env.BASE_URL;
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

app.innerHTML = `
  <header class="toolbar">
    <h1>pianoApp — écoute et répète</h1>
    <button id="connect" type="button">Connecter le piano</button>
    <button id="start" type="button">Commencer</button>
    <button id="replay" type="button" disabled title="Réécouter la phrase (Espace)">Réécouter</button>
    <button id="reveal" type="button" disabled title="Montrer la phrase sur la portée (la phrase ne compte pas comme trouvée du premier coup)">Montrer</button>
    <button id="skip" type="button" disabled title="Autre phrase">Passer</button>
    <span class="separator"></span>
    <a class="button icon-button" href="${base}" ${labelled('Bibliothèque')}>${icon('library')}</a>
    <a class="button icon-button" href="${base}aide.html#oreille" ${labelled('Aide')}>${icon('help')}</a>
  </header>
  <p id="status" class="status" role="status">L'app joue une courte phrase : rejoue-la au piano, note après note. Une fausse note fait reprendre au début.</p>
  <main class="panel training">
    <section class="options">
      <label>Tonalité :
        <select id="key">${KEYS.map((key) => `<option value="${keyId(key)}">${key.label}</option>`).join('')}</select>
      </label>
      <label>Niveau :
        <select id="level">${LEVELS.map(({ level, label }) => `<option value="${level}">${level} — ${label}</option>`).join('')}</select>
      </label>
      <label>Tempo :
        <select id="tempo">
          <option value="60">lent</option>
          <option value="80">modéré</option>
          <option value="100">allant</option>
        </select>
      </label>
      <label class="choice" title="L'accord de la tonalité sonne avant chaque phrase, pour se repérer">
        <input id="cadence" type="checkbox" checked /> accord de repère
      </label>
      <label class="choice" title="Pour débuter : la bonne note à n'importe quelle octave est acceptée">
        <input id="any-octave" type="checkbox" /> n'importe quelle octave
      </label>
    </section>
    <section class="chord-card ear-card">
      <ol id="dots" class="ear-dots" aria-label="Notes retrouvées"></ol>
      <p id="feedback" class="feedback" role="status"></p>
      <div id="phrase-staff" class="ear-staff" hidden></div>
    </section>
    <section>
      <p id="stats" class="stats muted"></p>
      <button id="reset-stats" type="button" class="link-button">Remettre les statistiques à zéro</button>
    </section>
  </main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const connectButton = $<HTMLButtonElement>('connect');
const startButton = $<HTMLButtonElement>('start');
const replayButton = $<HTMLButtonElement>('replay');
const revealButton = $<HTMLButtonElement>('reveal');
const skipButton = $<HTMLButtonElement>('skip');
const keySelect = $<HTMLSelectElement>('key');
const levelSelect = $<HTMLSelectElement>('level');
const tempoSelect = $<HTMLSelectElement>('tempo');
const cadenceBox = $<HTMLInputElement>('cadence');
const anyOctaveBox = $<HTMLInputElement>('any-octave');
const feedback = $<HTMLParagraphElement>('feedback');
const dots = $<HTMLOListElement>('dots');
const staffBox = $<HTMLElement>('phrase-staff');
const card = document.querySelector<HTMLElement>('.ear-card')!;

const midi = new MidiInput();
trackPractice(midi, () => ({ kind: 'ear' }));
const sounds = new SoundChooser(midi);
const staff = new ScoreView(staffBox, { compact: true });
const keyboard = new VirtualKeyboard($<HTMLElement>('keyboard'));

// Réglages et statistiques, gardés d'une visite à l'autre.
interface Saved {
  key: string;
  level: number;
  tempo: number;
  cadence: boolean;
  anyOctave: boolean;
  /** Phrases du niveau en cours : trouvée du premier coup ou non (les 8 dernières servent à monter de niveau). */
  history: boolean[];
  found: number;
  firstTry: number;
}
const STORAGE_KEY = 'pianoApp.ear';
const saved: Saved = {
  key: 'C',
  level: 1,
  tempo: 80,
  cadence: true,
  anyOctave: false,
  history: [],
  found: 0,
  firstTry: 0,
  ...(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Saved>;
    } catch {
      return {};
    }
  })(),
};
const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
keySelect.value = saved.key;
levelSelect.value = String(saved.level);
tempoSelect.value = String(saved.tempo);
cadenceBox.checked = saved.cadence;
anyOctaveBox.checked = saved.anyOctave;

const currentKey = (): EarKey => KEYS.find((key) => keyId(key) === saved.key) ?? KEYS[0];

let round: EarRound | undefined;
let phrase: number[] | undefined;
/** Jusqu'à quand l'app joue (les touches enfoncées pendant ce temps ne comptent pas). */
let playingUntil = 0;
let nextTimer: number | undefined;

function showStats(): void {
  const percent = saved.found ? Math.round((saved.firstTry / saved.found) * 100) : 0;
  const recent = saved.history.slice(-8);
  $('stats').textContent =
    `Phrases retrouvées ${saved.found} · du premier coup ${saved.firstTry}${saved.found ? ` (${percent} %)` : ''}` +
    (saved.level < MAX_LEVEL ? ` · niveau suivant : 6 du premier coup sur les 8 dernières (${recent.filter(Boolean).length}/${recent.length})` : '');
}

function showDots(): void {
  dots.innerHTML = '';
  if (!round) return;
  round.midis.forEach((note, index) => {
    const dot = document.createElement('li');
    const found = index < round!.position || round!.finished || round!.revealed;
    dot.className = found ? 'found' : '';
    dot.textContent = found ? frenchNoteName(note) : '?';
    dots.append(dot);
  });
}

function refreshKeyboard(): void {
  keyboard.update({
    expected: round?.revealed ? round.midis.slice(round.position) : [],
    pressed: midi.pressedNotes,
  });
}

/** Joue la phrase (précédée de l'accord de repère) ; les touches enfoncées pendant ce temps sont ignorées. */
async function playPhrase(): Promise<void> {
  if (!round) return;
  const sound = await sounds.prepare();
  const beat = 60_000 / saved.tempo;
  let at = performance.now() + 100;
  if (saved.cadence) {
    const pitches = degreePitches(currentKey());
    for (const degree of [0, 2, 4]) {
      const note = midiOfPitch(pitches.get(degree)!) - 12; // accord une octave plus bas, pour ne pas se confondre avec la phrase
      sound.noteOn(note, 60, at);
      sound.noteOff(note, at + 900);
    }
    at += 1400;
  }
  for (const note of round.midis) {
    sound.noteOn(note, 80, at);
    sound.noteOff(note, at + beat * 0.9);
    at += beat;
  }
  playingUntil = at;
  feedback.textContent = 'Écoute…';
  card.dataset.check = 'empty';
  window.setTimeout(() => {
    if (round && !round.finished && !round.revealed) feedback.textContent = 'À toi : rejoue la phrase.';
  }, Math.max(0, at - performance.now()));
}

async function newPhrase(): Promise<void> {
  clearTimeout(nextTimer);
  const level = LEVELS[saved.level - 1];
  phrase = nextPhrase(level, phrase);
  const pitches = degreePitches(currentKey());
  round = new EarRound(phrase.map((degree) => midiOfPitch(pitches.get(degree)!)), saved.anyOctave);
  staffBox.hidden = true;
  replayButton.disabled = revealButton.disabled = skipButton.disabled = false;
  startButton.textContent = 'Recommencer';
  showDots();
  refreshKeyboard();
  await playPhrase();
}

/** Montre la phrase écrite (après l'avoir trouvée, ou sur demande). */
async function showPhrase(): Promise<void> {
  if (!phrase) return;
  const pitches = degreePitches(currentKey());
  staffBox.hidden = false;
  await staff.load(phraseMusicXml(phrase.map((degree) => pitches.get(degree)!), currentKey()));
}

function finishRound(): void {
  if (!round) return;
  saved.found++;
  if (round.firstTry) saved.firstTry++;
  saved.history = [...saved.history, round.firstTry].slice(-20);
  let message = round.firstTry ? 'Bravo, du premier coup !' : `Trouvée (${round.errors} ${round.errors > 1 ? 'erreurs' : 'erreur'}).`;
  if (saved.level < MAX_LEVEL && readyForNextLevel(saved.history)) {
    saved.level++;
    saved.history = [];
    levelSelect.value = String(saved.level);
    message += ` Niveau ${saved.level} : ${LEVELS[saved.level - 1].label}.`;
  }
  save();
  feedback.textContent = message;
  card.dataset.check = 'ok';
  showStats();
  void showPhrase();
  nextTimer = window.setTimeout(() => void newPhrase(), 2500);
}

function answer(note: number): void {
  if (!round || performance.now() < playingUntil) return;
  const result = round.press(note);
  if (result === 'ignored') return;
  if (result === 'wrong') {
    feedback.textContent = `${frenchNoteName(note)} : ce n'est pas ça, reprends au début.`;
    card.dataset.check = 'wrong';
  } else if (result === 'ok') {
    feedback.textContent = '';
    card.dataset.check = 'empty';
  } else {
    finishRound();
  }
  showDots();
}

midi.onEvent((event) => {
  refreshKeyboard();
  if (event.kind === 'note-on') answer(event.note);
});
keyboard.onPress((note) => answer(note));

startButton.addEventListener('click', () => void newPhrase());
replayButton.addEventListener('click', () => {
  if (!round) return;
  round.replays++;
  void playPhrase();
});
revealButton.addEventListener('click', () => {
  if (!round || round.finished) return;
  round.revealed = true;
  saved.history = [...saved.history, false].slice(-20);
  save();
  feedback.textContent = 'Voici la phrase : écoute-la encore, puis passe à la suivante.';
  card.dataset.check = 'empty';
  showDots();
  refreshKeyboard();
  showStats();
  void showPhrase();
});
skipButton.addEventListener('click', () => void newPhrase());
document.addEventListener('keydown', (event) => {
  if (event.key !== ' ' || event.target instanceof HTMLSelectElement || event.target instanceof HTMLButtonElement) return;
  event.preventDefault();
  replayButton.click();
});

keySelect.addEventListener('change', () => {
  saved.key = keySelect.value;
  save();
  if (round) void newPhrase();
});
levelSelect.addEventListener('change', () => {
  saved.level = Number(levelSelect.value);
  saved.history = [];
  save();
  showStats();
  if (round) void newPhrase();
});
tempoSelect.addEventListener('change', () => {
  saved.tempo = Number(tempoSelect.value);
  save();
});
cadenceBox.addEventListener('change', () => {
  saved.cadence = cadenceBox.checked;
  save();
});
anyOctaveBox.addEventListener('change', () => {
  saved.anyOctave = anyOctaveBox.checked;
  save();
  if (round) void newPhrase();
});
$('reset-stats').addEventListener('click', () => {
  saved.found = saved.firstTry = 0;
  saved.history = [];
  save();
  showStats();
});
showStats();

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
void MidiInput.isAllowed().then((allowed) => (allowed ? connectPiano() : undefined));
