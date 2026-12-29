/**
 * Rythme deviné d'un MIDI : chaque note est ramenée à la double croche, ou au triolet dans les temps qui en portent.
 * Le choix se fait temps par temps et main par main : un triolet à gauche peut accompagner des croches à droite.
 */

/** Unités par noire : se divise en doubles croches (3), en triolets de croches (4) et de doubles croches (2). */
export const FINE_UNITS = 12;
const SIXTEENTH = 3;
const TRIPLET = 4;
const SEXTUPLET = 2;

/** Écart accepté (en noires) : rythme écrit par un logiciel, ou joué par quelqu'un. */
const EXACT = 0.02;
const PLAYED = 0.06;

/** Note du fichier, début et fin en noires. */
export interface TimedNote {
  midi: number;
  start: number;
  end: number;
}

/** Temps en triolet : son début (en unités) → plus petite valeur, triolet de croches (4) ou de doubles croches (2). */
export type TupletBeats = Map<number, number>;

export interface QuantizedHand {
  notes: TimedNote[];
  tuplets: TupletBeats;
  /** Notes loin de la grille retenue (jeu enregistré librement). */
  offGrid: number;
}

/** Distance (en noires) d'une position à la grille qui partage la noire en `parts`. */
const distance = (position: number, parts: number) => Math.abs(position * parts - Math.round(position * parts)) / parts;

/** Plus petite valeur du temps, d'après les positions (en noires, 0 = début du temps) où des notes commencent. */
function gridOf(onsets: number[]): number {
  const fits = (parts: number, tolerance: number) => onsets.every((onset) => distance(onset, parts) <= tolerance);
  const total = (parts: number) => onsets.reduce((sum, onset) => sum + distance(onset, parts), 0);
  // Rien qui sorte des doubles croches : pas de triolet.
  if (!onsets.some((onset) => distance(onset, 4) > EXACT)) return SIXTEENTH;
  if (fits(3, EXACT)) return TRIPLET;
  if (onsets.length >= 3 && fits(6, EXACT)) return SEXTUPLET;
  // Joué à la main : les deux notes intérieures du triolet doivent y être, et mieux tomber que sur des triples croches.
  const near = (place: number) => onsets.some((onset) => Math.abs(onset - place) <= PLAYED);
  if (fits(3, PLAYED) && near(1 / 3) && near(2 / 3) && total(3) < total(8)) return TRIPLET;
  return SIXTEENTH;
}

/**
 * Ramène les notes d'une main à la grille (résultat en unités, FINE_UNITS par noire). `origin` : position (en unités)
 * d'un début de temps, décalée par une levée ; `allowTuplets` : faux en mesure composée (6/8), où trois croches par
 * temps sont le rythme normal.
 */
export function quantizeHand(notes: TimedNote[], origin: number, allowTuplets: boolean): QuantizedHand {
  const offset = (origin % FINE_UNITS) / FINE_UNITS;
  const beatOf = (time: number) => Math.floor(time - offset + PLAYED);
  const onsets = new Map<number, Set<number>>();
  for (const note of notes) {
    const beat = beatOf(note.start);
    const known = onsets.get(beat) ?? new Set();
    onsets.set(beat, known.add(note.start - offset - beat));
  }
  const grids = new Map<number, number>();
  if (allowTuplets) for (const [beat, places] of onsets) grids.set(beat, gridOf([...places]));

  const snap = (time: number) => {
    const beat = beatOf(time);
    const step = grids.get(beat) ?? SIXTEENTH;
    const beatStart = Math.round((beat + offset) * FINE_UNITS);
    return { units: beatStart + step * Math.round(((time - offset - beat) * FINE_UNITS) / step), step };
  };
  let offGrid = 0;
  const quantized = notes.map((note) => {
    const start = snap(note.start);
    if (Math.abs(note.start * FINE_UNITS - start.units) > SIXTEENTH / 4) offGrid++;
    return { midi: note.midi, start: start.units, end: Math.max(start.units + start.step, snap(note.end).units) };
  });
  const tuplets: TupletBeats = new Map();
  for (const [beat, step] of grids) if (step !== SIXTEENTH) tuplets.set(Math.round((beat + offset) * FINE_UNITS), step);
  return { notes: quantized, tuplets, offGrid };
}
