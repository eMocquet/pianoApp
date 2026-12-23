import type { MidiEvent, MidiInput } from './midi';
import type { ScoreView, StepNote } from './score-view';
import { StepMatcher, type PracticeStats } from './step-matcher';

export interface PracticeState {
  active: boolean;
  finished: boolean;
  /** Toutes les notes du pas en cours (MIDI). */
  stepNotes: number[];
  /** Notes encore à jouer sur le pas en cours (MIDI). */
  remaining: number[];
  /** Dernière fausse note enfoncée sur le pas en cours, s'il y en a une. */
  lastWrong?: number;
  stats: PracticeStats;
}

/**
 * Mode attente : la partition n'avance que quand toutes les notes du pas en cours ont été jouées.
 * Relie le piano (MidiInput), la partition (ScoreView) et la comparaison (StepMatcher), et colore les notes.
 */
export class Practice {
  private readonly matcher = new StepMatcher();
  private notes: StepNote[] = [];
  private active = false;
  private finished = false;
  private lastWrong?: number;

  constructor(
    private readonly view: ScoreView,
    midi: MidiInput,
    private readonly onChange: (state: PracticeState) => void,
  ) {
    midi.onEvent((event) => this.handle(event));
  }

  get state(): PracticeState {
    return {
      active: this.active,
      finished: this.finished,
      stepNotes: [...new Set(this.notes.map((note) => note.midi))],
      remaining: this.matcher.remaining,
      lastWrong: this.lastWrong,
      stats: this.matcher.stats,
    };
  }

  /** Démarre (ou redémarre) depuis le début de la partition, couleurs et compteurs remis à zéro. */
  start(): void {
    this.view.clearMarks();
    this.view.reset();
    this.matcher.resetStats();
    this.active = true;
    this.finished = false;
    this.prepareStep();
  }

  stop(): void {
    this.active = false;
    this.notify();
  }

  /** Reprend à la position actuelle du curseur, après un déplacement à la main. */
  syncToCursor(): void {
    if (!this.active) return;
    this.finished = false;
    this.prepareStep();
  }

  private handle(event: MidiEvent): void {
    if (!this.active || this.finished || event.kind !== 'note-on') return;
    const result = this.matcher.press(event.note);
    if (result.kind === 'wrong') {
      this.lastWrong = result.midi;
      for (const note of this.notes) {
        if (this.matcher.remaining.includes(note.midi)) this.view.mark(note.element, 'wrong');
      }
    } else if (result.kind === 'hit') {
      for (const note of this.notes) {
        if (note.midi === result.midi) this.view.mark(note.element, result.late ? 'late' : 'ok');
      }
      if (result.complete) {
        this.view.next();
        this.prepareStep();
        return;
      }
    }
    this.notify();
  }

  /** Prépare le pas sous le curseur ; saute les positions sans note à jouer (silences, suites de liaison). */
  private prepareStep(): void {
    this.lastWrong = undefined;
    this.notes = this.view.currentStep();
    while (this.notes.length === 0 && !this.view.atEnd) {
      this.view.next();
      this.notes = this.view.currentStep();
    }
    this.finished = this.notes.length === 0;
    this.matcher.start(this.notes.map((note) => note.midi));
    this.notify();
  }

  private notify(): void {
    this.onChange(this.state);
  }
}
