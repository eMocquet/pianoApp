/**
 * Nuances : nuance écrite en vigueur à chaque note (marques p, mf, f… et soufflets de crescendo ou diminuendo) et
 * jugement de la force de frappe (vélocité MIDI, 1 à 127) contre elle. Sans affichage ni MIDI.
 */

export type Level = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff';
export const LEVELS: Level[] = ['pp', 'p', 'mp', 'mf', 'f', 'ff'];

/**
 * Vélocité visée pour chaque nuance, proche de ce qu'envoie un piano numérique en toucher moyen (et des valeurs
 * <sound dynamics> des éditeurs de partitions). À régler avec le vrai piano.
 */
export const TARGET: Record<Level, number> = { pp: 36, p: 50, mp: 62, mf: 74, f: 88, ff: 104 };
/** Écart toléré autour de la vélocité visée. */
export const TOLERANCE = 12;
/** Écart de vélocité moyen en dessous duquel deux nuances voisines ne s'entendent pas comme différentes. */
export const MIN_CONTRAST = 6;
/** Pente d'un soufflet sans nuance d'arrivée écrite : un cran de nuance. */
const HAIRPIN_STEP = 14;

/** Nuance d'après son nom MusicXML ; ppp et plus doux comptent pp, fff et plus fort ff ; sf, fp… n'en sont pas. */
export function levelFromName(name: string): Level | undefined {
  if (/^p{3,}$/.test(name)) return 'pp';
  if (/^f{3,}$/.test(name)) return 'ff';
  return (LEVELS as string[]).includes(name) ? (name as Level) : undefined;
}

export interface DynamicMark {
  /** Instant en rondes depuis le début (sans reprise). */
  time: number;
  staff: number;
  level: Level;
}

export interface Hairpin {
  start: number;
  end: number;
  staff: number;
  kind: 'cresc' | 'dim';
}

/** Ce qui est demandé pour une note : nuance (absente dans un soufflet), vélocité visée et nom affiché. */
export interface DynamicTarget {
  level?: Level;
  target: number;
  label: string;
}

const EPSILON = 1e-6;

/**
 * Nuances d'une partition. Une marque vaut pour toutes les portées de l'instrument (au piano, elle est souvent écrite
 * entre les portées), sauf si une portée a sa propre marque au même instant ou plus tard.
 */
export class DynamicsMap {
  constructor(
    private readonly marks: DynamicMark[],
    private readonly hairpins: Hairpin[],
    /** Portées de chaque instrument. */
    private readonly groups: number[][],
  ) {}

  get isEmpty(): boolean {
    return this.marks.length === 0;
  }

  private group(staff: number): Set<number> {
    return new Set(this.groups.find((staves) => staves.includes(staff)) ?? [staff]);
  }

  /** Dernière marque en vigueur à l'instant `time` (la portée elle-même l'emporte à égalité). */
  private markAt(time: number, staff: number, group: Set<number>): DynamicMark | undefined {
    let best: DynamicMark | undefined;
    for (const mark of this.marks) {
      if (!group.has(mark.staff) || mark.time > time + EPSILON) continue;
      if (!best || mark.time > best.time + EPSILON || (Math.abs(mark.time - best.time) < EPSILON && mark.staff === staff)) {
        best = mark;
      }
    }
    return best;
  }

  /** Nuance demandée pour une note de la portée `staff` à l'instant `time` ; rien avant la première marque. */
  at(time: number, staff: number): DynamicTarget | undefined {
    const group = this.group(staff);
    const base = this.markAt(time, staff, group);
    if (!base) return undefined;
    const hairpin = this.hairpins.find(
      (pin) => group.has(pin.staff) && pin.start <= time + EPSILON && time < pin.end - EPSILON && pin.start >= base.time - EPSILON,
    );
    if (!hairpin) return { level: base.level, target: TARGET[base.level], label: base.level };
    // Dans un soufflet : de la nuance de départ vers la marque qui le suit (ou un cran plus loin s'il n'y en a pas).
    const from = TARGET[base.level];
    const after = this.marks
      .filter((mark) => group.has(mark.staff) && mark.time >= hairpin.end - EPSILON && mark.time <= hairpin.end + 1)
      .sort((a, b) => a.time - b.time)[0];
    const to = after ? TARGET[after.level] : from + (hairpin.kind === 'cresc' ? HAIRPIN_STEP : -HAIRPIN_STEP);
    const progress = (time - hairpin.start) / (hairpin.end - hairpin.start);
    return { target: Math.round(from + (to - from) * progress), label: hairpin.kind === 'cresc' ? 'cresc.' : 'dim.' };
  }
}

export type Verdict = 'ok' | 'soft' | 'loud';

export function judgeVelocity(target: number, velocity: number): Verdict {
  const diff = velocity - target;
  return Math.abs(diff) <= TOLERANCE ? 'ok' : diff < 0 ? 'soft' : 'loud';
}

export interface DynamicsSummary {
  /** Notes jugées (justes, avec une nuance en vigueur). */
  judged: number;
  /** Part des notes jouées à la bonne force, en %. */
  okPercent: number;
  /** Par nuance, de la plus douce à la plus forte, soufflets à la fin : vélocité moyenne contre visée. */
  levels: { label: string; count: number; mean: number; target: number; verdict: Verdict }[];
  /** Nuances voisines jouées sans différence nette, de la plus douce à la plus forte. */
  flat: [Level, Level][];
}

/** Dernière note jugée, pour la ligne d'état. */
export interface DynamicJudgement {
  label: string;
  velocity: number;
  target: number;
  verdict: Verdict;
}

/** Cumul des notes jugées pendant un exercice. */
export class DynamicsTally {
  private readonly byLabel = new Map<string, { count: number; sum: number; targetSum: number }>();
  private ok = 0;
  private judged = 0;
  last?: DynamicJudgement;

  reset(): void {
    this.byLabel.clear();
    this.ok = 0;
    this.judged = 0;
    this.last = undefined;
  }

  add(dynamic: DynamicTarget, velocity: number): DynamicJudgement {
    const verdict = judgeVelocity(dynamic.target, velocity);
    const entry = this.byLabel.get(dynamic.label) ?? { count: 0, sum: 0, targetSum: 0 };
    entry.count++;
    entry.sum += velocity;
    entry.targetSum += dynamic.target;
    this.byLabel.set(dynamic.label, entry);
    this.judged++;
    if (verdict === 'ok') this.ok++;
    this.last = { label: dynamic.label, velocity, target: dynamic.target, verdict };
    return this.last;
  }

  summary(): DynamicsSummary | undefined {
    if (this.judged === 0) return undefined;
    const order = (label: string) => {
      const index = (LEVELS as string[]).indexOf(label);
      return index >= 0 ? index : LEVELS.length + (label === 'cresc.' ? 0 : 1);
    };
    const levels = [...this.byLabel]
      .map(([label, { count, sum, targetSum }]) => {
        const mean = Math.round(sum / count);
        const target = Math.round(targetSum / count);
        return { label, count, mean, target, verdict: judgeVelocity(target, mean) };
      })
      .sort((a, b) => order(a.label) - order(b.label));
    const fixed = levels.filter((level) => (LEVELS as string[]).includes(level.label));
    const flat: [Level, Level][] = [];
    for (let i = 1; i < fixed.length; i++) {
      if (fixed[i].mean - fixed[i - 1].mean < MIN_CONTRAST) flat.push([fixed[i - 1].label as Level, fixed[i].label as Level]);
    }
    return { judged: this.judged, okPercent: Math.round((this.ok / this.judged) * 100), levels, flat };
  }
}
