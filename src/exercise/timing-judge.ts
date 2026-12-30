/**
 * Jugement du rythme en mode « en mesure » : chaque note jouée est rapprochée du pas de la partition le plus proche
 * dans le temps qui l'attend encore, puis jugée à temps, en avance ou en retard ; une note sans pas assez proche est
 * fausse ; une note attendue jamais jouée est manquée. Sans affichage ni MIDI : instants en millisecondes.
 */

export type Timing = 'onTime' | 'early' | 'late';

export interface JudgedStep<T> {
  /** Instant prévu du pas. */
  time: number;
  /** Notes attendues encore à jouer (MIDI) et ce que l'appelant veut y attacher (la note de la partition). */
  remaining: Map<number, T>;
  /** Écart toléré pour « à temps », et écart maximal pour rattacher une note au pas. */
  tolerance: number;
  window: number;
  /** Mesure du pas (pour les mesures à retravailler). */
  measure: number;
  /** Notes d'un accord arpégé : avance et retard (ms) qui font partie de l'arpège, sans être une erreur de rythme. */
  rolls?: Map<number, RollRoom>;
}

export interface RollRoom {
  early: number;
  late: number;
}

/** Écart accepté entre deux notes d'un arpège joué par le pianiste (l'app, elle, les espace de 50 ms). */
const ROLL_GAP_MS = 80;

/**
 * Place laissée à une note d'arpège (rang `rank` sur `count`). L'arpège peut partir du temps (les notes suivantes
 * arrivent après) ou y aboutir (les premières arrivent avant) : les deux se jouent. Il ne dépasse pas la moitié de la
 * durée de l'accord ; l'avance ne dépasse pas `window`, au-delà de laquelle une note en attente est déjà jugée fausse.
 */
export function rollRoom({ rank, count }: { rank: number; count: number }, chordMs: number, window: number): RollRoom {
  const gap = Math.min(ROLL_GAP_MS, chordMs / 2 / (count - 1));
  return { early: Math.min(window, (count - 1 - rank) * gap), late: rank * gap };
}

/** Écart d'une note au pas, arpège déduit : 0 si elle tombe dans la place laissée à l'arpège. */
function offsetFrom<T>(step: JudgedStep<T>, midi: number, time: number): number {
  const raw = time - step.time;
  const room = step.rolls?.get(midi);
  if (!room) return raw;
  return raw < -room.early ? raw + room.early : raw > room.late ? raw - room.late : 0;
}

/** Fin d'un pas : après elle, plus aucune de ses notes ne peut être jouée. */
const closingTime = <T>(step: JudgedStep<T>) =>
  step.time + step.window + Math.max(0, ...[...(step.rolls?.values() ?? [])].map((room) => room.late));

export type Judgement<T> =
  | { kind: Timing; midi: number; offset: number; note: T; measure: number }
  | { kind: 'wrong'; midi: number; measure?: number }
  | { kind: 'missed'; midi: number; note: T; measure: number };

export interface TimingStats {
  onTime: number;
  early: number;
  late: number;
  missed: number;
  wrongs: number;
  /** Écarts (ms, négatif = en avance) des notes justes, pour la tendance et la régularité ; sans les notes d'arpège. */
  offsets: number[];
}

export const emptyTimingStats = (): TimingStats => ({ onTime: 0, early: 0, late: 0, missed: 0, wrongs: 0, offsets: [] });

/** Fenêtres de jugement selon la durée d'une noire : « à temps » à ±12 %, rattachement jusqu'à ±35 %, bornés. */
export function timingWindows(quarterMs: number): { tolerance: number; window: number } {
  const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
  return { tolerance: clamp(quarterMs * 0.12, 50, 100), window: clamp(quarterMs * 0.35, 120, 300) };
}

export class TimingJudge<T> {
  private steps: JudgedStep<T>[] = [];
  /** Notes jouées sans pas assez proche pour l'instant : elles attendent un pas annoncé un peu plus tard. */
  private pending: { midi: number; time: number; window: number }[] = [];
  /** Derniers pas annoncés (même clos), pour situer une fausse note dans sa mesure. */
  private recent: { time: number; measure: number }[] = [];
  readonly stats = emptyTimingStats();

  constructor(private readonly onJudgement: (judgement: Judgement<T>) => void) {}

  reset(): void {
    this.steps = [];
    this.pending = [];
    this.recent = [];
    Object.assign(this.stats, emptyTimingStats());
  }

  /** Annonce un pas (un peu avant son instant) ; les notes jouées en avance qui l'attendaient y sont rattachées. */
  addStep(step: JudgedStep<T>): void {
    this.recent = [...this.recent.slice(-15), { time: step.time, measure: step.measure }];
    if (step.remaining.size === 0) return;
    this.steps.push(step);
    const waiting = this.pending;
    this.pending = [];
    for (const note of waiting) {
      if (!this.match(note.midi, note.time)) this.pending.push(note);
    }
  }

  /** Une note enfoncée à l'instant `time`. */
  press(midi: number, time: number, fallbackWindow: number): void {
    if (this.match(midi, time)) return;
    // Peut-être en avance sur un pas pas encore annoncé : jugée fausse seulement si aucun ne vient la réclamer.
    this.pending.push({ midi, time, window: fallbackWindow });
  }

  /** Clôt ce qui ne peut plus changer à l'instant `now` : notes attendues manquées, notes en attente fausses. */
  expire(now: number): void {
    // Notes en attente d'abord : leur mesure se lit sur les pas encore connus.
    const waiting: typeof this.pending = [];
    for (const note of this.pending) {
      if (now <= note.time + note.window) {
        waiting.push(note);
        continue;
      }
      this.stats.wrongs++;
      this.onJudgement({ kind: 'wrong', midi: note.midi, measure: this.measureNear(note.time) });
    }
    this.pending = waiting;
    const open: JudgedStep<T>[] = [];
    for (const step of this.steps) {
      if (now <= closingTime(step)) {
        open.push(step);
        continue;
      }
      for (const [midi, note] of step.remaining) {
        this.stats.missed++;
        this.onJudgement({ kind: 'missed', midi, note, measure: step.measure });
      }
    }
    this.steps = open;
  }

  /** Tout est fini (fin du morceau) : ce qui reste est manqué ou faux. */
  flush(): void {
    this.expire(Number.POSITIVE_INFINITY);
  }

  /**
   * Notes attendues en ce moment (pas dont la fenêtre contient `now`), avec ce que l'appelant y a attaché, pour le
   * clavier. Attendue par deux pas à la fois, une note est celle du plus proche, comme pour le jugement.
   */
  expectedAt(now: number): Map<number, T> {
    const notes = new Map<number, T>();
    const near = [...this.steps].sort((a, b) => Math.abs(now - a.time) - Math.abs(now - b.time));
    for (const step of near) {
      for (const [midi, note] of step.remaining) {
        if (!notes.has(midi) && Math.abs(offsetFrom(step, midi, now)) <= step.window) notes.set(midi, note);
      }
    }
    return notes;
  }

  private match(midi: number, time: number): boolean {
    let best: JudgedStep<T> | undefined;
    for (const step of this.steps) {
      if (!step.remaining.has(midi) || Math.abs(offsetFrom(step, midi, time)) > step.window) continue;
      if (!best || Math.abs(time - step.time) < Math.abs(time - best.time)) best = step;
    }
    if (!best) return false;
    const note = best.remaining.get(midi)!;
    best.remaining.delete(midi);
    const offset = Math.round(offsetFrom(best, midi, time));
    const kind: Timing = Math.abs(offset) <= best.tolerance ? 'onTime' : offset < 0 ? 'early' : 'late';
    this.stats[kind]++;
    // Une note d'arpège ne dit rien de la régularité : son écart est voulu.
    if (!best.rolls?.has(midi)) this.stats.offsets.push(offset);
    this.onJudgement({ kind, midi, offset, note, measure: best.measure });
    return true;
  }

  private measureNear(time: number): number | undefined {
    let best: { time: number; measure: number } | undefined;
    for (const step of [...this.steps, ...this.recent]) {
      if (!best || Math.abs(time - step.time) < Math.abs(time - best.time)) best = step;
    }
    return best?.measure;
  }
}

/**
 * Bilan rythmique : notes justes (quel que soit le moment) sur les notes attendues plus les fausses notes (taper au
 * hasard ne paie pas), puis précision du placement : part « à temps », tendance moyenne et dispersion des écarts.
 */
export function timingSummary(stats: TimingStats): {
  accuracy: number;
  onTimePercent: number;
  meanOffset: number;
  spread: number;
  expected: number;
} {
  const played = stats.onTime + stats.early + stats.late;
  const expected = played + stats.missed;
  const mean = stats.offsets.length ? stats.offsets.reduce((sum, offset) => sum + offset, 0) / stats.offsets.length : 0;
  const variance = stats.offsets.length
    ? stats.offsets.reduce((sum, offset) => sum + (offset - mean) ** 2, 0) / stats.offsets.length
    : 0;
  return {
    accuracy: expected + stats.wrongs ? Math.round((played / (expected + stats.wrongs)) * 100) : 100,
    onTimePercent: played ? Math.round((stats.onTime / played) * 100) : 100,
    meanOffset: Math.round(mean),
    spread: Math.round(Math.sqrt(variance)),
    expected,
  };
}
