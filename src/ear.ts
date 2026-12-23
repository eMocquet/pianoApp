/**
 * « Écoute et répète » : courtes phrases dans une tonalité, à rejouer d'oreille, note après note. Tirage des phrases
 * par niveau, suivi d'une tentative, passage de niveau et phrase en MusicXML. Sans affichage ni son.
 */
import { midiOfPitch, scaleNotes, fifthsOf, type Pitch } from './scales';

export interface EarLevel {
  level: number;
  label: string;
  /** Nombre de notes de la phrase. */
  length: number;
  /** Degrés permis, de `low` à `high` (0 = tonique, 7 = tonique d'en haut, -3 = la quinte d'en bas). */
  low: number;
  high: number;
  /** Plus grand saut entre deux notes, en degrés (1 = conjoint). */
  maxLeap: number;
  /** La phrase commence sur la tonique (sinon sur une note de l'accord de tonique). */
  startOnTonic: boolean;
}

export const LEVELS: EarLevel[] = [
  { level: 1, label: '3 notes, cinq premiers degrés, conjointes', length: 3, low: 0, high: 4, maxLeap: 1, startOnTonic: true },
  { level: 2, label: '4 notes, cinq premiers degrés, sauts de tierce', length: 4, low: 0, high: 4, maxLeap: 2, startOnTonic: true },
  { level: 3, label: "5 notes, sur l'octave, sauts jusqu'à la quinte", length: 5, low: 0, high: 7, maxLeap: 4, startOnTonic: true },
  { level: 4, label: '6 notes, autour de la tonique', length: 6, low: -3, high: 7, maxLeap: 4, startOnTonic: false },
  { level: 5, label: "8 notes, sur plus d'une octave", length: 8, low: -3, high: 9, maxLeap: 5, startOnTonic: false },
];
export const MAX_LEVEL = LEVELS.length;

export interface EarKey {
  tonic: string;
  minor: boolean;
  label: string;
}

/** Tonalités proposées : les plus courantes au début de l'apprentissage. */
export const KEYS: EarKey[] = [
  { tonic: 'C', minor: false, label: 'do majeur' },
  { tonic: 'G', minor: false, label: 'sol majeur' },
  { tonic: 'F', minor: false, label: 'fa majeur' },
  { tonic: 'D', minor: false, label: 'ré majeur' },
  { tonic: 'Bb', minor: false, label: 'si♭ majeur' },
  { tonic: 'A', minor: true, label: 'la mineur' },
  { tonic: 'E', minor: true, label: 'mi mineur' },
  { tonic: 'D', minor: true, label: 'ré mineur' },
];

export const keyId = (key: EarKey) => `${key.tonic}${key.minor ? 'm' : ''}`;

/**
 * Hauteurs des degrés de -7 à 14 (deux octaves au-dessus de la tonique, une au-dessous), tonique à l'octave 4 pour
 * do à fa, 3 pour sol à si : la phrase reste autour du do central. Mineur : harmonique (sensible haussée).
 */
export function degreePitches(key: EarKey): Map<number, Pitch> {
  const octave = 'GAB'.includes(key.tonic[0]) ? 3 : 4;
  const kind = key.minor ? 'harmonic' : 'major';
  const pitches = new Map<number, Pitch>();
  for (const [base, from] of [
    [-7, octave - 1],
    [0, octave],
    [7, octave + 1],
  ] as const) {
    const notes = scaleNotes(kind, key.tonic, from, 1, 'right', false).slice(0, 7);
    notes.forEach((note, index) => pitches.set(base + index, note.pitch));
  }
  return pitches;
}

/** Tirage pondéré : les petits intervalles sont plus fréquents que les grands. */
function pickStep(maxLeap: number, random: () => number): number {
  const steps: number[] = [];
  const weights: number[] = [];
  for (let size = 1; size <= maxLeap; size++) {
    for (const sign of [1, -1]) {
      steps.push(size * sign);
      weights.push(1 / size ** 1.5);
    }
  }
  let roll = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < steps.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return steps[i];
  }
  return steps[0];
}

/** Phrase tirée au niveau donné, en degrés ; jamais deux fois la même note d'affilée. */
export function generatePhrase(level: EarLevel, random: () => number = Math.random): number[] {
  const starts = level.startOnTonic ? [0] : [0, 2, 4].filter((degree) => degree >= level.low && degree <= level.high);
  const phrase = [starts[Math.floor(random() * starts.length)]];
  while (phrase.length < level.length) {
    const last = phrase.at(-1)!;
    let next = last;
    const beforeLast = phrase.at(-2);
    for (let tries = 0; tries < 50; tries++) {
      next = last + pickStep(level.maxLeap, random);
      if (next === last || next < level.low || next > level.high) continue;
      // Retour sur l'avant-dernière note (do ré do ré…) : gardé une fois sur trois seulement, pour des phrases moins plates.
      if (next === beforeLast && random() < 2 / 3) continue;
      break;
    }
    if (next < level.low || next > level.high || next === last) next = last + (last < level.high ? 1 : -1);
    phrase.push(next);
  }
  return phrase;
}

/** Phrase nouvelle : tirée jusqu'à différer de la précédente. */
export function nextPhrase(level: EarLevel, previous: number[] | undefined, random: () => number = Math.random): number[] {
  for (let tries = 0; tries < 20; tries++) {
    const phrase = generatePhrase(level, random);
    if (!previous || phrase.join() !== previous.join()) return phrase;
  }
  return generatePhrase(level, random);
}

export type PressResult = 'ok' | 'wrong' | 'done' | 'ignored';

/**
 * Une phrase à retrouver : chaque note jouée doit être la suivante de la phrase. Une fausse note fait recommencer
 * la phrase au début (et compte une erreur).
 */
export class EarRound {
  /** Nombre de notes déjà retrouvées dans la tentative en cours. */
  position = 0;
  errors = 0;
  /** Écoutes demandées en plus de la première. */
  replays = 0;
  revealed = false;
  finished = false;

  constructor(
    readonly midis: number[],
    private readonly anyOctave: boolean,
  ) {}

  private matches(expected: number, played: number): boolean {
    return this.anyOctave ? (expected - played) % 12 === 0 : expected === played;
  }

  press(midi: number): PressResult {
    if (this.finished || this.revealed) return 'ignored';
    if (this.matches(this.midis[this.position], midi)) {
      this.position++;
      if (this.position === this.midis.length) {
        this.finished = true;
        return 'done';
      }
      return 'ok';
    }
    // Retour au début : la tentative suivante commence à la prochaine touche (la fausse note n'en fait pas partie,
    // même si c'est la première note de la phrase, que l'élève va rejouer).
    this.errors++;
    this.position = 0;
    return 'wrong';
  }

  /** Retrouvée du premier coup : sans erreur ni solution montrée (réécouter est permis). */
  get firstTry(): boolean {
    return this.finished && this.errors === 0 && !this.revealed;
  }
}

/** Montée de niveau : les 8 dernières phrases retrouvées à 75 % du premier coup ou plus. */
export function readyForNextLevel(history: boolean[]): boolean {
  const last = history.slice(-8);
  return last.length === 8 && last.filter(Boolean).length >= 6;
}

/** Phrase en MusicXML (noires, 4/4, clé de sol, armure de la tonalité), pour la montrer après coup. */
export function phraseMusicXml(pitches: Pitch[], key: EarKey): string {
  const fifths = fifthsOf(key.tonic, key.minor);
  const notes = pitches.map(
    ({ step, alter, octave }) =>
      `<note><pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><type>quarter</type></note>`,
  );
  while (notes.length % 4) notes.push('<note><rest/><duration>1</duration><voice>1</voice><type>quarter</type></note>');
  const measures: string[] = [];
  for (let m = 0; m < notes.length / 4; m++) {
    const attributes =
      m === 0
        ? `<attributes><divisions>1</divisions><key><fifths>${fifths}</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
        : '';
    measures.push(`<measure number="${m + 1}">${attributes}${notes.slice(m * 4, m * 4 + 4).join('')}</measure>`);
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0">' +
    '<part-list><score-part id="P1"><part-name></part-name></score-part></part-list>' +
    `<part id="P1">${measures.join('')}</part></score-partwise>`
  );
}

export { midiOfPitch };
