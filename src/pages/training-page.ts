import { trackPractice } from '../storage/practice-log';
import { homeLink, icon, labelled } from '../ui/icons';
import { MidiInput, frenchNoteName } from '../midi/midi';
import { QUALITIES, chordNameFr, chordSymbol, midiOf, noteNameFr, type Chord, type ChordQuality } from '../learning/chords';
import { chordToMusicXml } from '../learning/chord-musicxml';
import { VirtualKeyboard } from '../ui/keyboard';
import { ScoreView } from '../score/score-view';
import { Training, type TrainingState } from '../learning/training';
import { setupPianoButton } from '../ui/piano-button';
import { $, appRoot } from '../ui/dom';
import { urlOf } from '../views';

const app = appRoot();

const qualityBoxes = (Object.keys(QUALITIES) as ChordQuality[])
  .map((quality) => {
    const checked = quality === 'major' || quality === 'minor' ? 'checked' : '';
    return `<label class="choice"><input type="checkbox" name="quality" value="${quality}" ${checked} /> ${QUALITIES[quality].label}</label>`;
  })
  .join('');

app.innerHTML = `
  <header class="toolbar">
    ${homeLink()}
    <h1>pianoApp — entraînement</h1>
    <button id="connect" type="button">Connecter le piano</button>
    <button id="start" type="button" disabled>Commencer</button>
    <button id="skip" type="button" disabled title="Autre accord, sans le compter">Passer</button>
    <span class="separator"></span>
    <a class="button icon-button" href="${urlOf('midi-test')}" ${labelled('Test MIDI', 'Test de la liaison MIDI avec le piano')}>${icon('pulse')}</a>
    <a class="button icon-button" href="${urlOf('aide', { hash: 'accords' })}" ${labelled('Aide')}>${icon('help')}</a>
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

setupPianoButton(midi, connectButton, status, () => {
  status.textContent = 'Choisis les types d’accords puis « Commencer ».';
  startButton.disabled = false;
});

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
