/**
 * Mains devinées d'un MIDI qui ne les donne pas (une seule piste) : à chaque départ de notes, un point de séparation
 * (au-dessus à droite, en dessous à gauche) qui se déplace avec le jeu. Le trajet retenu est celui qui demande le
 * moins d'efforts aux deux mains sur tout le morceau (programmation dynamique, un état par point de séparation).
 */

export interface HandNote {
  midi: number;
  /** Début et fin, en noires. */
  start: number;
  end: number;
}

/** Points de séparation essayés : la note de ce numéro et celles au-dessus vont à droite. */
const LOWEST_SPLIT = 36;
const HIGHEST_SPLIT = 96;
const MIDDLE_C = 60;
/** Écart (en demi-tons) qu'une main couvre sans peine. */
const OCTAVE = 12;
/** Notes jouées « ensemble » : départs séparés de moins que cela (en noires). */
const TOGETHER = 1 / 16;

/** Poids des efforts, réglés sur 13 MIDI à deux pistes et sur la partition imprimée d'un quatorzième (2026-12-30). */
const HAND_COSTS = {
  /** Par demi-ton au-delà de l'octave entre des notes frappées ensemble. */
  stretch: 4,
  /** Le même écart avec une note tenue : moins grave, la pédale peut la garder. */
  heldStretch: 1,
  /** Par note au-delà de cinq dans une main. */
  crowd: 10,
  /** Par demi-ton de déplacement du point de séparation. */
  move: 0.4,
  /** Par demi-ton de saut d'une main au-delà de l'octave, pour des notes à une croche d'écart. */
  leap: 0.2,
  /** Main sans aucune note, à la frappe comme en tenue. */
  idle: 3,
  /** Par demi-ton de vide entre les deux mains (compté jusqu'à l'octave) : on sépare là où l'écart est grand. */
  gap: 0.1,
  /** Par demi-ton d'éloignement du do central. */
  center: 0.005,
  /** Notes voisines, frappées et relâchées ensemble, partagées entre les deux mains : c'est plutôt un seul accord. */
  sameEnd: 2.5,
  /** Par note jouée d'une main au milieu de celles que l'autre tient encore. */
  crossing: 1,
};

interface Held {
  midi: number;
  end: number;
}

interface HandState {
  held: Held[];
  /** Milieu et instant des dernières notes frappées. */
  place?: number;
  time: number;
}

interface Path {
  cost: number;
  right: HandState;
  left: HandState;
  previous?: Path;
  split: number;
}

/** Effort d'une main pour frapper `struck` (du grave à l'aigu), et son état ensuite. */
function strike(hand: HandState, struck: HandNote[], time: number): { cost: number; state: HandState } {
  const held = hand.held.filter((note) => note.end > time + TOGETHER);
  if (!struck.length) return { cost: held.length ? 0 : HAND_COSTS.idle, state: { ...hand, held } };
  const low = struck[0].midi;
  const high = struck[struck.length - 1].midi;
  const span = high - low;
  const fullSpan = Math.max(high, ...held.map((note) => note.midi)) - Math.min(low, ...held.map((note) => note.midi));
  const place = (low + high) / 2;
  const jump = hand.place === undefined ? 0 : Math.max(0, Math.abs(place - hand.place) - OCTAVE);
  const cost =
    Math.max(0, span - OCTAVE) * HAND_COSTS.stretch +
    (Math.max(0, fullSpan - OCTAVE) - Math.max(0, span - OCTAVE)) * HAND_COSTS.heldStretch +
    Math.max(0, struck.length - 5) * HAND_COSTS.crowd +
    (jump * HAND_COSTS.leap * 0.5) / Math.max(0.25, time - hand.time);
  return { cost, state: { held: [...held, ...struck.map(({ midi, end }) => ({ midi, end }))], place, time } };
}

/** Notes que la main tient encore quand d'autres commencent. */
const heldAt = (hand: HandState | undefined, time: number) => (hand?.held ?? []).filter((note) => note.end > time + TOGETHER);

/** Main de chaque note, dans l'ordre de `notes`. */
export function guessHands(notes: HandNote[]): ('right' | 'left')[] {
  const order = notes.map((_, index) => index).sort((a, b) => notes[a].start - notes[b].start || notes[a].midi - notes[b].midi);
  const groups: number[][] = [];
  for (const index of order) {
    const group = groups[groups.length - 1];
    if (group && notes[index].start - notes[group[0]].start < TOGETHER) group.push(index);
    else groups.push([index]);
  }

  let paths: Path[] = [];
  for (const group of groups) {
    const struck = group.map((index) => notes[index]).sort((a, b) => a.midi - b.midi);
    const time = notes[group[0]].start;
    const next: Path[] = [];
    for (let split = LOWEST_SPLIT; split <= HIGHEST_SPLIT; split++) {
      // Meilleur chemin qui mène à ce point de séparation.
      let previous: Path | undefined;
      let reached = 0;
      for (const path of paths) {
        const cost = path.cost + Math.abs(path.split - split) * HAND_COSTS.move;
        if (!previous || cost < reached) [previous, reached] = [path, cost];
      }
      const cut = struck.findIndex((note) => note.midi >= split);
      const lower = cut < 0 ? struck : struck.slice(0, cut);
      const upper = cut < 0 ? [] : struck.slice(cut);
      const empty: HandState = { held: [], time: 0 };
      const right = strike(previous?.right ?? empty, upper, time);
      const left = strike(previous?.left ?? empty, lower, time);
      const [above, below] = [upper[0], lower[lower.length - 1]];
      const gap = above && below ? above.midi - below.midi : 0;
      const splitsChord = above && below && Math.abs(above.end - below.end) < TOGETHER;
      const [heldRight, heldLeft] = [heldAt(previous?.right, time), heldAt(previous?.left, time)];
      const crossing =
        lower.filter((note) => heldRight.some((held) => held.midi <= note.midi)).length +
        upper.filter((note) => heldLeft.some((held) => held.midi >= note.midi)).length;
      next.push({
        cost:
          reached +
          right.cost +
          left.cost +
          (splitsChord ? HAND_COSTS.sameEnd : 0) +
          crossing * HAND_COSTS.crossing -
          Math.min(OCTAVE, gap) * HAND_COSTS.gap +
          Math.abs(split - MIDDLE_C) * HAND_COSTS.center,
        right: right.state,
        left: left.state,
        previous,
        split,
      });
    }
    paths = next;
  }

  const hands = notes.map((): 'right' | 'left' => 'right');
  let path: Path | undefined = paths.length ? paths.reduce((best, other) => (other.cost < best.cost ? other : best)) : undefined;
  for (let index = groups.length - 1; index >= 0 && path; index--, path = path.previous) {
    for (const note of groups[index]) hands[note] = notes[note].midi >= path.split ? 'right' : 'left';
  }
  return hands;
}
