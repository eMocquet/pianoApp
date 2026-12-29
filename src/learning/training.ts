import type { MidiEvent, MidiInput } from '../midi/midi';
import { checkChord, randomChord, type Chord, type ChordCheck, type ChordQuality } from './chords';

export interface TrainingState {
  chord?: Chord;
  /** Résultat des touches enfoncées en ce moment. */
  check: ChordCheck;
  /** Accord réussi, en attente du relâchement des touches avant le suivant. */
  solved: boolean;
  successes: number;
  /** Nombre de fois où une touche étrangère à l'accord a été enfoncée. */
  mistakes: number;
  /** Temps moyen pour trouver un accord, en secondes (undefined avant la première réussite). */
  averageSeconds?: number;
}

/**
 * Mode entraînement : un accord tiré au hasard, à jouer (touches enfoncées ensemble, n'importe quelle octave,
 * renversements acceptés). Une fois réussi, l'accord suivant arrive quand toutes les touches sont relâchées.
 */
export class Training {
  private qualities: ChordQuality[] = ['major', 'minor'];
  private chord?: Chord;
  private check: ChordCheck = 'empty';
  private solved = false;
  private successes = 0;
  private mistakes = 0;
  private totalMs = 0;
  private shownAt = 0;

  constructor(
    private readonly midi: MidiInput,
    private readonly onChange: (state: TrainingState, newChord: boolean) => void,
  ) {
    midi.onEvent((event) => this.handle(event));
  }

  get state(): TrainingState {
    return {
      chord: this.chord,
      check: this.check,
      solved: this.solved,
      successes: this.successes,
      mistakes: this.mistakes,
      averageSeconds: this.successes ? this.totalMs / this.successes / 1000 : undefined,
    };
  }

  setQualities(qualities: ChordQuality[]): void {
    this.qualities = qualities;
  }

  /** Démarre une série : compteurs remis à zéro, premier accord tiré. */
  start(): void {
    this.successes = 0;
    this.mistakes = 0;
    this.totalMs = 0;
    this.nextChord();
  }

  /** Passe à un autre accord sans le compter. */
  skip(): void {
    this.nextChord();
  }

  private nextChord(): void {
    if (this.qualities.length === 0) return;
    this.chord = randomChord(this.qualities, this.chord);
    this.solved = false;
    this.check = 'empty';
    this.shownAt = performance.now();
    this.onChange(this.state, true);
  }

  private handle(event: MidiEvent): void {
    if (!this.chord || event.kind === 'sustain') return;
    const pressed = this.midi.pressedNotes;
    if (this.solved) {
      if (pressed.length === 0) this.nextChord();
      return;
    }
    const previous = this.check;
    this.check = checkChord(pressed, this.chord);
    if (this.check === 'wrong' && previous !== 'wrong' && event.kind === 'note-on') this.mistakes++;
    if (this.check === 'correct') {
      this.solved = true;
      this.successes++;
      this.totalMs += performance.now() - this.shownAt;
    }
    this.onChange(this.state, false);
  }
}
