import './style.css';
import { trackPractice } from './practice-log';
import { icon, labelled } from './icons';
import { MidiInput, MidiUnavailableError, frenchNoteName } from './midi';
import { QUALITIES, chordNameFr, chordSymbol, midiOf, noteNameFr, type Chord, type ChordQuality } from './chords';
import { chordToMusicXml } from './chord-musicxml';
import { VirtualKeyboard } from './keyboard';
import { ScoreView } from './score-view';
import { Training, type TrainingState } from './training';

const base = import.meta.env.BASE_URL;
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

const qualityBoxes = (Object.keys(QUALITIES) as ChordQuality[])
  .map((quality) => {
    const checked = quality === 'major' || quality === 'minor' ? 'checked' : '';
    return `<label class="choice"><input type="checkbox" name="quality" value="${quality}" ${checked} /> ${QUALITIES[quality].label}</label>`;
  })
  .join('');

app.innerHTML = `
  <header class="toolbar">
    <h1>pianoApp — entraînement</h1>
    <button id="connect" type="button">Connecter le piano</button>
    <button id="start" type="button" disabled>Commencer</button>
    <button id="skip" type="button" disabled title="Autre accord, sans le compter">Passer</button>
    <span class="separator"></span>
    <a class="button icon-button" href="${base}" ${labelled('Bibliothèque')}>${icon('library')}</a>
    <a class="button icon-button" href="${base}midi-test.html" ${labelled('Test MIDI', 'Test de la liaison MIDI avec le piano')}>${icon('pulse')}</a>
    <a class="button icon-button" href="${base}aide.html#accords" ${labelled('Aide')}>${icon('help')}</a>
  </header>
  <p id="status" class="status" role="status">Branche le piano puis appuie sur « Connecter le piano ».</p>
  <main class="panel training">
    <section class="options">
      <span>Accords :</span> ${qualityBoxes}
      <label class="choice hint-toggle"><input id="hint" type="checkbox" /> Afficher les notes</label>
    </section>
    <section class="chord-card">
      <p id="chord-name" class="chord-name muted">—</p>
      <p id="chord-symbol" class="chord-symbol"></p>
      <div id="chord-staff" class="chord-staff"></div>
      <p id="chord-notes" class="chord-notes" hidden></p>
      <p id="feedback" class="feedback" role="status"></p>
    </section>
    <section>
      <p id="stats" class="stats muted">Réussis 0 · fausses notes 0</p>
    </section>
  </main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const connectButton = $<HTMLButtonElement>('connect');
const startButton = $<HTMLButtonElement>('start');
const skipButton = $<HTMLButtonElement>('skip');
const hint = $<HTMLInputElement>('hint');
const chordName = $<HTMLParagraphElement>('chord-name');
const chordSymbolText = $<HTMLParagraphElement>('chord-symbol');
const chordNotes = $<HTMLParagraphElement>('chord-notes');
const feedback = $<HTMLParagraphElement>('feedback');
const stats = $<HTMLParagraphElement>('stats');
const card = document.querySelector<HTMLElement>('.chord-card')!;

const midi = new MidiInput();
trackPractice(midi, () => ({ kind: 'chords' }));
const staff = new ScoreView($<HTMLElement>('chord-staff'), { compact: true });
staff.setZoom(1.6);
const keyboard = new VirtualKeyboard($<HTMLElement>('keyboard'));
const training = new Training(midi, render);

/** Touches enfoncées jugées selon l'accord (toute octave) ; touches de l'accord en bleu seulement avec l'aide. */
function refreshKeyboard(): void {
  const chord = training.state.chord;
  keyboard.update({
    expected: chord && hint.checked ? chord.notes.map(midiOf) : [],
    pressed: midi.pressedNotes,
    isCorrect: chord ? (note) => chord.pitchClasses.has(note % 12) : undefined,
  });
}
midi.onEvent(refreshKeyboard);

function selectedQualities(): ChordQuality[] {
  return [...document.querySelectorAll<HTMLInputElement>('input[name="quality"]:checked')].map(
    (box) => box.value as ChordQuality,
  );
}

const FEEDBACK: Record<string, string> = {
  empty: '',
  incomplete: 'Continue…',
  wrong: 'Fausse note',
  correct: 'Bravo ! Relâche les touches pour l’accord suivant.',
};

/** Nom d'une touche enfoncée : orthographe de l'accord pour ses notes (mi♭ en do mineur), dièses sinon. */
function pressedName(note: number, chord: Chord | undefined): string {
  const spelled = chord?.notes.find((chordNote) => midiOf(chordNote) % 12 === note % 12);
  return spelled ? `${noteNameFr(spelled)}${Math.floor(note / 12) - 1}` : frenchNoteName(note);
}

function render(state: TrainingState, newChord: boolean): void {
  const { chord } = state;
  if (chord && newChord) {
    chordName.textContent = chordNameFr(chord);
    chordName.classList.remove('muted');
    chordSymbolText.textContent = chordSymbol(chord);
    chordNotes.textContent = chord.notes.map(noteNameFr).join(' · ');
    void staff.load(chordToMusicXml(chord));
  }
  chordNotes.hidden = !hint.checked;
  refreshKeyboard();
  const pressed = midi.pressedNotes.map((note) => pressedName(note, chord)).join(' ');
  const check = state.solved ? 'correct' : state.check;
  feedback.textContent = [FEEDBACK[check], check === 'wrong' || check === 'incomplete' ? `(${pressed})` : '']
    .filter(Boolean)
    .join(' ');
  card.dataset.check = check;
  const average = state.averageSeconds === undefined ? '' : ` · temps moyen ${state.averageSeconds.toFixed(1)} s`;
  stats.textContent = `Réussis ${state.successes} · fausses notes ${state.mistakes}${average}`;
}

async function connectPiano(): Promise<void> {
  connectButton.disabled = true;
  status.classList.remove('error');
  try {
    await midi.connect();
    const connected = midi.devices.filter((device) => device.connected);
    connectButton.textContent = connected.length ? `Piano : ${connected[0].name}` : 'Aucun piano détecté';
    connectButton.disabled = connected.length > 0;
    status.textContent = 'Choisis les types d’accords puis « Commencer ».';
    startButton.disabled = false;
  } catch (error) {
    status.textContent = error instanceof MidiUnavailableError ? error.message : String(error);
    status.classList.add('error');
    connectButton.disabled = false;
  }
}
connectButton.addEventListener('click', () => void connectPiano());
// Piano déjà autorisé (une page précédente l'a connecté) : reconnecté sans clic.
void MidiInput.isAllowed().then((allowed) => (allowed ? connectPiano() : undefined));

startButton.addEventListener('click', () => {
  const qualities = selectedQualities();
  if (qualities.length === 0) {
    status.textContent = 'Coche au moins un type d’accord.';
    return;
  }
  training.setQualities(qualities);
  training.start();
  startButton.textContent = 'Recommencer';
  skipButton.disabled = false;
  status.textContent = 'Joue l’accord affiché (n’importe quelle octave, renversements acceptés).';
});

skipButton.addEventListener('click', () => training.skip());

for (const box of document.querySelectorAll<HTMLInputElement>('input[name="quality"]')) {
  box.addEventListener('change', () => {
    const qualities = selectedQualities();
    if (qualities.length) training.setQualities(qualities); // pris en compte dès l'accord suivant
  });
}
hint.addEventListener('change', () => {
  chordNotes.hidden = !hint.checked;
  refreshKeyboard();
});
