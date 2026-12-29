/**
 * Gammes et arpèges : notes (orthographe exacte), doigtés usuels et partition MusicXML d'exercice (montée puis
 * descente, à une ou deux mains, sur une ou deux octaves). Sans affichage.
 */

export type ScaleKind = 'major' | 'natural' | 'harmonic' | 'melodic' | 'arp-major' | 'arp-minor';
export type ScaleHands = 'right' | 'left' | 'both';
export type ScaleRhythm = 'quarter' | 'eighth';

export interface ScaleOptions {
  kind: ScaleKind;
  /** Tonique en notation anglaise : « C », « F# », « Bb ». */
  tonic: string;
  hands: ScaleHands;
  octaves: 1 | 2;
  rhythm: ScaleRhythm;
  /** Tempo écrit, noires par minute. */
  bpm: number;
  fingering: boolean;
}

export const KINDS: { kind: ScaleKind; label: string }[] = [
  { kind: 'major', label: 'gamme majeure' },
  { kind: 'natural', label: 'gamme mineure naturelle' },
  { kind: 'harmonic', label: 'gamme mineure harmonique' },
  { kind: 'melodic', label: 'gamme mineure mélodique' },
  { kind: 'arp-major', label: 'arpège majeur' },
  { kind: 'arp-minor', label: 'arpège mineur' },
];

export const isMinor = (kind: ScaleKind) => kind !== 'major' && kind !== 'arp-major';
const isArpeggio = (kind: ScaleKind) => kind === 'arp-major' || kind === 'arp-minor';

/** Toniques proposées, dans l'ordre du cycle des quintes (12 tonalités, une orthographe chacune). */
export const MAJOR_TONICS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
export const MINOR_TONICS = ['A', 'E', 'B', 'F#', 'C#', 'G#', 'Eb', 'Bb', 'F', 'C', 'G', 'D'];
/** Armure de chaque tonique, dans le même ordre. */
const FIFTHS = [0, 1, 2, 3, 4, 5, 6, -5, -4, -3, -2, -1];
const MINOR_FIFTHS = [0, 1, 2, 3, 4, 5, -6, -5, -4, -3, -2, -1];

export const tonicsFor = (kind: ScaleKind) => (isMinor(kind) ? MINOR_TONICS : MAJOR_TONICS);

export function fifthsOf(tonic: string, minor: boolean): number {
  const index = (minor ? MINOR_TONICS : MAJOR_TONICS).indexOf(tonic);
  if (index < 0) throw new Error(`Tonique inconnue : ${tonic}`);
  return (minor ? MINOR_FIFTHS : FIFTHS)[index];
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const FRENCH_LETTERS: Record<string, string> = { C: 'do', D: 'ré', E: 'mi', F: 'fa', G: 'sol', A: 'la', B: 'si' };

/** Nom français d'une tonique : « fa♯ », « si♭ ». */
export function frenchTonic(tonic: string): string {
  const accidental = tonic.slice(1).replace('#', '♯').replace('b', '♭');
  return FRENCH_LETTERS[tonic[0]] + accidental;
}

/** Titre de l'exercice : « Gamme de ré majeur », « Arpège de fa♯ mineur ». */
export function scaleTitle(kind: ScaleKind, tonic: string): string {
  const name = frenchTonic(tonic);
  const word = isArpeggio(kind) ? 'Arpège' : 'Gamme';
  const prep = /^[aeiouy]/.test(name) ? "d'" : 'de ';
  const quality = { major: 'majeur', natural: 'mineur naturel', harmonic: 'mineur harmonique', melodic: 'mineur mélodique', 'arp-major': 'majeur', 'arp-minor': 'mineur' }[kind];
  return `${word} ${prep}${name} ${quality}`;
}

export interface Pitch {
  step: string;
  alter: number;
  octave: number;
}

export function midiOfPitch({ step, alter, octave }: Pitch): number {
  return 12 * (octave + 1) + LETTER_SEMITONES[LETTERS.indexOf(step)] + alter;
}

/**
 * Hauteur à `letterSteps` lettres et `semitones` demi-tons au-dessus de la tonique (à l'octave `octave`) :
 * la lettre fixe le nom, l'altération fait le compte (fa♯ en ré majeur, mi♯ en fa♯ mineur harmonique, fa𝄪 en sol♯).
 */
function pitchAbove(tonic: string, octave: number, letterSteps: number, semitones: number): Pitch {
  const tonicLetter = LETTERS.indexOf(tonic[0]);
  const tonicAlter = tonic.length > 1 ? (tonic[1] === '#' ? 1 : -1) : 0;
  const tonicMidi = 12 * (octave + 1) + LETTER_SEMITONES[tonicLetter] + tonicAlter;
  const letterIndex = tonicLetter + letterSteps;
  const step = LETTERS[letterIndex % 7];
  const stepOctave = octave + Math.floor(letterIndex / 7);
  const natural = 12 * (stepOctave + 1) + LETTER_SEMITONES[letterIndex % 7];
  return { step, alter: tonicMidi + semitones - natural, octave: stepOctave };
}

/** Degrés d'une octave (demi-tons, tonique d'en haut comprise), en montant et en descendant (de bas en haut). */
function degrees(kind: ScaleKind): { up: number[]; down: number[]; letters: number[] } {
  const scaleLetters = [0, 1, 2, 3, 4, 5, 6, 7];
  switch (kind) {
    case 'major':
      return { up: [0, 2, 4, 5, 7, 9, 11, 12], down: [0, 2, 4, 5, 7, 9, 11, 12], letters: scaleLetters };
    case 'natural':
      return { up: [0, 2, 3, 5, 7, 8, 10, 12], down: [0, 2, 3, 5, 7, 8, 10, 12], letters: scaleLetters };
    case 'harmonic':
      return { up: [0, 2, 3, 5, 7, 8, 11, 12], down: [0, 2, 3, 5, 7, 8, 11, 12], letters: scaleLetters };
    case 'melodic':
      // Mélodique : 6e et 7e haussées en montant, gamme naturelle en descendant.
      return { up: [0, 2, 3, 5, 7, 9, 11, 12], down: [0, 2, 3, 5, 7, 8, 10, 12], letters: scaleLetters };
    case 'arp-major':
      return { up: [0, 4, 7, 12], down: [0, 4, 7, 12], letters: [0, 2, 4, 7] };
    case 'arp-minor':
      return { up: [0, 3, 7, 12], down: [0, 3, 7, 12], letters: [0, 2, 4, 7] };
  }
}

/**
 * Doigtés usuels d'une octave en montant (tonique d'en haut comprise). Gammes majeures et mineures (les mêmes pour
 * les trois mineures) ; arpèges seulement sur touches blanches. Absent : pas de doigté indiqué.
 */
const SCALE_FINGERS: Record<'major' | 'minor', Record<string, { right: number[]; left: number[] }>> = {
  major: {
    C: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    G: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    D: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    A: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    E: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    B: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [4, 3, 2, 1, 4, 3, 2, 1] },
    'F#': { right: [2, 3, 4, 1, 2, 3, 1, 2], left: [4, 3, 2, 1, 3, 2, 1, 4] },
    Db: { right: [2, 3, 1, 2, 3, 4, 1, 2], left: [3, 2, 1, 4, 3, 2, 1, 3] },
    Ab: { right: [3, 4, 1, 2, 3, 1, 2, 3], left: [3, 2, 1, 4, 3, 2, 1, 3] },
    Eb: { right: [3, 1, 2, 3, 4, 1, 2, 3], left: [3, 2, 1, 4, 3, 2, 1, 3] },
    Bb: { right: [4, 1, 2, 3, 1, 2, 3, 4], left: [3, 2, 1, 4, 3, 2, 1, 3] },
    F: { right: [1, 2, 3, 4, 1, 2, 3, 4], left: [5, 4, 3, 2, 1, 3, 2, 1] },
  },
  minor: {
    A: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    E: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    B: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [4, 3, 2, 1, 4, 3, 2, 1] },
    'F#': { right: [3, 4, 1, 2, 3, 1, 2, 3], left: [4, 3, 2, 1, 3, 2, 1, 4] },
    'C#': { right: [3, 4, 1, 2, 3, 1, 2, 3], left: [3, 2, 1, 4, 3, 2, 1, 3] },
    'G#': { right: [3, 4, 1, 2, 3, 1, 2, 3], left: [3, 2, 1, 4, 3, 2, 1, 3] },
    F: { right: [1, 2, 3, 4, 1, 2, 3, 4], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    C: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    G: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
    D: { right: [1, 2, 3, 1, 2, 3, 4, 5], left: [5, 4, 3, 2, 1, 3, 2, 1] },
  },
};
const WHITE_TRIADS = { 'arp-major': ['C', 'F', 'G'], 'arp-minor': ['A', 'D', 'E'] };
const ARPEGGIO_FINGERS = { right: [1, 2, 3, 5], left: [5, 4, 2, 1] };

/** Doigté d'une octave en montant pour une main, ou rien si l'app n'en connaît pas de sûr. */
export function octaveFingers(kind: ScaleKind, tonic: string, hand: 'right' | 'left'): number[] | undefined {
  if (isArpeggio(kind)) {
    return WHITE_TRIADS[kind as 'arp-major' | 'arp-minor'].includes(tonic) ? ARPEGGIO_FINGERS[hand] : undefined;
  }
  return SCALE_FINGERS[isMinor(kind) ? 'minor' : 'major'][tonic]?.[hand];
}

/**
 * Doigté de toute la montée sur `octaves` octaves. À la jonction de deux octaves, la main droite prend le doigté du
 * début de l'octave suivante (le pouce passe), la main gauche celui de la fin de l'octave finie (5 4 3 2 1 3 2 1 4 3…).
 */
export function ascendingFingers(pattern: number[], octaves: number, hand: 'right' | 'left'): number[] {
  const period = pattern.length - 1;
  const fingers: number[] = [];
  for (let index = 0; index <= period * octaves; index++) {
    if (index === 0) fingers.push(pattern[0]);
    else if (index === period * octaves) fingers.push(pattern[period]);
    else if (index % period === 0) fingers.push(hand === 'right' ? pattern[0] : pattern[period]);
    else fingers.push(pattern[index % period]);
  }
  return fingers;
}

export interface ScaleNote {
  pitch: Pitch;
  finger?: number;
}

/**
 * Notes d'une main, montée puis descente (la note du haut une seule fois), à partir de la tonique à l'octave
 * `octave`.
 */
export function scaleNotes(kind: ScaleKind, tonic: string, octave: number, octaves: number, hand: 'right' | 'left', fingering = true): ScaleNote[] {
  const { up, down, letters } = degrees(kind);
  const period = up.length - 1;
  const pitches = (table: number[]) => {
    const list: Pitch[] = [];
    for (let o = 0; o < octaves; o++) {
      for (let i = 0; i < period; i++) list.push(pitchAbove(tonic, octave, letters[i] + 7 * o, table[i] + 12 * o));
    }
    list.push(pitchAbove(tonic, octave, 7 * octaves, 12 * octaves));
    return list;
  };
  const ascending = pitches(up);
  const descending = pitches(down).reverse().slice(1);
  const pattern = fingering ? octaveFingers(kind, tonic, hand) : undefined;
  const fingers = pattern ? ascendingFingers(pattern, octaves, hand) : undefined;
  return [
    ...ascending.map((pitch, index) => ({ pitch, finger: fingers?.[index] })),
    ...descending.map((pitch, index) => ({ pitch, finger: fingers?.[fingers.length - 2 - index] })),
  ];
}

/**
 * Octave de départ de chaque main, pour rester lisible : main droite autour du do central, main gauche une ou deux
 * octaves plus bas (deux octaves d'écart pour les toniques de do à fa, une pour sol à si sur deux octaves).
 */
export function startOctaves(tonic: string, octaves: number): { right: number; left: number } {
  const high = 'GAB'.includes(tonic[0]);
  if (octaves === 1) return { right: 4, left: high ? 2 : 3 };
  return high ? { right: 3, left: 2 } : { right: 4, left: 2 };
}

/** Valeurs écrites possibles, en croches (unités de la partition : 2 par noire). */
const VALUES: { units: number; type: string; dot: boolean }[] = [
  { units: 8, type: 'whole', dot: false },
  { units: 6, type: 'half', dot: true },
  { units: 4, type: 'half', dot: false },
  { units: 3, type: 'quarter', dot: true },
  { units: 2, type: 'quarter', dot: false },
  { units: 1, type: 'eighth', dot: false },
];
const MEASURE_UNITS = 8; // 4/4 en croches

interface Slot {
  note?: ScaleNote;
  units: number;
}

/** Notes rangées en mesures de 4/4 ; la dernière note tient jusqu'à la fin de sa mesure (silences au besoin). */
export function toMeasures(notes: ScaleNote[], rhythm: ScaleRhythm): Slot[][] {
  const step = rhythm === 'eighth' ? 1 : 2;
  const measures: Slot[][] = [[]];
  let used = 0;
  notes.forEach((note, index) => {
    if (used === MEASURE_UNITS) {
      measures.push([]);
      used = 0;
    }
    const last = index === notes.length - 1;
    const room = MEASURE_UNITS - used;
    const units = last ? VALUES.find((value) => value.units <= room)!.units : step;
    measures.at(-1)!.push({ note, units });
    used += units;
  });
  // Silences jusqu'à la barre de fin.
  while (used < MEASURE_UNITS) {
    const value = VALUES.find((candidate) => candidate.units <= MEASURE_UNITS - used)!;
    measures.at(-1)!.push({ units: value.units });
    used += value.units;
  }
  return measures;
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Ligatures des croches : par demi-mesure quand elle n'a que des croches, sinon par temps. */
function beams(measure: Slot[]): (string | undefined)[] {
  const result: (string | undefined)[] = measure.map(() => undefined);
  const starts: number[] = [];
  let position = 0;
  for (const slot of measure) {
    starts.push(position);
    position += slot.units;
  }
  for (const size of [4, 2]) {
    for (let group = 0; group < MEASURE_UNITS; group += size) {
      const members = measure
        .map((slot, index) => ({ slot, index }))
        .filter(({ index }) => starts[index] >= group && starts[index] < group + size);
      if (members.length !== size || members.some(({ slot, index }) => !slot.note || slot.units !== 1 || result[index])) continue;
      members.forEach(({ index }, i) => (result[index] = i === 0 ? 'begin' : i === size - 1 ? 'end' : 'continue'));
    }
  }
  return result;
}

function slotXml(slot: Slot, staff: number, voice: number, beam: string | undefined, below: boolean): string {
  const value = VALUES.find((candidate) => candidate.units === slot.units)!;
  const type = `<type>${value.type}</type>${value.dot ? '<dot/>' : ''}`;
  if (!slot.note) {
    return `<note><rest/><duration>${slot.units}</duration><voice>${voice}</voice>${type}<staff>${staff}</staff></note>`;
  }
  const { pitch, finger } = slot.note;
  const alter = pitch.alter ? `<alter>${pitch.alter}</alter>` : '';
  const fingering = finger
    ? `<notations><technical><fingering${below ? ' placement="below"' : ''}>${finger}</fingering></technical></notations>`
    : '';
  return (
    `<note><pitch><step>${pitch.step}</step>${alter}<octave>${pitch.octave}</octave></pitch>` +
    `<duration>${slot.units}</duration><voice>${voice}</voice>${type}<staff>${staff}</staff>` +
    `${beam ? `<beam number="1">${beam}</beam>` : ''}${fingering}</note>`
  );
}

/** Partition MusicXML de l'exercice ; renvoie aussi son titre et son nombre de mesures. */
export function scaleMusicXml(options: ScaleOptions): { xml: string; title: string; measures: number } {
  const { kind, tonic, hands, octaves, rhythm, bpm, fingering } = options;
  const title = scaleTitle(kind, tonic);
  const start = startOctaves(tonic, octaves);
  const handList: ('right' | 'left')[] = hands === 'both' ? ['right', 'left'] : [hands];
  const parts = handList.map((hand) => toMeasures(scaleNotes(kind, tonic, start[hand], octaves, hand, fingering), rhythm));
  const count = parts[0].length;
  const fifths = fifthsOf(tonic, isMinor(kind));
  const clefs = handList
    .map((hand, index) => {
      const number = handList.length > 1 ? ` number="${index + 1}"` : '';
      return hand === 'right' ? `<clef${number}><sign>G</sign><line>2</line></clef>` : `<clef${number}><sign>F</sign><line>4</line></clef>`;
    })
    .join('');
  const measures: string[] = [];
  for (let m = 0; m < count; m++) {
    let body = '';
    if (m === 0) {
      body +=
        `<attributes><divisions>2</divisions><key><fifths>${fifths}</fifths><mode>${isMinor(kind) ? 'minor' : 'major'}</mode></key>` +
        `<time><beats>4</beats><beat-type>4</beat-type></time>${handList.length > 1 ? '<staves>2</staves>' : ''}${clefs}</attributes>` +
        `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type>` +
        `<staff>1</staff><sound tempo="${bpm}"/></direction>`;
    }
    parts.forEach((part, index) => {
      if (index > 0) body += `<backup><duration>${MEASURE_UNITS}</duration></backup>`;
      const measure = part[m];
      const beamList = beams(measure);
      const staff = index + 1;
      const voice = index === 0 ? 1 : 5;
      body += measure.map((slot, i) => slotXml(slot, staff, voice, beamList[i], handList[index] === 'left')).join('');
    });
    if (m === count - 1) body += '<barline location="right"><bar-style>light-heavy</bar-style></barline>';
    measures.push(`<measure number="${m + 1}">${body}</measure>`);
  }
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    `<score-partwise version="4.0"><work><work-title>${escape(title)}</work-title></work>` +
    '<identification><encoding><software>pianoApp (gammes)</software></encoding></identification>' +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>' +
    `<part id="P1">${measures.join('')}</part></score-partwise>\n`;
  return { xml, title, measures: count };
}

/** Clé stable d'une configuration (même exercice → même fiche de bibliothèque, scores gardés). */
export function scaleKey(options: ScaleOptions): string {
  const { kind, tonic, hands, octaves, rhythm } = options;
  return `${kind}:${tonic}:${hands}:${octaves}:${rhythm}`;
}
