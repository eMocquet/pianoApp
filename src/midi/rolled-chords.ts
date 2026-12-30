/**
 * Accords arpégés d'un MIDI : des notes égrenées en un instant, du grave à l'aigu, puis tenues ensemble. Un logiciel de
 * notation joue ainsi le signe d'arpège ; les écrire en quadruples croches serait exact mais illisible.
 */
import type { TimedNote } from './rhythm';

/** Écart entre deux notes de l'arpège, en noires. */
const MIN_GAP = 0.008;
const MAX_GAP = 0.14;
/** Écart si court que ce ne peut être qu'un arpège, même si la mélodie, en haut, dure plus longtemps que l'accord. */
const TIGHT_GAP = 0.1;
/** Étalement en dessous duquel l'accord est simplement plaqué. */
const MIN_SPREAD = 0.06;
/** Durée tenue ensemble après la dernière note : un trait rapide, lui, relâche ses notes. */
const MIN_HOLD = 0.3;
const SAME_PLACE = 0.02;
/** Distance entre la dernière note et le temps (ou demi-temps) où l'arpège aboutit. */
const LANDING = 0.15;

/** Note encore tenue bien après la dernière de l'arpège. */
const holds = (note: TimedNote, last: TimedNote) => note.end - last.start >= MIN_HOLD;

/** Notes relâchées ensemble, ou l'une après l'autre au même rythme que leur attaque. */
function endTogether(notes: TimedNote[]): boolean {
  const ends = notes.map((note) => note.end);
  return Math.max(...ends) - Math.min(...ends) <= notes[notes.length - 1].start - notes[0].start + SAME_PLACE;
}

/**
 * Regroupe chaque arpège sur la croche où il commence, ou sur celle où il aboutit, et marque ses notes (`rolled`).
 * `offset` : début des temps, en noires (levée). Les deux mains se donnent ensemble : un arpège passe de l'une à l'autre.
 */
export function gatherRolledChords<T extends TimedNote>(notes: T[], offset: number): { notes: T[]; count: number } {
  const order = notes.map((_, index) => index).sort((a, b) => notes[a].start - notes[b].start || notes[a].midi - notes[b].midi);
  const result = [...notes];
  const used = new Set<number>();
  let count = 0;
  order.forEach((seed, rank) => {
    if (used.has(seed)) return;
    const group = [seed];
    for (let next = rank + 1; next < order.length; next++) {
      const last = notes[group[group.length - 1]];
      const note = notes[order[next]];
      const gap = note.start - last.start;
      if (gap > MAX_GAP) break;
      if (!used.has(order[next]) && gap >= MIN_GAP && note.midi > last.midi) group.push(order[next]);
    }
    const chord = group.map((index) => notes[index]);
    const first = chord[0];
    // Notes de la fin qui ne sont pas tenues avec les autres (une mélodie qui commence là) : hors de l'arpège.
    const heldWith = (count: number) => {
      const part = chord.slice(0, count);
      const tight = part.every((note, index) => index === 0 || note.start - part[index - 1].start <= TIGHT_GAP);
      const held = part.filter((note) => holds(note, part[count - 1]));
      if (held.length === count) return tight || endTogether(part);
      // Une note relâchée dès l'arrivée de la dernière : encore un arpège (un trait lié relâche chaque note à la suivante).
      return tight && count >= 3 && held.length >= 2 && part.every((note) => held.includes(note) || Math.abs(note.end - part[count - 1].start) <= TIGHT_GAP);
    };
    let size = chord.length;
    while (size >= 2 && !heldWith(size)) size--;
    if (size < 2) return;
    const last = chord[size - 1];
    if (last.start - first.start < MIN_SPREAD) return;
    const eighth = (time: number, round: (value: number) => number) => round((time - offset) * 2) / 2 + offset;
    const begins = eighth(first.start, Math.round);
    const lands = eighth(last.start - SAME_PLACE, Math.ceil);
    const place = Math.abs(first.start - begins) <= SAME_PLACE ? begins : lands - last.start <= LANDING ? lands : undefined;
    if (place === undefined) return;
    count++;
    const arpeggio = chord.slice(0, size);
    const together = endTogether(arpeggio);
    const shortestHeld = Math.min(...arpeggio.filter((note) => holds(note, last)).map((note) => note.end));
    for (const index of group.slice(0, size)) {
      used.add(index);
      result[index] = { ...notes[index], start: place, end: together ? last.end : holds(notes[index], last) ? notes[index].end : shortestHeld, rolled: true };
    }
  });
  return { notes: result, count };
}
