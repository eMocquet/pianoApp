/**
 * Rythme deviné d'un MIDI : chaque note est ramenée à la double croche, ou au triolet dans les temps qui en portent, ou
 * à une valeur plus rapide (triple et quadruple croches, triolets de triples, quintolets) là où des notes y tombent.
 * Le choix se fait temps par temps et main par main : un triolet à gauche peut accompagner des croches à droite.
 */
import type { Tuplet } from '../score/musicxml-writer';

/** Unités par noire : se divise en quadruples croches (15), triolets de triples (20) et quintolets de triples (24). */
export const FINE_UNITS = 240;
const SIXTEENTH = FINE_UNITS / 4;

/** Écart accepté (en noires) : rythme écrit par un logiciel, ou joué par quelqu'un. */
const EXACT = 0.02;
const PLAYED = 0.06;
/** Notes plus proches que cela (en noires) : un même accord, joué arpégé. */
const TOGETHER = 0.04;
/** Part des notes d'une main posées juste sur la grille ordinaire, pour croire à ses valeurs rapides. */
const WRITTEN_SHARE = 0.7;

/**
 * Valeurs cherchées : double croche seule (pour comparer les mesures), sans triolet d'un temps entier (mesures en
 * croches, où trois croches par temps sont le rythme normal), ou toutes.
 */
export type RhythmDetail = 'doubles' | 'sans-triolets' | 'complet';

/** Note du fichier, début et fin en noires. */
export interface TimedNote {
  midi: number;
  start: number;
  end: number;
  /** Note d'un accord arpégé, ramenée sur lui. */
  rolled?: boolean;
}

export interface QuantizedHand {
  notes: TimedNote[];
  /** Portions en triolet ou quintolet, en unités. */
  tuplets: Tuplet[];
  /** Temps écrits avec des notes plus rapides que la double croche (hors triolets de doubles croches). */
  fastBeats: number;
  /** Notes loin de la grille retenue (jeu enregistré librement). */
  offGrid: number;
}

/** Portion d'un temps (en unités depuis son début) et sa plus petite valeur. */
interface Zone {
  from: number;
  to: number;
  step: number;
}

interface BeatGrid {
  zones: Zone[];
  /** Place donnée à chaque note, quand la plus proche en ferait tomber deux au même endroit. */
  places?: Map<number, number>;
}

/** Distance (en noires) d'une position à la grille qui partage la noire en `parts`. */
const distance = (position: number, parts: number) => Math.abs(position * parts - Math.round(position * parts)) / parts;

/** Écart accepté sur une grille rapide : plus elle est serrée, plus il faut tomber juste pour y croire. */
const tolerance = (parts: number) => (parts === 8 ? 0.025 : Math.min(EXACT, 0.2 / parts));

const wholeBeat = (parts: number): Zone[] => [{ from: 0, to: FINE_UNITS, step: FINE_UNITS / parts }];

const isTuplet = ({ from, to, step }: Zone) => [3, 5, 6].includes((to - from) / step);

/** Triolet de croches ou de doubles croches écrit par un logiciel. */
function exactTriplet(onsets: number[]): number | undefined {
  if (onsets.every((onset) => distance(onset, 3) <= EXACT)) return 3;
  if (onsets.length >= 3 && onsets.every((onset) => distance(onset, 6) <= EXACT)) return 6;
  return undefined;
}

/** Triolet joué à la main : les deux notes intérieures doivent y être, et mieux tomber que sur des triples croches. */
function playedTriplet(onsets: number[]): boolean {
  const near = (place: number) => onsets.some((onset) => Math.abs(onset - place) <= PLAYED);
  const total = (parts: number) => onsets.reduce((sum, onset) => sum + distance(onset, parts), 0);
  return onsets.every((onset) => distance(onset, 3) <= PLAYED) && near(1 / 3) && near(2 / 3) && total(3) < total(8);
}

/** Valeurs rapides qui expliquent exactement les notes d'un temps, cherchées demi-temps par demi-temps. */
function fastZones(onsets: number[], wholeBeats: boolean): Zone[] | undefined {
  const fits = (places: number[], parts: number) => places.every((place) => distance(place, parts) <= tolerance(parts));
  if (wholeBeats && onsets.length >= 4 && fits(onsets, 5)) return wholeBeat(5);
  const inside = (from: number, length: number) => onsets.filter((onset) => onset >= from - EXACT && onset < from + length - EXACT);
  const zone = (from: number, length: number, parts: number): Zone => ({
    from: from * FINE_UNITS,
    to: (from + length) * FINE_UNITS,
    step: FINE_UNITS / parts,
  });
  const zones: Zone[] = [];
  for (const half of [0, 0.5]) {
    const places = inside(half, 0.5);
    // Triples croches seulement si une note tombe vraiment entre deux doubles.
    const between = places.some((place) => Math.round(place * 8) % 2 !== 0);
    const plain = places.every((place) => distance(place, 4) <= EXACT) ? 4 : fits(places, 8) ? (between ? 8 : 4) : undefined;
    if (plain) {
      zones.push(zone(half, 0.5, plain));
    } else if (places.length >= 3 && fits(places, 10)) {
      zones.push(zone(half, 0.5, 10));
    } else {
      for (const quarter of [half, half + 0.25]) {
        const few = inside(quarter, 0.25);
        const parts = [4, 8, 12, 16].find((count) => (count <= 8 || few.length >= 2) && fits(few, count));
        if (!parts) return undefined;
        zones.push(zone(quarter, 0.25, parts));
      }
    }
  }
  return zones;
}

/**
 * Notes rapides sans rythme reconnu (ornement joué librement) : quand la double croche en ferait tomber deux au même
 * endroit, chacune reçoit sa propre triple, sinon quadruple croche, dans l'ordre. `next` : la première note du temps
 * suivant, qui garde sa place.
 */
function separated(onsets: number[], next: number | undefined): BeatGrid | undefined {
  // Un accord arpégé ne compte que pour une note.
  const groups: number[][] = [];
  for (const onset of [...onsets].sort((a, b) => a - b)) {
    const group = groups[groups.length - 1];
    if (group && onset - group[0] <= TOGETHER) group.push(onset);
    else groups.push([onset]);
  }
  const sixteenths = groups.map(([first]) => Math.round(first * 4));
  const limit = next !== undefined && next < 1 + SIXTEENTH / FINE_UNITS / 2 ? 1 : Infinity;
  const crowded = sixteenths.some((place, index) => place === sixteenths[index + 1] || place / 4 >= limit);
  if (!crowded) return undefined;
  for (const parts of [8, 16]) {
    const places: number[] = [];
    let after = parts;
    for (let index = groups.length - 1; index >= 0; index--) {
      after = Math.min(Math.round(groups[index][0] * parts), after - 1);
      places.unshift(after);
    }
    if (places[0] < 0 || groups.some(([first], index) => Math.abs(places[index] / parts - first) > PLAYED)) continue;
    const step = FINE_UNITS / parts;
    return {
      zones: wholeBeat(parts),
      places: new Map(groups.flatMap((group, index) => group.map((onset) => [onset, places[index] * step] as const))),
    };
  }
  return undefined;
}

/** Grille d'un temps, d'après les positions (en noires, 0 = début du temps) où des notes commencent. */
function gridOf(onsets: number[], next: number | undefined, wholeBeats: boolean, fast: boolean): BeatGrid | undefined {
  // Rien qui sorte des doubles croches.
  if (onsets.every((onset) => distance(onset, 4) <= EXACT)) return undefined;
  const triplet = wholeBeats ? exactTriplet(onsets) : undefined;
  if (triplet) return { zones: wholeBeat(triplet) };
  const zones = fast ? fastZones(onsets, wholeBeats) : undefined;
  if (zones) return { zones };
  if (wholeBeats && playedTriplet(onsets)) return { zones: wholeBeat(3) };
  return fast ? separated(onsets, next) : undefined;
}

/**
 * Rythme écrit par un logiciel (notes posées sur la grille ordinaire) ? Un jeu enregistré librement tombe partout : y
 * chercher des triples croches ou des arpèges n'écrirait que du bruit.
 */
export function isWritten(notes: TimedNote[], offset: number): boolean {
  const onGrid = notes.filter(({ start }) => [4, 6].some((parts) => distance(start - offset, parts) <= EXACT)).length;
  return onGrid >= notes.length * WRITTEN_SHARE;
}

/**
 * Ramène les notes d'une main à la grille (résultat en unités, FINE_UNITS par noire). `origin` : position (en unités)
 * d'un début de temps, décalée par une levée.
 */
export function quantizeHand(notes: TimedNote[], origin: number, detail: RhythmDetail): QuantizedHand {
  const offset = (origin % FINE_UNITS) / FINE_UNITS;
  const fast = detail !== 'doubles' && isWritten(notes, offset);
  const early = fast ? EXACT : PLAYED;
  const beatOf = (time: number) => Math.floor(time - offset + early);
  const onsets = new Map<number, Set<number>>();
  for (const note of notes) {
    const beat = beatOf(note.start);
    const known = onsets.get(beat) ?? new Set();
    onsets.set(beat, known.add(note.start - offset - beat));
  }
  const grids = new Map<number, BeatGrid>();
  if (detail !== 'doubles') {
    for (const [beat, places] of onsets) {
      const following = onsets.get(beat + 1);
      const grid = gridOf([...places], following && 1 + Math.min(...following), detail === 'complet', fast);
      if (grid) grids.set(beat, grid);
    }
  }

  const snap = (time: number, onset: boolean) => {
    const beat = beatOf(time);
    const grid = grids.get(beat);
    const beatStart = Math.round((beat + offset) * FINE_UNITS);
    const inside = time - offset - beat;
    const zone = grid?.zones.find(({ to }) => inside * FINE_UNITS < to - EXACT * FINE_UNITS) ?? grid?.zones[grid.zones.length - 1];
    const step = zone?.step ?? SIXTEENTH;
    const from = zone?.from ?? 0;
    const units = (onset ? grid?.places?.get(inside) : undefined) ?? from + step * Math.round((inside * FINE_UNITS - from) / step);
    return { units: beatStart + units, step };
  };
  let offGrid = 0;
  const quantized = notes.map((note) => {
    const start = snap(note.start, true);
    if (Math.abs(note.start * FINE_UNITS - start.units) > SIXTEENTH / 4) offGrid++;
    return { ...note, start: start.units, end: Math.max(start.units + start.step, snap(note.end, false).units) };
  });

  const tuplets: Tuplet[] = [];
  let fastBeats = 0;
  for (const [beat, { zones }] of grids) {
    const beatStart = Math.round((beat + offset) * FINE_UNITS);
    for (const zone of zones.filter(isTuplet)) {
      tuplets.push({ from: beatStart + zone.from, to: beatStart + zone.to, step: zone.step });
    }
    if (zones.some(({ step }) => step < SIXTEENTH && step !== FINE_UNITS / 6)) fastBeats++;
  }
  if (fastBeats) closeGaps(quantized, grids, offset);
  return { notes: quantized, tuplets, fastBeats, offGrid };
}

/**
 * Dans les temps à notes rapides, une note relâchée juste avant la suivante (moins d'une double croche) est prolongée
 * jusqu'à elle : sinon l'écriture se remplirait de silences minuscules.
 */
function closeGaps(notes: TimedNote[], grids: Map<number, BeatGrid>, offset: number): void {
  const starts = [...new Set(notes.map((note) => note.start))].sort((a, b) => a - b);
  for (const note of notes) {
    const beat = Math.floor((note.end - 1) / FINE_UNITS - offset);
    if (!grids.get(beat)?.zones.some(({ step }) => step < SIXTEENTH)) continue;
    const next = starts.find((start) => start >= note.end);
    if (next !== undefined && next - note.end < SIXTEENTH) note.end = next;
  }
}
