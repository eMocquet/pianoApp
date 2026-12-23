import type { MidiEvent, MidiInput } from './midi';
import type { ScoreView, StepNote } from './score-view';
import { StepMatcher, type PracticeStats } from './step-matcher';

/** Bilan d'un morceau (ou d'un passage de boucle). */
export interface PracticeReport {
  /** Part des notes jouées justes du premier coup, en pourcentage entier (100 si aucune note). */
  accuracy: number;
  /** Notes jouées (justes du premier coup ou après erreur). */
  notes: number;
  wrongs: number;
  durationMs: number;
  /** Mesures avec des fausses notes, de la plus fautive à la moins fautive. */
  measuresToRework: { measure: number; wrongs: number }[];
}

/** Bilan à partir de compteurs : justes du premier coup sur toutes les notes jouées. */
function accuracyOf({ hits, lateHits }: PracticeStats): number {
  const notes = hits + lateHits;
  return notes ? Math.round((hits / notes) * 100) : 100;
}

export interface PracticeState {
  active: boolean;
  finished: boolean;
  /** Toutes les notes du pas en cours (MIDI). */
  stepNotes: number[];
  /** Notes encore à jouer sur le pas en cours (MIDI). */
  remaining: number[];
  /** Dernière fausse note enfoncée sur le pas en cours, s'il y en a une. */
  lastWrong?: number;
  /** Numéro du passage en cours dans la boucle (1 au premier), si une boucle est active. */
  loopPass?: number;
  stats: PracticeStats;
  /** Bilan du morceau, une fois terminé. */
  report?: PracticeReport;
  /** Pourcentage de justes du dernier passage de boucle terminé. */
  lastPassAccuracy?: number;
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
  private loopPass = 1;
  private startedAt = 0;
  private finishedAt = 0;
  /** Fausses notes par mesure (numérotée à partir de 1), cumulées sur tout l'exercice. */
  private readonly wrongsByMeasure = new Map<number, number>();
  /** Compteurs au début du passage de boucle en cours, pour le bilan du passage. */
  private passStart: PracticeStats = { hits: 0, lateHits: 0, wrongs: 0 };
  private lastPassAccuracy?: number;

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
      loopPass: this.view.loop ? this.loopPass : undefined,
      stats: this.matcher.stats,
      report: this.finished ? this.report() : undefined,
      lastPassAccuracy: this.view.loop ? this.lastPassAccuracy : undefined,
    };
  }

  private report(): PracticeReport {
    const stats = this.matcher.stats;
    return {
      accuracy: accuracyOf(stats),
      notes: stats.hits + stats.lateHits,
      wrongs: stats.wrongs,
      durationMs: this.finishedAt - this.startedAt,
      measuresToRework: [...this.wrongsByMeasure]
        .map(([measure, wrongs]) => ({ measure, wrongs }))
        .sort((a, b) => b.wrongs - a.wrongs || a.measure - b.measure),
    };
  }

  /** Démarre (ou redémarre) au début de la partition, ou de la boucle s'il y en a une ; couleurs et compteurs remis à zéro. */
  start(): void {
    this.view.clearMarks();
    this.view.restart();
    this.loopPass = 1;
    this.matcher.resetStats();
    this.wrongsByMeasure.clear();
    this.passStart = this.matcher.stats;
    this.lastPassAccuracy = undefined;
    this.startedAt = performance.now();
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
      const measure = this.view.currentMeasure;
      this.wrongsByMeasure.set(measure, (this.wrongsByMeasure.get(measure) ?? 0) + 1);
      for (const note of this.notes) {
        if (this.matcher.remaining.includes(note.midi)) this.view.mark(note.note, 'wrong');
      }
    } else if (result.kind === 'hit') {
      for (const note of this.notes) {
        if (note.midi === result.midi) this.view.mark(note.note, result.late ? 'late' : 'ok');
      }
      if (result.complete) {
        this.advance();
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
    // Garde-fou : une boucle sans aucune note à jouer ferait tourner cette recherche indéfiniment.
    for (let skipped = 0; this.notes.length === 0 && !this.view.atEnd && skipped < 10_000; skipped++) {
      this.advance();
      this.notes = this.view.currentStep();
    }
    const wasFinished = this.finished;
    this.finished = this.notes.length === 0;
    if (this.finished && !wasFinished) this.finishedAt = performance.now();
    this.matcher.start(this.notes.map((note) => note.midi));
    this.notify();
  }

  /** Avance d'une position ; à la fin d'un passage de boucle, efface les couleurs pour repartir sur un passage propre. */
  private advance(): void {
    if (this.view.next()) {
      // Bilan du passage qui vient de se terminer.
      const now = this.matcher.stats;
      this.lastPassAccuracy = accuracyOf({
        hits: now.hits - this.passStart.hits,
        lateHits: now.lateHits - this.passStart.lateHits,
        wrongs: now.wrongs - this.passStart.wrongs,
      });
      this.passStart = now;
      this.loopPass++;
      this.view.clearMarks();
    }
  }

  /** La boucle a changé : on repart de son début (ou du début de la partition si elle est retirée). */
  restartLoop(): void {
    if (this.active) this.start();
  }

  private notify(): void {
    this.onChange(this.state);
  }
}
