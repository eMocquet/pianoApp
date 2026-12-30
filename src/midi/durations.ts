/**
 * Durées écrites d'un MIDI : les logiciels de notation prolongent ou écourtent les notes pour le son (legato, notes
 * répétées). Écrites telles quelles, ces durées donnent des liaisons, des silences et des voix que la partition
 * d'origine n'a pas.
 */
import type { TimedNote } from './rhythm';

/** Durées et écarts, en noires. */
const SAME_TIME = 0.03;
/** Chevauchement qui n'est jamais écrit : la note finit au départ de la suivante. */
const SLIGHT_OVERLAP = 0.15;
/** Chevauchement le plus long ajouté pour lier (une croche). */
const LEGATO_OVERLAP = 0.5;
/** Note si brève que ce ne peut pas être sa valeur. */
const TOO_SHORT = 0.06;
/** Une note trop brève est prolongée jusqu'à la suivante, dans cette limite. */
const FILL = 0.5;

export interface PlayedNote extends TimedNote {
  hand: 'right' | 'left';
  /** Touche refrappée avant la fin donnée, prolongée pour lier : cette fin n'est pas la valeur écrite. */
  restruck?: boolean;
}

/**
 * Une main ne refrappe pas une touche qu'elle tient : la note finit au plus tard à la frappe suivante. D'une main à
 * l'autre, en revanche, la partition peut l'écrire (une main tient la note, l'autre la rejoue).
 */
export function endAtRestrike<T extends PlayedNote>(notes: T[]): T[] {
  const keyOf = ({ hand, midi }: PlayedNote) => `${hand} ${midi}`;
  const byKey = new Map<string, number[]>();
  for (const note of notes) byKey.set(keyOf(note), [...(byKey.get(keyOf(note)) ?? []), note.start]);
  for (const starts of byKey.values()) starts.sort((a, b) => a - b);
  return notes.map((note) => {
    const again = byKey.get(keyOf(note))!.find((start) => start > note.start + SAME_TIME);
    if (again === undefined || again >= note.end) return note;
    const over = note.end - again;
    return { ...note, end: again, restruck: over > SLIGHT_OVERLAP && over <= LEGATO_OVERLAP + SAME_TIME };
  });
}

/** Rend à chaque note sa valeur écrite probable, d'après les départs suivants de la même main. */
export function writtenDurations<T extends PlayedNote>(notes: T[]): T[] {
  const result = [...notes];
  for (const hand of ['right', 'left'] as const) {
    const played = notes.map((note, index) => ({ note, index })).filter(({ note }) => note.hand === hand);
    played.sort((a, b) => a.note.start - b.note.start);
    const starts = [...new Set(played.map(({ note }) => note.start))];
    // Fin la plus tardive des notes de chaque départ.
    const lasting = new Map<number, number>();
    for (const { note } of played) lasting.set(note.start, Math.max(lasting.get(note.start) ?? 0, note.end));
    /** Tout l'accord semble prolongé (et non tenu sous d'autres notes) : aucune de ses notes ne dure vraiment. */
    const prolonged = (start: number, next: number) =>
      played.every(({ note }) => Math.abs(note.start - start) > SAME_TIME || note.restruck || note.end <= next + LEGATO_OVERLAP + SAME_TIME);
    let from = 0;
    for (const { note, index } of played) {
      while (starts[from] <= note.start + SAME_TIME) from++;
      const next = starts[from];
      if (next === undefined) break;
      const { start, end } = note;
      if (end - start < TOO_SHORT) {
        if (next - start <= FILL + SAME_TIME) result[index] = { ...note, end: next };
        continue;
      }
      if (end <= next + 1e-6) continue;
      // Dernier départ couvert par la note, et son prolongement au-delà.
      let last = from;
      while (starts[last + 1] !== undefined && starts[last + 1] < end - SAME_TIME) last++;
      const over = end - starts[last];
      const landsOnNote = starts[last + 1] !== undefined && Math.abs(starts[last + 1] - end) <= SAME_TIME;
      const offBeat = Math.abs(end - Math.round(end)) > SAME_TIME;
      const outlasted = lasting.get(starts[last])! > end + SAME_TIME;
      if (note.restruck && prolonged(start, next)) result[index] = { ...note, end: next };
      else if (over <= SLIGHT_OVERLAP && outlasted) result[index] = { ...note, end: starts[last] };
      else if (over <= LEGATO_OVERLAP + SAME_TIME && !landsOnNote && offBeat && outlasted) result[index] = { ...note, end: starts[last] };
    }
  }
  return result;
}
