/**
 * Premiers exercices de Hanon (« Le Pianiste virtuose », 1873, domaine public) : un motif d'une mesure répété en
 * montant d'un degré à chaque mesure, puis un second en descendant, les deux mains à l'octave. Notes et doigtés
 * vérifiés sur l'édition Schirmer de 1900. Sans affichage.
 */

export interface HanonPattern {
  /** Degré de départ de la première mesure (0 : do de départ, 7 : l'octave au-dessus). */
  start: number;
  measures: number;
  /** Les huit doubles croches de la mesure, en degrés à partir du départ de la mesure. */
  degrees: number[];
  right: number[];
  left: number[];
}

export interface HanonExercise {
  number: number;
  up: HanonPattern;
  down: HanonPattern;
}

const exercise = (
  number: number,
  up: [degrees: number[], right: number[], left: number[]],
  down: [start: number, measures: number, degrees: number[], right: number[], left: number[]],
): HanonExercise => ({
  number,
  up: { start: 0, measures: 14, degrees: up[0], right: up[1], left: up[2] },
  down: { start: down[0], measures: down[1], degrees: down[2], right: down[3], left: down[4] },
});

export const HANON: HanonExercise[] = [
  exercise(
    1,
    [[0, 2, 3, 4, 5, 4, 3, 2], [1, 2, 3, 4, 5, 4, 3, 2], [5, 4, 3, 2, 1, 2, 3, 4]],
    [18, 15, [0, -2, -3, -4, -5, -4, -3, -2], [5, 4, 3, 2, 1, 2, 3, 4], [1, 2, 3, 4, 5, 4, 3, 2]],
  ),
  exercise(
    2,
    [[0, 2, 5, 4, 3, 4, 3, 2], [1, 2, 5, 4, 3, 4, 3, 2], [5, 3, 1, 2, 3, 2, 3, 4]],
    [18, 14, [0, -3, -5, -4, -3, -4, -3, -2], [5, 2, 1, 2, 3, 2, 3, 4], [1, 3, 5, 4, 3, 4, 3, 2]],
  ),
  exercise(
    3,
    [[0, 2, 5, 4, 3, 2, 3, 4], [1, 2, 5, 4, 3, 2, 3, 4], [5, 3, 1, 2, 3, 4, 3, 2]],
    [18, 14, [0, -3, -5, -4, -3, -2, -3, -4], [5, 2, 1, 2, 3, 4, 3, 2], [1, 3, 5, 4, 3, 2, 3, 4]],
  ),
  exercise(
    4,
    [[0, 1, 0, 2, 5, 4, 3, 2], [1, 2, 1, 2, 5, 4, 3, 2], [5, 4, 5, 3, 1, 2, 3, 4]],
    [18, 14, [0, -1, 0, -3, -5, -4, -3, -2], [5, 4, 5, 2, 1, 2, 3, 4], [1, 2, 1, 3, 5, 4, 3, 2]],
  ),
  exercise(
    5,
    [[0, 5, 4, 5, 3, 4, 2, 3], [1, 5, 4, 5, 3, 4, 2, 3], [5, 1, 2, 1, 3, 2, 4, 3]],
    [14, 14, [0, 1, 0, 2, 1, 3, 2, 4], [1, 2, 1, 3, 2, 4, 3, 5], [5, 4, 5, 3, 4, 2, 3, 1]],
  ),
];

export const hanonTitle = (number: number) => `Hanon n° ${number}`;
/** Clé stable de l'exercice (même fiche de bibliothèque, scores gardés). */
export const hanonKey = (number: number) => `hanon:${number}`;

type HanonHand = 'right' | 'left';
/** Octave du do de départ, comme dans l'édition : do3 à droite, do2 à gauche. */
const START_OCTAVE: Record<HanonHand, number> = { right: 3, left: 2 };
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
/** Main droite en clé de fa tant que la mesure descend sous ce degré (la3), en clé de sol au-dessus. */
const TREBLE_FROM = 5;

interface HanonNote {
  degree: number;
  finger?: number;
}

/** Mesures d'une main, sans la note finale. Doigté complet au début de chaque sens, puis première note seulement. */
export function hanonMeasures({ up, down }: HanonExercise, hand: HanonHand): HanonNote[][] {
  return [up, down].flatMap((pattern, index) =>
    Array.from({ length: pattern.measures }, (_, m) =>
      pattern.degrees.map((degree, i) => ({
        degree: pattern.start + (index === 0 ? m : -m) + degree,
        finger: m < 2 || i === 0 ? pattern[hand][i] : undefined,
      })),
    ),
  );
}

function pitchXml(degree: number, hand: HanonHand): string {
  const octave = START_OCTAVE[hand] + Math.floor(degree / 7);
  return `<pitch><step>${LETTERS[((degree % 7) + 7) % 7]}</step><octave>${octave}</octave></pitch>`;
}

function noteXml({ degree, finger }: HanonNote, hand: HanonHand, index: number): string {
  // Doubles croches ligaturées par temps.
  const beam = ['begin', 'continue', 'continue', 'end'][index % 4];
  const fingering = finger
    ? `<notations><technical><fingering placement="${hand === 'right' ? 'above' : 'below'}">${finger}</fingering></technical></notations>`
    : '';
  const staff = hand === 'right' ? 1 : 2;
  return (
    `<note>${pitchXml(degree, hand)}<duration>1</duration><voice>${staff}</voice><type>16th</type><staff>${staff}</staff>` +
    `<beam number="1">${beam}</beam><beam number="2">${beam}</beam>${fingering}</note>`
  );
}

const finalNoteXml = (hand: HanonHand) => {
  const staff = hand === 'right' ? 1 : 2;
  return `<note>${pitchXml(0, hand)}<duration>8</duration><voice>${staff}</voice><type>half</type><staff>${staff}</staff></note>`;
};

const clefXml = (staff: 1 | 2, clef: 'G' | 'F') =>
  `<clef number="${staff}"><sign>${clef}</sign><line>${clef === 'G' ? 2 : 4}</line></clef>`;

/** Partition MusicXML d'un exercice, sans la reprise de l'original (la boucle de l'app en tient lieu). */
export function hanonMusicXml(number: number, bpm: number): { xml: string; title: string; measures: number } {
  const found = HANON.find((candidate) => candidate.number === number);
  if (!found) throw new Error(`Exercice de Hanon inconnu : ${number}`);
  const title = hanonTitle(number);
  const right = hanonMeasures(found, 'right');
  const left = hanonMeasures(found, 'left');
  const count = right.length + 1; // la note finale
  let clef: 'G' | 'F' = 'F';
  const measures: string[] = [];
  for (let m = 0; m < count; m++) {
    const lowest = m < right.length ? Math.min(...right[m].map(({ degree }) => degree)) : 0;
    const wanted = lowest >= TREBLE_FROM ? 'G' : 'F';
    let body = '';
    if (m === 0) {
      body +=
        '<attributes><divisions>4</divisions><key><fifths>0</fifths><mode>major</mode></key>' +
        `<time><beats>2</beats><beat-type>4</beat-type></time><staves>2</staves>${clefXml(1, wanted)}${clefXml(2, 'F')}</attributes>` +
        `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${bpm}"/></direction>`;
    } else if (wanted !== clef) {
      body += `<attributes>${clefXml(1, wanted)}</attributes>`;
    }
    clef = wanted;
    const hand = (notes: HanonNote[] | undefined, side: HanonHand) =>
      notes ? notes.map((note, index) => noteXml(note, side, index)).join('') : finalNoteXml(side);
    body += `${hand(right[m], 'right')}<backup><duration>8</duration></backup>${hand(left[m], 'left')}`;
    if (m === count - 1) body += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    measures.push(`<measure number="${m + 1}">${body}</measure>`);
  }
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    `<score-partwise version="4.0"><work><work-title>${title}</work-title></work>` +
    '<identification><creator type="composer">Charles-Louis Hanon</creator><encoding><software>pianoApp (Hanon)</software></encoding></identification>' +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>' +
    `<part id="P1">${measures.join('')}</part></score-partwise>\n`;
  return { xml, title, measures: count };
}
