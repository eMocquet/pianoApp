/**
 * Petits exemples de notation (glossaire de l'aide), écrits en court et rendus en MusicXML pour OSMD : une ou deux
 * portées, quelques notes, sans titre. Les durées se comptent en vingt-quatrièmes de noire.
 */

export const WHOLE = 96;
export const HALF = 48;
export const QUARTER = 24;
export const EIGHTH = 12;
export const SIXTEENTH = 6;

const TYPES: [number, string][] = [
  [WHOLE, 'whole'],
  [HALF, 'half'],
  [QUARTER, 'quarter'],
  [EIGHTH, 'eighth'],
  [SIXTEENTH, '16th'],
  [3, '32nd'],
];

export interface NoteOptions {
  dot?: boolean;
  /** Croche de triolet : la durée écrite est celle d'une croche, jouée aux deux tiers. */
  triplet?: boolean;
  /** Contenu de `<notations>` : liaisons, articulations, ornements, doigtés… */
  notations?: string;
  beam?: 'begin' | 'continue' | 'end';
  accidental?: 'sharp' | 'flat' | 'natural';
  /** Note du même accord que la précédente. */
  chord?: boolean;
  /** Petite note : barrée ou non. */
  grace?: 'slash' | 'plain';
  tie?: 'start' | 'stop';
  stem?: 'up' | 'down';
  voice?: number;
  staff?: 1 | 2;
  /** Texte sous la note (nom de la note). */
  text?: string;
}

const BEAMS: Record<number, number> = { [EIGHTH]: 1, [SIXTEENTH]: 2, 3: 3 };

/** Note (`C4`, `F#4`, `Bb3`) ou silence (`-`). */
export function note(pitch: string, length: number, options: NoteOptions = {}): string {
  const { dot, triplet, notations = '', beam, accidental, chord, grace, tie, stem, voice = 1, staff, text } = options;
  const [, step, sign, octave] = pitch.match(/^([A-G])([#b]?)(\d)$/) ?? [];
  const alter = sign ? `<alter>${sign === '#' ? 1 : -1}</alter>` : '';
  const duration = triplet ? (length * 2) / 3 : dot ? length * 1.5 : length;
  const beams = beam ? Array.from({ length: BEAMS[length] ?? 1 }, (_, i) => `<beam number="${i + 1}">${beam}</beam>`).join('') : '';
  const marks = (tie ? `<tied type="${tie}"/>` : '') + notations;
  return (
    '<note>' +
    (grace ? `<grace${grace === 'slash' ? ' slash="yes"' : ''}/>` : '') +
    (chord ? '<chord/>' : '') +
    (step ? `<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch>` : '<rest/>') +
    (grace ? '' : `<duration>${duration}</duration>`) +
    (tie ? `<tie type="${tie}"/>` : '') +
    `<voice>${voice}</voice><type>${TYPES.find(([value]) => value === length)?.[1] ?? 'quarter'}</type>` +
    (dot ? '<dot/>' : '') +
    (accidental ? `<accidental>${accidental}</accidental>` : '') +
    (triplet ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : '') +
    (stem ? `<stem>${stem}</stem>` : '') +
    (staff ? `<staff>${staff}</staff>` : '') +
    beams +
    (marks ? `<notations>${marks}</notations>` : '') +
    (text ? `<lyric><syllabic>single</syllabic><text>${text}</text></lyric>` : '') +
    '</note>'
  );
}

/** Indication placée au-dessus ou au-dessous de la portée (nuance, tempo, pédale, texte…). */
export const direction = (content: string, placement: 'above' | 'below' = 'below', staff?: 1 | 2) =>
  `<direction placement="${placement}"><direction-type>${content}</direction-type>${staff ? `<staff>${staff}</staff>` : ''}</direction>`;
export const words = (text: string, style = 'font-style="italic"') => direction(`<words ${style}>${text}</words>`, 'above');
export const dynamic = (name: string) => direction(`<dynamics><${name}/></dynamics>`);
/** Retour en arrière, pour écrire une autre voix ou l'autre portée. */
export const backup = (length: number) => `<backup><duration>${length}</duration></backup>`;

export interface Figure {
  measures: string[];
  clef?: 'G' | 'F';
  /** Deux portées reliées, clé de sol et clé de fa. */
  piano?: boolean;
  fifths?: number;
  /** Chiffrage montré ; sinon, `beats` noires par mesure (0,5 : une croche) sans l'écrire. */
  time?: { beats: number; beatType: number; symbol?: 'common' | 'cut' };
  beats?: number;
  /** Barre de fin : aucune par défaut. */
  end?: 'none' | 'given';
}

const clefXml = (sign: 'G' | 'F', number?: number) =>
  `<clef${number ? ` number="${number}"` : ''}><sign>${sign}</sign><line>${sign === 'G' ? 2 : 4}</line></clef>`;

export function figureToMusicXml({ measures, clef = 'G', piano, fifths = 0, time, beats = 4, end = 'none' }: Figure): string {
  const timeXml = time
    ? `<time${time.symbol ? ` symbol="${time.symbol}"` : ''}><beats>${time.beats}</beats><beat-type>${time.beatType}</beat-type></time>`
    : `<time print-object="no"><beats>${beats < 1 ? beats * 4 : beats}</beats><beat-type>${beats < 1 ? 16 : 4}</beat-type></time>`;
  const attributes =
    `<attributes><divisions>${QUARTER}</divisions><key><fifths>${fifths}</fifths></key>${timeXml}` +
    `${piano ? `<staves>2</staves>${clefXml('G', 1)}${clefXml('F', 2)}` : clefXml(clef)}</attributes>`;
  const noBar = '<barline location="right"><bar-style>none</bar-style></barline>';
  const body = measures
    .map((content, i) => {
      const last = i === measures.length - 1 && end === 'none' ? noBar : '';
      return `<measure number="${i + 1}">${i === 0 ? attributes : ''}${content}${last}</measure>`;
    })
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><part-list><score-part id="P1">' +
    `<part-name print-object="no">Piano</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`
  );
}
