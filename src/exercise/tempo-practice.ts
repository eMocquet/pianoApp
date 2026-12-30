import type { Note } from 'opensheetmusicdisplay';
import type { MidiEvent, MidiInput } from '../midi/midi';
import { isMine, type MyHands, type Player } from '../score/player';
import { handOf, type Hand, type ScoreView, type StepNote } from '../score/score-view';
import type { Metronome, SoundOutput } from '../midi/sound';
import { PEDAL, TakeRecorder, factorAt, type Take } from './take';
import { DynamicsTally, type DynamicJudgement, type DynamicTarget, type DynamicsSummary } from '../score/dynamics';
import {
  TimingJudge,
  emptyTimingStats,
  timingSummary,
  timingWindows,
  type Judgement,
  type TimingStats,
  rollRoom,
  type RollRoom,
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
  /** Bilan d'une réécoute (prise rejouée), jamais enregistré. */
  replay?: boolean;
  /** Tempo du passage, en noires par minute : tempo écrit au départ, au réglage le plus lent du passage. */
  bpm: number;
  /** Mains jouées : une seule dès que l'autre a été laissée à l'app pendant le passage. */
  hands: MyHands;
  /** Nuances jouées contre nuances écrites, si la partition en porte (et le jugement est actif). */
  dynamics?: DynamicsSummary;
}

/** Avance avec laquelle les notes d'une prise réécoutée sont envoyées au son. */
const REPLAY_LOOKAHEAD_MS = 150;
/** Vélocité de la partition jouée en sourdine sous une réécoute. */
const GUIDE_VELOCITY = 40;

interface Replay {
  take: Take;
  /** Rang du prochain événement à programmer. */
  next: number;
  sound: SoundOutput;
  /** Touches enfoncées dans la prise à l'instant présent (pour le clavier). */
  pressed: Set<number>;
  timers: Set<number>;
}

export interface TempoState {
  active: boolean;
  /** Décompte en cours (avant la première note). */
  countingIn: boolean;
  finished: boolean;
  /** Réécoute d'une prise en cours (les notes viennent de la prise, pas du piano). */
  replaying: boolean;
  stats: TimingStats;
  /** Dernier jugement, pour la ligne d'état. */
  last?: { kind: Judgement<Note>['kind']; midi: number; offset?: number };
  /** Numéro du passage dans la boucle (1 au premier), si une boucle est active. */
  loopPass?: number;
  /** Notes juste de chaque passage de boucle terminé, en %. */
  lastPassAccuracy?: number;
  report?: TempoReport;
  /** Nuance de la dernière note juste jugée. */
  lastDynamic?: DynamicJudgement;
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
  /** Prévenu de chaque prise terminée (exercice allé au bout ou arrêté, assez de notes jouées). */
  onTake?: (take: Take) => void;
  private recorder?: TakeRecorder;
  private replaying?: Replay;
  /** Rang du prochain pas annoncé par le lecteur depuis le départ. */
  private stepIndex = 0;
  /** Tempo écrit au premier pas (noires par minute), réglage de tempo le plus lent et mains jouées depuis le départ. */
  private startBpm = 0;
  private slowestFactor = Infinity;
  private playedHands: MyHands = 'both';
  /** Nuance demandée pour une note (rien : pas de jugement des nuances). */
  dynamicsOf?: (note: Note) => DynamicTarget | undefined;
  private readonly dynamics = new DynamicsTally();
  /** Dernière vélocité de chaque touche enfoncée, pour juger la nuance quand la note est rattachée à la partition. */
  private readonly velocities = new Map<number, number>();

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
      replaying: !!this.replaying,
      stats: { ...this.judge.stats, offsets: [...this.judge.stats.offsets] },
      last: this.last,
      loopPass: this.view.loop ? this.loopPass : undefined,
      lastPassAccuracy: this.lastPassAccuracy,
      report: this.report,
      lastDynamic: this.dynamics.last,
    };
  }

  /** La touche enfoncée a-t-elle été jouée juste (il y a moins d'une seconde) ? */
  wasHit(midi: number): boolean {
    return performance.now() - (this.hits.get(midi) ?? -Infinity) < 1000;
  }

  /** Notes attendues en ce moment (dans leur fenêtre de jeu) et la main qui joue chacune, si connue, pour le clavier. */
  expectedNow(): { notes: number[]; hands: Map<number, Hand> } {
    const expected = this.judge.expectedAt(performance.now());
    const hands = new Map<number, Hand>();
    for (const [midi, note] of expected) {
      const hand = handOf(note);
      if (hand) hands.set(midi, hand);
    }
    return { notes: [...expected.keys()], hands };
  }

  /** Touches enfoncées en ce moment dans la prise réécoutée. */
  get replayPressed(): number[] {
    return [...(this.replaying?.pressed ?? [])].sort((a, b) => a - b);
  }

  /**
   * Démarre au début (de la boucle s'il y en a une), ou au curseur avec `fromCursor`, après une mesure de décompte.
   * Ce qui est joué est enregistré (prise, rendue par `onTake`).
   */
  start(sound: SoundOutput, metronome: Metronome, options: { fromCursor?: boolean } = {}): void {
    this.stop();
    const startTime = options.fromCursor ? this.view.sourceTime : undefined;
    const loop = this.view.loop ? { ...this.view.loop } : undefined;
    this.begin(sound, metronome, !!options.fromCursor, this.metronomeOn);
    this.recorder = new TakeRecorder(this.startedAt, { startTime, loop, myHands: this.myHands, metronome: this.metronomeOn, steadyTempo: this.view.steadyTempo || undefined });
  }

  /**
   * Réécoute une prise : même départ, mêmes mains, même tempo à chaque pas, mêmes notes aux mêmes instants (envoyées
   * au son et jugées comme en direct, d'où les mêmes couleurs). La boucle de la prise et son choix de tempo constant doivent déjà être en place.
   * Avec `guide`, les notes de la partition des mains de l'utilisateur sonnent doucement en dessous.
   */
  replay(take: Take, sound: SoundOutput, metronome: Metronome, guide: boolean): void {
    this.stop();
    if (take.startTime !== undefined) this.view.goToTime(take.startTime);
    this.myHands = take.myHands;
    this.player.tempoFactor = factorAt(take, 0);
    this.player.guideVelocity = guide ? GUIDE_VELOCITY : undefined;
    this.replaying = { take, next: 0, sound, pressed: new Set(), timers: new Set() };
    this.begin(sound, metronome, take.startTime !== undefined, take.metronome);
  }

  private begin(sound: SoundOutput, metronome: Metronome, fromCursor: boolean, beats: boolean): void {
    this.view.clearMarks();
    this.judge.reset();
    this.problems.clear();
    this.dynamics.reset();
    this.finished = false;
    this.report = undefined;
    this.last = undefined;
    this.loopPass = 1;
    this.passStart = emptyTimingStats();
    this.lastPassAccuracy = undefined;
    this.lastTime = -1;
    this.partial = fromCursor && !this.view.loop;
    if (!fromCursor) this.view.restart();
    this.stepIndex = 0;
    this.slowestFactor = Infinity;
    this.playedHands = this.myHands;
    this.active = true;
    this.player.accompanyOnly = true;
    this.player.myHands = this.myHands;
    this.player.onStep = (step, at, msPerWhole, measure) => this.addStep(step, at, msPerWhole, measure);
    this.player.start(sound, { metronome, countIn: true, beats });
    this.startedAt = this.player.startTime;
    this.timer = window.setInterval(() => this.tick(), 50);
    this.notify();
  }

  /** Arrête sans bilan (les compteurs restent affichés). */
  stop(): void {
    if (!this.active) return;
    const take = this.recorder?.finish(performance.now(), { finished: false });
    this.recorder = undefined;
    this.endReplay();
    this.active = false;
    clearInterval(this.timer);
    clearTimeout(this.finishTimer);
    this.player.onStep = undefined;
    this.player.pause();
    this.player.accompanyOnly = false;
    this.notify();
    if (take) this.onTake?.(take);
  }

  /** Fin d'une réécoute : plus rien de la prise ne sonne ni n'est programmé. */
  private endReplay(): void {
    const replay = this.replaying;
    if (!replay) return;
    for (const timer of replay.timers) clearTimeout(timer);
    replay.sound.allOff();
    this.replaying = undefined;
    this.player.guideVelocity = undefined;
  }

  /** Programme les événements de la prise qui tombent bientôt ; arrête la réécoute à la fin d'une prise interrompue. */
  private feedReplay(): void {
    const replay = this.replaying;
    if (!replay) return;
    const now = performance.now();
    const { events } = replay.take;
    while (replay.next < events.length) {
      const [t, note, velocity] = events[replay.next];
      const at = this.startedAt + t;
      if (at - now > REPLAY_LOOKAHEAD_MS) break;
      replay.next++;
      if (note === PEDAL) {
        replay.sound.sustain?.(velocity > 0, at);
        continue;
      }
      if (velocity > 0) replay.sound.noteOn(note, velocity, at);
      else replay.sound.noteOff(note, at);
      // Jugement et clavier à l'instant exact de la note, comme en direct.
      const timer = window.setTimeout(() => {
        replay.timers.delete(timer);
        if (this.replaying !== replay) return;
        if (velocity > 0) {
          replay.pressed.add(note);
          this.velocities.set(note, velocity);
          this.judge.press(note, at, this.window);
        } else {
          replay.pressed.delete(note);
        }
        this.notify();
      }, Math.max(0, at - performance.now()));
      replay.timers.add(timer);
    }
    if (replay.next >= events.length && !replay.take.finished && now > this.startedAt + replay.take.end + 300) this.stop();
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
      replay: !!this.replaying,
      bpm: Math.round(this.startBpm * this.slowestFactor),
      hands: this.playedHands,
      dynamics: this.dynamics.summary(),
    };
    const take = this.recorder?.finish(this.finishedAt, { finished: true, accuracy: summary.accuracy });
    this.recorder = undefined;
    this.endReplay();
    this.active = false;
    clearInterval(this.timer);
    this.player.onStep = undefined;
    this.player.accompanyOnly = false;
    this.notify();
    if (take) this.onTake?.(take);
  }

  private addStep(step: StepNote[], at: number, msPerWhole: number, measure: number): void {
    // Avant la réécoute, qui règle déjà le tempo du pas suivant.
    if (this.stepIndex === 0) this.startBpm = 240_000 / msPerWhole / this.player.tempoFactor;
    this.slowestFactor = Math.min(this.slowestFactor, this.player.tempoFactor);
    if (this.myHands !== 'both') this.playedHands = this.myHands;
    // Tempo de chaque pas : noté pendant une prise, remis à l'identique pendant sa réécoute.
    this.recorder?.step(this.stepIndex, this.player.tempoFactor);
    if (this.replaying) this.player.tempoFactor = factorAt(this.replaying.take, this.stepIndex + 1);
    this.stepIndex++;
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
    const rolls = new Map<number, RollRoom>();
    for (const note of step) {
      if (!isMine(note.hand, this.myHands)) continue;
      remaining.set(note.midi, note.note);
      if (note.roll) rolls.set(note.midi, rollRoom(note.roll, note.roll.shortestWhole * msPerWhole, windows.window));
    }
    this.judge.addStep({ time: at, remaining, ...windows, measure, rolls });
  }

  private handle(event: MidiEvent): void {
    if (!this.active || this.finished || this.replaying) return;
    if (event.kind === 'note-on') this.recorder?.event(event.time, event.note, event.velocity);
    else if (event.kind === 'note-off') this.recorder?.event(event.time, event.note, 0);
    else this.recorder?.event(event.time, PEDAL, event.down ? 127 : 0);
    if (event.kind !== 'note-on') return;
    this.velocities.set(event.note, event.velocity);
    this.judge.press(event.note, event.time, this.window);
    this.notify();
  }

  private judged(judgement: Judgement<Note>): void {
    this.last = { kind: judgement.kind, midi: judgement.midi, offset: 'offset' in judgement ? judgement.offset : undefined };
    if (judgement.kind !== 'wrong') this.view.mark(judgement.note, MARKS[judgement.kind]);
    if (judgement.kind === 'onTime' || judgement.kind === 'early' || judgement.kind === 'late') {
      this.hits.set(judgement.midi, performance.now());
      const dynamic = this.dynamicsOf?.(judgement.note);
      const velocity = this.velocities.get(judgement.midi);
      if (dynamic && velocity !== undefined) this.dynamics.add(dynamic, velocity);
    }
    if (judgement.kind !== 'onTime' && judgement.measure !== undefined) {
      this.problems.set(judgement.measure, (this.problems.get(judgement.measure) ?? 0) + 1);
    }
  }

  private tick(): void {
    this.feedReplay();
    if (!this.active) return; // réécoute arrêtée à la fin de la prise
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
