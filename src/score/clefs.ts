/**
 * Clés d'une portée de piano choisies d'après les notes : la clé change quand un passage demanderait trop de lignes
 * supplémentaires (main droite très grave, main gauche très aiguë), sans aller-retour pour une note isolée.
 */

export type Clef = 'G' | 'F';

export interface ClefChange {
  /** Instant du changement, sur un départ de note. */
  at: number;
  clef: Clef;
}

interface ClefNote {
  start: number;
  end: number;
  pitches: number[];
}

/** Lignes supplémentaires qui se lisent sans gêne. */
const EASY_LEDGERS = 2;
/** Coût d'un changement de clé, à comparer aux lignes de trop (au carré) : à la barre de mesure, ou ailleurs. */
const CHANGE_AT_BARLINE = 9;
const CHANGE_INSIDE = 11;

/** Rang d'une note sur les touches blanches (do0 = 0 ; une touche noire compte comme sa voisine du dessous). */
const WHITE_RANKS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const rankOf = (midi: number) => (Math.floor(midi / 12) - 1) * 7 + WHITE_RANKS[midi % 12];
/** Lignes du bas et du haut de la portée : mi4 à fa5 en clé de sol, sol2 à la3 en clé de fa. */
const LINES: Record<Clef, [number, number]> = { G: [rankOf(64), rankOf(77)], F: [rankOf(43), rankOf(57)] };

/** Lignes supplémentaires d'une note dans une clé. */
export function ledgerLines(midi: number, clef: Clef): number {
  const [bottom, top] = LINES[clef];
  const rank = rankOf(midi);
  return Math.max(0, Math.floor((bottom - rank) / 2), Math.floor((rank - top) / 2));
}

/**
 * Changements de clé d'une main, dans l'ordre (à l'instant 0 : clé du début). `first` : sa première voix, silences
 * compris ; un changement se place au départ d'un de ses événements ou à une barre, jamais pendant une note tenue.
 */
export function clefChanges(first: ClefNote[], second: ClefNote[], home: Clef, isBarline: (time: number) => boolean): ClefChange[] {
  const notes = [...first, ...second].filter((event) => event.pitches.length > 0).sort((a, b) => a.start - b.start);
  const places = new Set(first.map((event) => event.start));
  const other: Record<Clef, Clef> = { G: 'F', F: 'G' };
  // Au carré : une note à six lignes gêne bien plus que deux notes à quatre lignes.
  const effort = (event: ClefNote, clef: Clef) =>
    Math.max(...event.pitches.map((midi) => Math.max(0, ledgerLines(midi, clef) - EASY_LEDGERS))) ** 2;

  /** Meilleur trajet qui finit dans chaque clé : son coût et ses changements (liste chaînée). */
  interface Path {
    cost: number;
    last?: { change: ClefChange; before: Path['last'] };
  }
  let paths: Record<Clef, Path> = { G: { cost: home === 'G' ? 0 : Infinity }, F: { cost: home === 'F' ? 0 : Infinity } };
  let heldUntil = 0;
  for (let index = 0; index < notes.length; ) {
    const at = notes[index].start;
    const group: ClefNote[] = [];
    while (index < notes.length && notes[index].start === at) group.push(notes[index++]);
    const barline = isBarline(at);
    const allowed = heldUntil <= at && (barline || places.has(at));
    const price = barline ? CHANGE_AT_BARLINE : CHANGE_INSIDE;
    const step = (clef: Clef): Path => {
      const stay = paths[clef];
      const from = paths[other[clef]];
      // À coût égal, le changement le plus tardif : juste avant les notes qui le demandent.
      const best = allowed && from.cost + price <= stay.cost ? { cost: from.cost + price, last: { change: { at, clef }, before: from.last } } : stay;
      return { ...best, cost: best.cost + group.reduce((sum, event) => sum + effort(event, clef), 0) };
    };
    paths = { G: step('G'), F: step('F') };
    heldUntil = Math.max(heldUntil, ...group.map((event) => event.end));
  }
  const changes: ClefChange[] = [];
  for (let last = (paths[home].cost <= paths[other[home]].cost ? paths[home] : paths[other[home]]).last; last; last = last.before) {
    changes.unshift(last.change);
  }
  return changes;
}
