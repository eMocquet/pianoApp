import type { Note } from 'opensheetmusicdisplay';
import type { MidiEvent, MidiInput } from './midi';
import { isMine, type MyHands, type Player } from './player';
import type { ScoreView, StepNote } from './score-view';
import type { Metronome, SoundOutput } from './sound';
import {
  TimingJudge,
  emptyTimingStats,
  timingSummary,
  timingWindows,
  type Judgement,
  type TimingStats,
} from './timing-judge';

/** Bilan d'un morceau joué en mesure. */
export interface TempoReport {
  /** Notes justes (à n'importe quel moment de leur fenêtre) sur notes attendues + fausses notes, en %. */
  accuracy: number;
  /** Part des notes justes jouées « à temps », en %. */
  onTimePercent: number;
  /** Tendance : écart moyen en ms (négatif = en avance). */
  meanOffset: number;
  /** Régularité : dispersion des écarts en ms (plus c'est petit, plus c'est régulier). */
  spread: number;
  stats: TimingStats;
  durationMs: number;
  /** Mesures avec des notes manquées, fausses ou mal placées, de la plus touchée à la moins touchée. */
  measuresToRework: { measure: number; problems: number }[];
  /** Commencé en cours de partition (depuis le curseur) : bilan affiché mais pas enregistré. */
  partial: boolean;
}

export interface TempoState {
  active: boolean;
  /** Décompte en cours (avant la première note). */
  countingIn: boolean;
  finished: boolean;
  stats: TimingStats;
  /** Dernier jugement, pour la ligne d'état. */
  last?: { kind: Judgement<Note>['kind']; midi: number; offset?: number };
  /** Numéro du passage dans la boucle (1 au premier), si une boucle est active. */
  loopPass?: number;
  /** Notes juste de chaque passage de boucle terminé, en %. */
  lastPassAccuracy?: number;
  report?: TempoReport;
}

/** Couleur posée sur la note : vert à temps, orange en avance ou en retard, rouge manquée. */
const MARKS = { onTime: 'ok', early: 'late', late: 'late', missed: 'wrong' } as const;

/**
 * Mode « en mesure » : la partition défile au tempo (lecteur, avec accompagnement de l'autre main s'il y a lieu) après
 * une mesure de décompte, et chaque note jouée est jugée sur sa justesse et son placement (TimingJudge).
 */
export class TempoPractice {
  private readonly judge = new TimingJudge<Note>((judgement) => this.judged(judgement));
  private active = false;
  private finished = false;
  private startedAt = 0;
  private finishedAt = 0;
  private timer?: number;
  private finishTimer?: number;
  private window = 250;
  private last?: TempoState['last'];
  private readonly problems = new Map<number, number>();
  /** Notes jouées justes récemment (MIDI → instant), pour afficher la touche enfoncée en vert. */
  private readonly hits = new Map<number, number>();
  private lastTime = -1;
  private loopPass = 1;
  private passStart: TimingStats = emptyTimingStats();
  private lastPassAccuracy?: number;
  private report?: TempoReport;
  private partial = false;
  /** Mains jouées par l'utilisateur ; l'app joue les autres. */
  myHands: MyHands = 'both';
  /** Tic du métronome sur chaque temps pendant le morceau (le décompte a toujours lieu). */
  metronomeOn = true;

  constructor(
    private readonly view: ScoreView,
    midi: MidiInput,
    private readonly player: Player,
    private readonly onChange: (state: TempoState) => void,
  ) {
    midi.onEvent((event) => this.handle(event));
  }

  get state(): TempoState {
    return {
      active: this.active,
      countingIn: this.active && performance.now() < this.startedAt,
      finished: this.finished,
      stats: { ...this.judge.stats, offsets: [...this.judge.stats.offsets] },
      last: this.last,
      loopPass: this.view.loop ? this.loopPass : undefined,
      lastPassAccuracy: this.lastPassAccuracy,
      report: this.report,
    };
  }

  /** La touche enfoncée a-t-elle été jouée juste (il y a moins d'une seconde) ? */
  wasHit(midi: number): boolean {
    return performance.now() - (this.hits.get(midi) ?? -Infinity) < 1000;
  }

  /** Notes attendues en ce moment (dans leur fenêtre de jeu), pour le clavier. */
  expectedNow(): number[] {
    return [...this.judge.expectedAt(performance.now())];
  }

  /**
   * Démarre au début (de la boucle s'il y en a une), ou au curseur avec `fromCursor`, après une mesure de décompte.
   */
  start(sound: SoundOutput, metronome: Metronome, options: { fromCursor?: boolean } = {}): void {
    this.stop();
    this.view.clearMarks();
    this.judge.reset();
    this.problems.clear();
    this.finished = false;
    this.report = undefined;
    this.last = undefined;
    this.loopPass = 1;
    this.passStart = emptyTimingStats();
    this.lastPassAccuracy = undefined;
    this.lastTime = -1;
    this.partial = !!options.fromCursor && !this.view.loop;
    if (!options.fromCursor) this.view.restart();
    this.active = true;
    this.player.accompanyOnly = true;
    this.player.myHands = this.myHands;
    this.player.onStep = (step, at, msPerWhole, measure) => this.addStep(step, at, msPerWhole, measure);
    this.player.start(sound, { metronome, countIn: true, beats: this.metronomeOn });
    this.startedAt = this.player.startTime;
    this.timer = window.setInterval(() => this.tick(), 50);
    this.notify();
  }

  /** Arrête sans bilan (les compteurs restent affichés). */
  stop(): void {
    if (!this.active) return;
    this.active = false;
    clearInterval(this.timer);
    clearTimeout(this.finishTimer);
    this.player.onStep = undefined;
    this.player.pause();
    this.player.accompanyOnly = false;
    this.notify();
  }

  /** Le lecteur s'est arrêté : à la fin de la partition, le bilan suit (après la fenêtre des dernières notes). */
  playerStopped(): void {
    if (!this.active || this.finished || !this.view.atEnd) return;
    clearTimeout(this.finishTimer);
    this.finishTimer = window.setTimeout(() => this.finish(), this.window + 50);
  }

  private finish(): void {
    this.judge.flush();
    this.finished = true;
    this.finishedAt = performance.now();
    const summary = timingSummary(this.judge.stats);
    this.report = {
      accuracy: summary.accuracy,
      onTimePercent: summary.onTimePercent,
      meanOffset: summary.meanOffset,
      spread: summary.spread,
      stats: { ...this.judge.stats },
      durationMs: Math.max(0, this.finishedAt - this.startedAt),
      measuresToRework: [...this.problems]
        .map(([measure, problems]) => ({ measure, problems }))
        .sort((a, b) => b.problems - a.problems || a.measure - b.measure),
      partial: this.partial,
    };
    this.active = false;
    clearInterval(this.timer);
    this.player.onStep = undefined;
    this.player.accompanyOnly = false;
    this.notify();
  }

  private addStep(step: StepNote[], at: number, msPerWhole: number, measure: number): void {
    // Retour au début de la boucle : nouveau passage, couleurs effacées.
    const time = this.view.playedTime;
    if (this.view.loop && time < this.lastTime) {
      this.judge.expire(at); // ce qui reste du passage précédent est clos maintenant
      const pass = timingSummary(this.diff(this.judge.stats, this.passStart));
      this.lastPassAccuracy = pass.accuracy;
      this.passStart = { ...this.judge.stats, offsets: [...this.judge.stats.offsets] };
      this.loopPass++;
      this.view.clearMarks();
    }
    this.lastTime = time;
    const windows = timingWindows(msPerWhole / 4);
    this.window = windows.window;
    const remaining = new Map<number, Note>();
    for (const note of step) if (isMine(note.hand, this.myHands)) remaining.set(note.midi, note.note);
    this.judge.addStep({ time: at, remaining, ...windows, measure });
  }

  private handle(event: MidiEvent): void {
    if (!this.active || this.finished || event.kind !== 'note-on') return;
    this.judge.press(event.note, event.time, this.window);
    this.notify();
  }

  private judged(judgement: Judgement<Note>): void {
    this.last = { kind: judgement.kind, midi: judgement.midi, offset: 'offset' in judgement ? judgement.offset : undefined };
    if (judgement.kind !== 'wrong') this.view.mark(judgement.note, MARKS[judgement.kind]);
    if (judgement.kind === 'onTime' || judgement.kind === 'early' || judgement.kind === 'late') {
      this.hits.set(judgement.midi, performance.now());
    }
    if (judgement.kind !== 'onTime' && judgement.measure !== undefined) {
      this.problems.set(judgement.measure, (this.problems.get(judgement.measure) ?? 0) + 1);
    }
  }

  private tick(): void {
    this.judge.expire(performance.now());
    this.notify();
  }

  private diff(now: TimingStats, before: TimingStats): TimingStats {
    return {
      onTime: now.onTime - before.onTime,
      early: now.early - before.early,
      late: now.late - before.late,
      missed: now.missed - before.missed,
      wrongs: now.wrongs - before.wrongs,
      offsets: now.offsets.slice(before.offsets.length),
    };
  }

  private notify(): void {
    this.onChange(this.state);
  }
}
