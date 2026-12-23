/**
 * Accords du mode entraînement, sans rien afficher : types d'accords, orthographe des notes
 * (lettre + altération, pour écrire l'accord correctement), tirage aléatoire et vérification des touches enfoncées.
 */

export type ChordQuality = 'major' | 'minor' | 'diminished' | 'augmented' | 'dominant7' | 'major7' | 'minor7';

interface QualityDefinition {
  /** Nom français, après la fondamentale : « Ré mineur ». */
  label: string;
  /** Suffixe du symbole anglo-saxon : « Dm ». */
  symbol: string;
  /** Intervalles depuis la fondamentale, en demi-tons. */
  semitones: number[];
  /** Écart de lettre de chaque note (tierce = 2, quinte = 4, septième = 6), pour l'orthographe. */
  letterSteps: number[];
}

export const QUALITIES: Record<ChordQuality, QualityDefinition> = {
  major: { label: 'majeur', symbol: '', semitones: [0, 4, 7], letterSteps: [0, 2, 4] },
  minor: { label: 'mineur', symbol: 'm', semitones: [0, 3, 7], letterSteps: [0, 2, 4] },
  diminished: { label: 'diminué', symbol: 'dim', semitones: [0, 3, 6], letterSteps: [0, 2, 4] },
  augmented: { label: 'augmenté', symbol: 'aug', semitones: [0, 4, 8], letterSteps: [0, 2, 4] },
  dominant7: { label: '7', symbol: '7', semitones: [0, 4, 7, 10], letterSteps: [0, 2, 4, 6] },
  major7: { label: 'majeur 7', symbol: 'maj7', semitones: [0, 4, 7, 11], letterSteps: [0, 2, 4, 6] },
  minor7: { label: 'mineur 7', symbol: 'm7', semitones: [0, 3, 7, 10], letterSteps: [0, 2, 4, 6] },
};

/** Une note écrite : lettre (0 = do … 6 = si), altération (-1 bémol, 1 dièse…) et octave (do central = 4). */
export interface SpelledNote {
  letter: number;
  alter: number;
  octave: number;
}

export interface Chord {
  quality: ChordQuality;
  root: SpelledNote;
  /** Notes en position fondamentale, de la plus grave à la plus aiguë. */
  notes: SpelledNote[];
  /** Classes de hauteur (0 = do … 11 = si) de l'accord. */
  pitchClasses: Set<number>;
}

const LETTER_PITCH = [0, 2, 4, 5, 7, 9, 11];
const LETTERS_FR = ['Do', 'Ré', 'Mi', 'Fa', 'Sol', 'La', 'Si'];
const LETTERS_EN = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ALTER_SIGNS: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
const ROOT_OCTAVE = 4;

/** Orthographes possibles de chaque fondamentale (classe de hauteur 0 à 11). */
const ROOT_SPELLINGS: { letter: number; alter: number }[][] = [
  [{ letter: 0, alter: 0 }],
  [{ letter: 0, alter: 1 }, { letter: 1, alter: -1 }],
  [{ letter: 1, alter: 0 }],
  [{ letter: 1, alter: 1 }, { letter: 2, alter: -1 }],
  [{ letter: 2, alter: 0 }],
  [{ letter: 3, alter: 0 }],
  [{ letter: 3, alter: 1 }, { letter: 4, alter: -1 }],
  [{ letter: 4, alter: 0 }],
  [{ letter: 4, alter: 1 }, { letter: 5, alter: -1 }],
  [{ letter: 5, alter: 0 }],
  [{ letter: 5, alter: 1 }, { letter: 6, alter: -1 }],
  [{ letter: 6, alter: 0 }],
];

export function midiOf(note: SpelledNote): number {
  return (note.octave + 1) * 12 + LETTER_PITCH[note.letter] + note.alter;
}

export function noteNameFr(note: SpelledNote): string {
  return `${LETTERS_FR[note.letter].toLowerCase()}${ALTER_SIGNS[note.alter]}`;
}

/** Notes de l'accord pour une orthographe de fondamentale donnée. */
function spell(rootLetter: number, rootAlter: number, quality: ChordQuality): SpelledNote[] {
  const { semitones, letterSteps } = QUALITIES[quality];
  const rootMidi = (ROOT_OCTAVE + 1) * 12 + LETTER_PITCH[rootLetter] + rootAlter;
  return semitones.map((interval, i) => {
    const letterIndex = rootLetter + letterSteps[i];
    const letter = letterIndex % 7;
    const octave = ROOT_OCTAVE + Math.floor(letterIndex / 7);
    const alter = rootMidi + interval - ((octave + 1) * 12 + LETTER_PITCH[letter]);
    return { letter, alter, octave };
  });
}

/** Coût d'une orthographe : altérations doubles très pénalisées, puis nombre d'altérations, puis do♭/fa♭/mi♯/si♯. */
function spellingCost(notes: SpelledNote[]): number {
  return notes.reduce((cost, { letter, alter }) => {
    if (Math.abs(alter) > 1) return cost + 100;
    const odd = (alter === -1 && (letter === 0 || letter === 3)) || (alter === 1 && (letter === 2 || letter === 6));
    return cost + Math.abs(alter) + (odd ? 10 : 0);
  }, 0);
}

/** Construit l'accord, avec l'orthographe la plus lisible pour sa fondamentale (do♯ mineur plutôt que ré♭ mineur). */
export function buildChord(rootPitchClass: number, quality: ChordQuality): Chord {
  const candidates = ROOT_SPELLINGS[rootPitchClass].map(({ letter, alter }) => spell(letter, alter, quality));
  const notes = candidates.reduce((best, current) => (spellingCost(current) < spellingCost(best) ? current : best));
  return {
    quality,
    root: notes[0],
    notes,
    pitchClasses: new Set(notes.map((note) => midiOf(note) % 12)),
  };
}

export function chordNameFr(chord: Chord): string {
  return `${LETTERS_FR[chord.root.letter]}${ALTER_SIGNS[chord.root.alter]} ${QUALITIES[chord.quality].label}`;
}

export function chordSymbol(chord: Chord): string {
  return `${LETTERS_EN[chord.root.letter]}${ALTER_SIGNS[chord.root.alter]}${QUALITIES[chord.quality].symbol}`;
}

const sameChord = (a: Chord, b: Chord) =>
  a.quality === b.quality && midiOf(a.root) % 12 === midiOf(b.root) % 12;

/** Tire un accord au hasard parmi les types choisis, jamais identique au précédent quand c'est possible. */
export function randomChord(qualities: ChordQuality[], previous?: Chord, random: () => number = Math.random): Chord {
  if (qualities.length === 0) throw new Error('Aucun type d’accord choisi');
  for (let attempt = 0; attempt < 20; attempt++) {
    const quality = qualities[Math.floor(random() * qualities.length)];
    const chord = buildChord(Math.floor(random() * 12), quality);
    if (!previous || !sameChord(chord, previous)) return chord;
  }
  return buildChord((midiOf(previous!.root) + 1) % 12, previous!.quality);
}

export type ChordCheck = 'empty' | 'incomplete' | 'correct' | 'wrong';

/**
 * Compare les touches enfoncées ensemble à l'accord, à n'importe quelle octave (renversements et doublures acceptés) :
 * « wrong » dès qu'une touche n'appartient pas à l'accord, « correct » quand toutes ses notes sont là.
 */
export function checkChord(pressed: number[], chord: Chord): ChordCheck {
  if (pressed.length === 0) return 'empty';
  const classes = new Set(pressed.map((midi) => midi % 12));
  for (const pitchClass of classes) if (!chord.pitchClasses.has(pitchClass)) return 'wrong';
  return classes.size === chord.pitchClasses.size ? 'correct' : 'incomplete';
}
