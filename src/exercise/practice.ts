import type { MidiEvent, MidiInput } from '../midi/midi';
import { isMine, playNotes, wholeNoteMs, type MyHands } from '../score/player';
import type { ScoreView, StepNote } from '../score/score-view';
import type { SoundOutput } from '../midi/sound';
import { StepMatcher, type PracticeStats } from './step-matcher';
import { DynamicsTally, type DynamicJudgement, type DynamicTarget, type DynamicsSummary } from '../score/dynamics';
import type { Note } from 'opensheetmusicdisplay';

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
  /** Nuances jouées contre nuances écrites, si la partition en porte (et le jugement est actif). */
  dynamics?: DynamicsSummary;
  /** Commencé en cours de partition, notes sautées au curseur ou mains changées en route : pas un passage complet. */
  partial: boolean;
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
  /** Nuance de la dernière note juste jugée. */
  lastDynamic?: DynamicJudgement;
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
  private partial = false;
  /** Pas attendu, et pas le plus avancé atteint en jouant (instants joués) : au-delà, des notes ont été sautées. */
  private stepTime = 0;
  private reached = 0;
  /** Mains jouées depuis le début de l'exercice. */
  private startHands: MyHands = 'both';
  /** Où et quand l'exercice a été arrêté avant la fin, pour le continuer avec ses compteurs. */
  private paused?: { time: number; at: number; hands: MyHands };
  /** Fausses notes par mesure (numérotée à partir de 1), cumulées sur tout l'exercice. */
  private readonly wrongsByMeasure = new Map<number, number>();
  /** Compteurs au début du passage de boucle en cours, pour le bilan du passage. */
  private passStart: PracticeStats = { hits: 0, lateHits: 0, wrongs: 0 };
  private lastPassAccuracy?: number;
  /** Nuance demandée pour une note (rien : pas de jugement des nuances). */
  dynamicsOf?: (note: Note) => DynamicTarget | undefined;
  private readonly dynamics = new DynamicsTally();
  /** Notes du pas en cours que joue l'app (accompagnement), et si elles ont déjà sonné. */
  private appNotes: StepNote[] = [];
  private appPlayed = false;
  private appTimer?: number;
  /**
   * Reprise après une fausse note : instant joué (rondes, reprises dépliées) du pas où elle a eu lieu. Jusqu'à lui, les
   * notes rejouées ne comptent pas ; ses notes à lui comptent « après erreur ».
   */
  private replayUntil?: number;
  private restartTimer?: number;
  /** Reprendre au début de la mesure après une fausse note (au lieu d'attendre la bonne note sur place). */
  restartOnWrong = false;
  /** Mains jouées par l'utilisateur : les autres sont jouées par l'app et ne sont ni attendues ni comptées. */
  myHands: MyHands = 'both';
  /** Facteur de tempo, pour la durée des pas que l'app joue seule. */
  tempoFactor = 1;
  /** Son de l'accompagnement (le piano, ou celui de l'app). */
  sound?: () => SoundOutput;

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
      lastDynamic: this.dynamics.last,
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
      dynamics: this.dynamics.summary(),
      partial: this.partial,
    };
  }

  /**
   * Démarre (ou redémarre) au début de la partition, ou de la boucle s'il y en a une ; couleurs et compteurs remis à
   * zéro. Avec `fromCursor` : continue l'exercice arrêté si le curseur n'a pas bougé depuis (compteurs gardés), sinon
   * commence au début de la mesure du curseur.
   */
  start(options: { fromCursor?: boolean } = {}): void {
    const paused = this.paused;
    this.paused = undefined;
    this.cancelReplay();
    if (options.fromCursor && paused && paused.hands === this.myHands && Math.abs(paused.time - this.view.playedTime) < 1e-6) {
      this.startedAt += performance.now() - paused.at; // la pause ne compte pas dans la durée
      this.active = true;
      this.prepareStep();
      return;
    }
    this.view.clearMarks();
    if (options.fromCursor) this.view.moveMeasure(0);
    else this.view.restart();
    this.partial = !!options.fromCursor && this.view.playedTime > 1e-6;
    this.stepTime = this.reached = this.view.playedTime;
    this.startHands = this.myHands;
    this.loopPass = 1;
    this.matcher.resetStats();
    this.wrongsByMeasure.clear();
    this.dynamics.reset();
    this.passStart = this.matcher.stats;
    this.lastPassAccuracy = undefined;
    this.startedAt = performance.now();
    this.active = true;
    this.finished = false;
    this.prepareStep();
  }

  stop(): void {
    if (this.active) {
      // Dans une boucle, on repart toujours de son début.
      const resumable = !this.finished && !this.view.loop;
      this.paused = resumable ? { time: this.view.playedTime, at: performance.now(), hands: this.myHands } : undefined;
    }
    this.active = false;
    this.cancelReplay();
    clearTimeout(this.appTimer);
    if (this.myHands !== 'both') this.sound?.().allOff();
    this.notify();
  }

  /**
   * Reprend à la position actuelle du curseur, après un déplacement à la main ou un changement de main. Revenir au
   * début recommence l'exercice ; revenir en arrière garde le passage complet, sauter des notes non.
   */
  syncToCursor(): void {
    if (!this.active) return;
    const time = this.view.playedTime;
    const moved = Math.abs(time - this.stepTime) > 1e-6;
    if (moved && time < 1e-6) {
      this.start();
      return;
    }
    if (this.finished && !moved) return; // déjà terminé, bilan donné
    if (this.finished || time > this.reached + 1e-6) this.partial = true;
    if (this.myHands !== this.startHands) {
      if (this.reached > 1e-6) this.partial = true;
      this.startHands = this.myHands;
    }
    this.cancelReplay();
    this.finished = false;
    this.prepareStep();
  }

  private handle(event: MidiEvent): void {
    // Pendant un pas que l'app joue seule, ou juste avant une reprise de mesure, les touches enfoncées ne comptent pas.
    if (!this.active || this.finished || event.kind !== 'note-on' || this.notes.length === 0) return;
    if (this.restartTimer !== undefined) return;
    const result = this.matcher.press(event.note);
    if (result.kind === 'wrong') {
      this.lastWrong = result.midi;
      const measure = this.view.currentMeasure;
      this.wrongsByMeasure.set(measure, (this.wrongsByMeasure.get(measure) ?? 0) + 1);
      for (const note of this.notes) {
        if (this.matcher.remaining.includes(note.midi)) this.view.mark(note.note, 'wrong');
      }
      if (this.restartOnWrong) this.scheduleReplay();
    } else if (result.kind === 'hit') {
      // L'accompagnement du pas sonne avec la première bonne note.
      if (!this.appPlayed) this.playApp();
      for (const note of this.notes) {
        if (note.midi === result.midi) this.view.mark(note.note, result.late ? 'late' : 'ok');
      }
      const played = this.notes.find((note) => note.midi === result.midi);
      const dynamic = played && this.dynamicsOf?.(played.note);
      if (dynamic) this.dynamics.add(dynamic, event.velocity);
      if (result.complete) {
        this.advance();
        this.prepareStep();
        return;
      }
    }
    this.notify();
  }

  /**
   * Prépare le pas sous le curseur : sépare les notes de l'utilisateur de celles de l'app (accompagnement), saute les
   * positions sans note (silences, suites de liaison). Un pas où seule l'app joue est joué par elle, puis le curseur
   * avance après sa durée, au tempo réglé.
   */
  private prepareStep(): void {
    clearTimeout(this.appTimer);
    this.lastWrong = undefined;
    this.appPlayed = false;
    // Garde-fou : une boucle sans aucune note à jouer ferait tourner cette recherche indéfiniment.
    for (let skipped = 0; skipped < 10_000; skipped++) {
      const step = this.view.currentStep();
      this.notes = step.filter((note) => isMine(note.hand, this.myHands));
      this.appNotes = step.filter((note) => !isMine(note.hand, this.myHands));
      if (this.notes.length > 0 || this.view.atEnd) break;
      if (this.appNotes.length > 0) {
        this.playApp();
        const wait = this.view.stepLengthWhole() * wholeNoteMs(this.view.currentBpm * this.tempoFactor);
        this.appTimer = window.setTimeout(() => {
          if (!this.active) return;
          this.advance();
          this.prepareStep();
        }, wait);
        this.matcher.start([]);
        this.markStep();
        this.notify();
        return;
      }
      this.advance();
    }
    this.markStep();
    const wasFinished = this.finished;
    this.finished = this.notes.length === 0;
    if (this.finished && !wasFinished) this.finishedAt = performance.now();
    // Après une reprise de mesure : notes rejouées non comptées jusqu'au pas de la fausse note, compté « après erreur ».
    const time = this.view.playedTime;
    const replaying = this.replayUntil !== undefined && time < this.replayUntil - 1e-6;
    const errorStep = this.replayUntil !== undefined && Math.abs(time - this.replayUntil) < 1e-6;
    if (this.replayUntil !== undefined && !replaying) this.replayUntil = undefined;
    this.matcher.start(
      this.notes.map((note) => note.midi),
      { counting: !replaying, hadError: errorStep },
    );
    this.notify();
  }

  private markStep(): void {
    this.stepTime = this.view.playedTime;
    this.reached = Math.max(this.reached, this.stepTime);
  }

  /** Avance d'une position ; à la fin d'un passage de boucle, efface les couleurs pour repartir sur un passage propre. */
  private advance(): void {
    if (this.view.next()) {
      this.replayUntil = undefined;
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

  /**
   * Fausse note avec la reprise activée : la note reste rouge un instant, puis le curseur revient au début de la mesure
   * (dans l'ordre de jeu) ; les touches enfoncées entre-temps sont ignorées.
   */
  private scheduleReplay(): void {
    const time = this.view.playedTime;
    this.replayUntil = Math.max(this.replayUntil ?? time, time);
    clearTimeout(this.restartTimer);
    this.restartTimer = window.setTimeout(() => {
      this.restartTimer = undefined;
      if (!this.active) return;
      clearTimeout(this.appTimer);
      this.view.moveMeasure(0);
      this.prepareStep();
    }, 600);
  }

  private cancelReplay(): void {
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
    this.replayUntil = undefined;
  }

  /** Fait sonner l'accompagnement du pas en cours, maintenant. */
  private playApp(): void {
    this.appPlayed = true;
    const sound = this.sound?.();
    if (!sound || this.appNotes.length === 0) return;
    playNotes(sound, this.appNotes, performance.now(), wholeNoteMs(this.view.currentBpm * this.tempoFactor));
  }

  /** La boucle a changé : on repart de son début (ou du début de la partition si elle est retirée). */
  restartLoop(): void {
    if (this.active) this.start();
  }

  private notify(): void {
    this.onChange(this.state);
  }
}
