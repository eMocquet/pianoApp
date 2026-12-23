import { midiOf, noteNameFr, type SpelledNote } from './chords';

/**
 * Lecture de notes : une note sur la portée, à trouver au piano. Les notes ratées ou lentes reviennent plus souvent
 * (statistiques gardées d'une séance à l'autre) et l'étendue s'élargit par niveaux.
 */

export type Clef = 'G' | 'F';
export type ClefChoice = Clef | 'both';

export interface ReadingNote extends SpelledNote {
  clef: Clef;
}

/** Niveaux : 1 = notes de la portée, 2 = jusqu'à deux lignes supplémentaires, 3 = avec dièses et bémols. */
export const LEVELS = [
  { level: 1, label: 'notes de la portée' },
  { level: 2, label: '+ 2 lignes supplémentaires' },
  { level: 3, label: '+ dièses et bémols' },
] as const;
export const MAX_LEVEL = LEVELS.length;

/** Rang diatonique (octave × 7 + lettre) des notes de la portée : mi4 à fa5 en clé de sol, sol2 à la3 en clé de fa. */
const STAFF: Record<Clef, [number, number]> = { G: [30, 38], F: [18, 26] };
/** Deux lignes supplémentaires = 4 degrés de plus de chaque côté (la3 à do6 en sol, do2 à mi4 en fa). */
const LEDGER_STEPS = 4;

/** Notes possibles pour une clé et un niveau. */
export function notePool(clef: Clef, level: number): ReadingNote[] {
  const [low, high] = STAFF[clef];
  const extra = level >= 2 ? LEDGER_STEPS : 0;
  const notes: ReadingNote[] = [];
  for (let rank = low - extra; rank <= high + extra; rank++) {
    const letter = rank % 7;
    const octave = Math.floor(rank / 7);
    notes.push({ letter, octave, alter: 0, clef });
    if (level >= 3) {
      // Ni mi♯, si♯, do♭, fa♭ : orthographes rares pour débuter.
      if (letter !== 2 && letter !== 6) notes.push({ letter, octave, alter: 1, clef });
      if (letter !== 0 && letter !== 3) notes.push({ letter, octave, alter: -1, clef });
    }
  }
  return notes;
}

export const noteKey = (note: ReadingNote) => `${note.clef}:${note.letter}${note.octave}${note.alter}`;
export const readingName = (note: SpelledNote) => `${noteNameFr(note)}${note.octave}`;

export interface NoteStats {
  /** Fois où la note a été montrée et trouvée. */
  seen: number;
  /** Fois où une mauvaise touche a été jouée pour elle. */
  misses: number;
  /** Temps moyen pour la trouver (ms), moyenne glissante. */
  averageMs?: number;
}

/**
 * Poids d'une note au tirage : une note jamais vue, souvent ratée ou lente pèse plus ; une note bien connue garde un
 * poids de 1 pour revenir de temps en temps.
 */
export function noteWeight(stats: NoteStats | undefined): number {
  if (!stats || stats.seen === 0) return 3;
  const errorRate = stats.misses / (stats.seen + stats.misses);
  const slowness = Math.min(2, Math.max(0, ((stats.averageMs ?? 0) - 1500) / 1500));
  return 1 + 6 * errorRate + slowness;
}

/** Tire une note du lot, pondérée par ses statistiques, jamais la même que la précédente (si le lot le permet). */
export function pickNote(
  pool: ReadingNote[],
  stats: Record<string, NoteStats>,
  previous?: ReadingNote,
  random = Math.random,
): ReadingNote {
  const candidates = pool.length > 1 && previous ? pool.filter((note) => noteKey(note) !== noteKey(previous)) : pool;
  const weights = candidates.map((note) => noteWeight(stats[noteKey(note)]));
  let draw = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < candidates.length; i++) {
    draw -= weights[i];
    if (draw < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}

/** Une réponse : trouvée du premier coup ou non, et en combien de temps. */
export interface Answer {
  firstTry: boolean;
  ms: number;
}

/** Passage au niveau suivant : sur les 20 dernières notes, 90 % du premier coup et 3 s en moyenne au plus. */
export function readyForNextLevel(answers: Answer[]): boolean {
  const recent = answers.slice(-20);
  if (recent.length < 20) return false;
  const firstTry = recent.filter((answer) => answer.firstTry).length / recent.length;
  const average = recent.reduce((sum, answer) => sum + answer.ms, 0) / recent.length;
  return firstTry >= 0.9 && average <= 3000;
}

/** La touche jouée est-elle la note demandée ? `anyOctave` : seul le nom compte (pour débuter). */
export function isRightKey(note: ReadingNote, midi: number, anyOctave: boolean): boolean {
  const target = midiOf(note);
  return anyOctave ? (midi - target) % 12 === 0 : midi === target;
}

/** Met à jour les statistiques d'une note trouvée. */
export function recordFound(stats: NoteStats | undefined, ms: number): NoteStats {
  const previous = stats ?? { seen: 0, misses: 0 };
  const averageMs = previous.averageMs === undefined ? ms : Math.round(previous.averageMs * 0.7 + ms * 0.3);
  return { ...previous, seen: previous.seen + 1, averageMs };
}

/** Notes les plus difficiles (taux d'erreur puis lenteur), pour les dire à l'élève. */
export function hardestNotes(pool: ReadingNote[], stats: Record<string, NoteStats>, count = 3): ReadingNote[] {
  return pool
    .filter((note) => {
      const s = stats[noteKey(note)];
      return s && s.seen > 0 && (s.misses > 0 || (s.averageMs ?? 0) > 3000);
    })
    .sort((a, b) => noteWeight(stats[noteKey(b)]) - noteWeight(stats[noteKey(a)]))
    .slice(0, count);
}

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ACCIDENTALS: Record<number, string> = { [-1]: 'flat', 1: 'sharp' };

/** Partition MusicXML d'une mesure : la note en ronde, sur la clé demandée, sans armure ni chiffrage visible. */
export function noteToMusicXml(note: ReadingNote): string {
  const alter = note.alter ? `<alter>${note.alter}</alter>` : '';
  const accidental = note.alter ? `<accidental>${ACCIDENTALS[note.alter]}</accidental>` : '';
  const clef = note.clef === 'G' ? '<sign>G</sign><line>2</line>' : '<sign>F</sign><line>4</line>';
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time print-object="no"><beats>4</beats><beat-type>4</beat-type></time>
        <clef>${clef}</clef>
      </attributes>
      <note><pitch><step>${STEPS[note.letter]}</step>${alter}<octave>${note.octave}</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type>${accidental}</note>
      <barline location="right"><bar-style>none</bar-style></barline>
    </measure>
  </part>
</score-partwise>`;
}
