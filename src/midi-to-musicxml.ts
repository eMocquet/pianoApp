import { MidiFileError, parseMidiFile, type MidiFileNote } from './midi-file';
import { frenchNoteName } from './midi';
import { measureUnitsOf, writePianoScore, type VoiceEvent } from './musicxml-writer';

/**
 * Conversion d'un fichier MIDI en partition MusicXML pour piano (deux portées). Le MIDI ne dit que quelles touches
 * sont jouées et quand : rythme, mains et orthographe sont devinés, et chaque supposition est rapportée dans `remarks`.
 */

export interface MidiConversion {
  xml: string;
  title: string;
  measures: number;
  /** Ce qui a été lu, deviné ou perdu, à montrer à l'utilisateur. */
  remarks: string[];
  /** Durée d'une mesure, en doubles croches (pour proposer les levées possibles : de 1 à measureUnits - 1). */
  measureUnits: number;
  /** Début de la partition en noms de notes, barres de mesure comprises, pour vérifier la levée d'un coup d'œil. */
  preview: string;
  /** Fiabilité de la partition devinée : dit s'il faut la relire avant de s'en servir. */
  quality: ConversionQuality;
  /** Mesure écrite dans le fichier (« 4/4 »), absente s'il n'en donne pas d'utilisable. */
  fileTime?: string;
  /** Mesure employée pour la conversion (celle du fichier, celle choisie, ou 4/4). */
  time: TimeSignature;
  /** Mesures et levées les plus probables d'après la place des notes fortes, de la meilleure à la moins bonne. */
  meterSuggestions: MeterSuggestion[];
}

export interface TimeSignature {
  beats: number;
  beatType: number;
}

/** Mesure proposée : levée en doubles croches, score relatif (1 = la meilleure proposition). */
export interface MeterSuggestion extends TimeSignature {
  pickup: number;
  score: number;
}

/** Mesures proposées au choix à l'import MIDI. */
export const TIME_SIGNATURES: TimeSignature[] = [
  [2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [2, 2], [3, 8], [6, 8], [9, 8], [12, 8],
].map(([beats, beatType]) => ({ beats, beatType }));

/** Mesures candidates de la suggestion, avec un léger avantage aux plus courantes ; 2/2 est une autre écriture de 4/4. */
const METER_PRIORS: [number, number, number][] = [
  [4, 4, 1],
  [3, 4, 1],
  [6, 8, 0.97],
  [2, 4, 0.93],
  [12, 8, 0.9],
  [9, 8, 0.93],
  [6, 4, 0.88],
  [3, 8, 0.88],
  [5, 4, 0.85],
];

/**
 * Mesures et levées probables : le premier temps d'une mesure porte le plus souvent les accords, les basses et les
 * notes longues. Pour chaque mesure candidate et chaque position possible du premier temps, on compare le poids moyen
 * des notes qui y commencent (plus la moitié de celui des autres temps) au poids moyen d'une double croche quelconque.
 * Une indication, pas une certitude : 2/4 et 4/4, ou 3/4 et 6/4, se ressemblent souvent.
 */
export function suggestMeters(right: GridNote[], left: GridNote[]): MeterSuggestion[] {
  const weights = new Map<number, number>();
  const add = (note: GridNote, bonus: number) =>
    weights.set(note.start, (weights.get(note.start) ?? 0) + 1 + bonus + Math.min(note.end - note.start, 16) / 8);
  for (const note of right) add(note, 0);
  for (const note of left) add(note, 1);
  const length = Math.max(0, ...[...right, ...left].map((note) => note.end));
  if (length < 32 || weights.size === 0) return [];
  const entries = [...weights];
  const mean = entries.reduce((sum, [, weight]) => sum + weight, 0) / length;
  const averageAt = (offset: number, step: number) => {
    let sum = 0;
    for (const [time, weight] of entries) if (time >= offset && (time - offset) % step === 0) sum += weight;
    return sum / Math.max(1, Math.ceil((length - offset) / step));
  };
  const best: MeterSuggestion[] = [];
  for (const [beats, beatType, prior] of METER_PRIORS) {
    const measure = measureUnitsOf(beats, beatType, UNITS_PER_QUARTER);
    // Temps : la noire en x/4, la noire pointée en 6/8, 9/8, 12/8 et 3/8.
    const beat = beatType === 8 ? 6 : 16 / beatType;
    let top: MeterSuggestion | undefined;
    for (let pickup = 0; pickup < measure; pickup++) {
      const score = ((averageAt(pickup, measure) + 0.5 * averageAt(pickup % beat, beat)) / mean) * prior;
      if (!top || score > top.score + 1e-9) top = { beats, beatType, pickup, score };
    }
    if (top) best.push(top);
  }
  best.sort((a, b) => b.score - a.score);
  const first = best[0].score;
  return best.slice(0, 3).map((suggestion) => ({ ...suggestion, score: Math.round((suggestion.score / first) * 100) / 100 }));
}

/** Fiabilité d'une conversion : bonne (jouable telle quelle), moyenne (à vérifier), faible (à relire). */
export type QualityLevel = 'bonne' | 'moyenne' | 'faible';

export interface ConversionQuality {
  level: QualityLevel;
  /** Points de pénalité additionnés (0 : rien à redire). */
  points: number;
  /** Défauts relevés, chacun avec sa pénalité, du plus grave au moins grave. */
  issues: string[];
}

/**
 * Note de fiabilité tirée des défauts mesurés à la conversion. Seuils : 0–1 point bonne, 2–3 moyenne, 4 et plus
 * faible. Les changements de tempo ne comptent pas (la notation reste juste, seule la lecture en pâtit).
 */
export function rateConversion(facts: {
  offGridPercent: number;
  shortenedPercent: number;
  handsByTrack: boolean;
  timeSignature: 'lue' | 'choisie' | 'absente' | 'suspecte';
  timeChangesIgnored: boolean;
  keyFound: boolean;
}): ConversionQuality {
  const found: [number, string][] = [];
  if (facts.offGridPercent > 25) found.push([3, `${facts.offGridPercent} % des notes hors de la grille : rythme très approximatif`]);
  else if (facts.offGridPercent > 10) found.push([2, `${facts.offGridPercent} % des notes hors de la grille : rythme approximatif`]);
  if (facts.timeSignature === 'suspecte') found.push([2, 'mesure du fichier suspecte (moins de deux temps) : barres sans doute fausses']);
  else if (facts.timeSignature === 'absente') found.push([1, 'mesure absente du fichier : 4/4 supposé']);
  if (facts.timeChangesIgnored) found.push([1, 'changements de mesure ignorés : barres décalées après le premier']);
  if (facts.shortenedPercent > 25) found.push([3, `${facts.shortenedPercent} % des notes tenues raccourcies (une voix par main) : accompagnement très appauvri`]);
  else if (facts.shortenedPercent > 10) found.push([2, `${facts.shortenedPercent} % des notes tenues raccourcies (une voix par main)`]);
  else if (facts.shortenedPercent > 3) found.push([1, `${facts.shortenedPercent} % des notes tenues raccourcies (une voix par main)`]);
  if (!facts.handsByTrack) found.push([1, 'mains séparées au do central : notes croisées ou proches du do mal rangées']);
  if (!facts.keyFound) found.push([1, 'armure absente : altérations écrites note par note, orthographe à revoir']);
  found.sort((a, b) => b[0] - a[0]);
  const points = found.reduce((sum, [weight]) => sum + weight, 0);
  return {
    level: points <= 1 ? 'bonne' : points <= 3 ? 'moyenne' : 'faible',
    points,
    issues: found.map(([weight, text]) => `${text} (+${weight})`),
  };
}

export interface MidiConversionOptions {
  /** Levée, en doubles croches : le morceau commence par une mesure incomplète de cette durée (0 : pas de levée). */
  pickup?: number;
  /** Mesure choisie à la main, à la place de celle du fichier. */
  time?: TimeSignature;
}

/** Durée en doubles croches dite en valeur de note : « croche », « noire pointée », sinon « 5 doubles croches ». */
export function sixteenthsName(units: number): string {
  const names: Record<number, string> = {
    1: 'double croche',
    2: 'croche',
    3: 'croche pointée',
    4: 'noire',
    6: 'noire pointée',
    8: 'blanche',
    12: 'blanche pointée',
  };
  return names[units] ?? `${units} doubles croches`;
}

/** Grille de quantification : la double croche (4 unités par noire). La division MusicXML vaut donc 4. */
const UNITS_PER_QUARTER = 4;
const MIDDLE_C = 60;
const KEY_NAMES_MAJOR = ['do♭', 'sol♭', 'ré♭', 'la♭', 'mi♭', 'si♭', 'fa', 'do', 'sol', 'ré', 'la', 'mi', 'si', 'fa♯', 'do♯'];
const KEY_NAMES_MINOR = ['la♭', 'mi♭', 'si♭', 'fa', 'do', 'sol', 'ré', 'la', 'mi', 'si', 'fa♯', 'do♯', 'sol♯', 'ré♯', 'la♯'];

export interface GridNote {
  midi: number;
  start: number;
  end: number;
}

type Hand = 'right' | 'left';

export function midiToMusicXml(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
  options: MidiConversionOptions = {},
): MidiConversion {
  const file = parseMidiFile(data);
  const remarks: string[] = [];

  // Percussions (canal 10) écartées : ce ne sont pas des hauteurs de piano.
  const hasDrums = file.tracks.some((track) => track.notes.some((note) => note.channel === 9));
  const tracks = file.tracks
    .map((track) => ({ name: track.name, notes: track.notes.filter((note) => note.channel !== 9) }))
    .filter((track) => track.notes.length > 0);
  if (tracks.length === 0) throw new MidiFileError('aucune note dans le fichier MIDI');
  if (hasDrums) remarks.push('Percussions (canal 10) ignorées.');

  // Mesure : la première du fichier, sinon 4/4 ; les changements en cours de morceau ne sont pas suivis.
  const firstTime = file.timeSignatures[0];
  const timeUsable = firstTime && [1, 2, 4, 8, 16].includes(firstTime.beatType) && firstTime.beats > 0;
  const fileTime = timeUsable ? `${firstTime.beats}/${firstTime.beatType}` : undefined;
  const chosen =
    options.time && [2, 4, 8].includes(options.time.beatType) && options.time.beats > 0 ? options.time : undefined;
  const beats = chosen?.beats ?? (timeUsable ? firstTime.beats : 4);
  const beatType = chosen?.beatType ?? (timeUsable ? firstTime.beatType : 4);
  remarks.push(
    chosen
      ? `Mesure ${beats}/${beatType} choisie à la main (${fileTime ? `le fichier dit ${fileTime}` : 'absente du fichier'}).`
      : timeUsable
        ? `Mesure ${beats}/${beatType} lue dans le fichier.`
        : 'Mesure absente du fichier : 4/4 par défaut.',
  );
  // Changements de mesure : plusieurs mesures différentes dans le fichier, une seule est écrite.
  const timeChangesIgnored =
    new Set(file.timeSignatures.map((time) => `${time.beats}/${time.beatType}`)).size > 1 ||
    (!chosen && file.timeSignatures.some((time) => time.beats !== beats || time.beatType !== beatType));
  if (timeChangesIgnored) {
    remarks.push(`Changements de mesure ignorés : tout est écrit en ${beats}/${beatType}.`);
  }
  const measureUnits = measureUnitsOf(beats, beatType, UNITS_PER_QUARTER);

  // Armure.
  const key = file.keySignatures[0];
  const fifths = Math.max(-7, Math.min(7, key?.fifths ?? 0));
  const minor = key?.minor ?? false;
  const keyName = `${(minor ? KEY_NAMES_MINOR : KEY_NAMES_MAJOR)[fifths + 7]} ${minor ? 'mineur' : 'majeur'}`;
  remarks.push(key ? `Armure de ${keyName} lue dans le fichier.` : 'Armure absente du fichier : do majeur par défaut (altérations écrites note par note).');

  // Tempo : celui du début ; les changements ne sont pas suivis.
  const firstTempo = file.tempos.find((tempo) => tempo.tick === 0) ?? file.tempos[0];
  const bpm = Math.round(firstTempo?.bpm ?? 120);
  remarks.push(firstTempo ? `Tempo ♩ = ${bpm} lu dans le fichier.` : 'Tempo absent du fichier : ♩ = 120 par défaut.');
  if (new Set(file.tempos.map((tempo) => Math.round(tempo.bpm))).size > 1) {
    remarks.push(`Changements de tempo ignorés : tout est à ♩ = ${bpm}.`);
  }

  // Quantification à la double croche.
  const grid = file.ticksPerQuarter / UNITS_PER_QUARTER;
  let offGrid = 0;
  let total = 0;
  const quantize = (note: MidiFileNote): GridNote => {
    const exact = note.start / grid;
    total++;
    if (Math.abs(exact - Math.round(exact)) > 0.25) offGrid++;
    const start = Math.round(exact);
    return { midi: note.midi, start, end: Math.max(start + 1, Math.round(note.end / grid)) };
  };
  remarks.push('Rythme arrondi à la double croche : triolets et notes plus rapides ne sont pas reconnus.');

  // Mains : deux pistes = une par main ; sinon séparation au do central.
  const hands: Record<Hand, GridNote[]> = { right: [], left: [] };
  if (tracks.length === 2) {
    const average = (notes: MidiFileNote[]) => notes.reduce((sum, note) => sum + note.midi, 0) / notes.length;
    const [high, low] = average(tracks[0].notes) >= average(tracks[1].notes) ? [tracks[0], tracks[1]] : [tracks[1], tracks[0]];
    hands.right = high.notes.map(quantize);
    hands.left = low.notes.map(quantize);
    const label = (track: { name: string }, index: number) => (track.name ? `« ${track.name} »` : `${index}`);
    remarks.push(
      `Mains : piste ${label(high, high === tracks[0] ? 1 : 2)} à droite, piste ${label(low, low === tracks[0] ? 1 : 2)} à gauche.`,
    );
  } else {
    for (const note of tracks.flatMap((track) => track.notes)) {
      hands[note.midi >= MIDDLE_C ? 'right' : 'left'].push(quantize(note));
    }
    remarks.push(
      `${tracks.length > 2 ? `${tracks.length} pistes réunies ; mains` : 'Mains'} séparées au do central (do4 et au-dessus à droite).`,
    );
  }
  if (total > 0 && offGrid / total > 0.1) {
    remarks.push(
      `${Math.round((offGrid / total) * 100)} % des notes tombent loin de la grille (jeu enregistré librement ?) : rythme approximatif.`,
    );
  }

  const lastEnd = Math.max(...[...hands.right, ...hands.left].map((note) => note.end));
  const pickup = Math.max(0, Math.min(measureUnits - 1, Math.round(options.pickup ?? 0)));
  const fullMeasures = Math.max(1, Math.ceil((lastEnd - pickup) / measureUnits));
  const measures = fullMeasures + (pickup ? 1 : 0);
  const length = pickup + fullMeasures * measureUnits;
  remarks.push(
    pickup
      ? `Levée ${/^\d/.test(sixteenthsName(pickup)) ? 'de' : "d'une"} ${sixteenthsName(pickup)} (réglée à la main) : première mesure incomplète, numérotée 0. Si les barres se décalent plus loin, c'est souvent une fin de reprise incomplète (1re fois), jouée telle quelle dans le MIDI.`
      : 'Pas de levée : la première note tombe sur le premier temps. Si le morceau commence par une levée, la régler (le MIDI ne le dit pas).',
  );
  let shortened = 0;
  const voices: Record<Hand, VoiceEvent[]> = { right: [], left: [] };
  for (const hand of ['right', 'left'] as const) {
    const result = singleVoice(hands[hand], length);
    voices[hand] = result.events;
    shortened += result.shortened;
  }
  if (shortened > 0) {
    remarks.push(
      `${shortened} note${shortened > 1 ? 's' : ''} tenue${shortened > 1 ? 's' : ''} raccourcie${shortened > 1 ? 's' : ''} : une seule voix par main (une note tenue s'arrête quand la même main rejoue).`,
    );
  }
  remarks.push('Ni nuances, ni doigtés, ni liaisons, ni pédale : le MIDI ne les donne pas sous forme de notation.');

  const title = titleOf(file.tracks, fileName);
  const { xml } = writePianoScore({
    title,
    software: 'pianoApp (conversion MIDI)',
    beats,
    beatType,
    fifths,
    minor,
    bpm,
    showTempo: !!firstTempo,
    unitsPerQuarter: UNITS_PER_QUARTER,
    right: voices.right,
    left: voices.left,
    pickup,
  });
  const quality = rateConversion({
    offGridPercent: total ? Math.round((offGrid / total) * 100) : 0,
    shortenedPercent: total ? Math.round((shortened / total) * 100) : 0,
    handsByTrack: tracks.length === 2,
    // Moins de deux noires par mesure (1/4, 2/8…) : presque toujours un fichier mal renseigné. 3/8 reste plausible.
    timeSignature: chosen ? 'choisie' : !timeUsable ? 'absente' : measureUnits < 6 ? 'suspecte' : 'lue',
    timeChangesIgnored,
    keyFound: !!key,
  });
  return {
    xml,
    title,
    measures,
    remarks,
    measureUnits,
    preview: previewOf(voices, pickup, measureUnits),
    quality,
    fileTime,
    time: { beats, beatType },
    meterSuggestions: suggestMeters(hands.right, hands.left),
  };
}

/**
 * Réduit les notes d'une main à une seule voix d'accords : les notes qui commencent ensemble forment un accord, qui
 * dure jusqu'à la fin de sa note la plus longue sans dépasser l'accord suivant. Les trous deviennent des silences.
 */
function singleVoice(notes: GridNote[], length: number): { events: VoiceEvent[]; shortened: number } {
  const byStart = new Map<number, GridNote[]>();
  for (const note of notes) byStart.set(note.start, [...(byStart.get(note.start) ?? []), note]);
  const starts = [...byStart.keys()].sort((a, b) => a - b);
  const events: VoiceEvent[] = [];
  let shortened = 0;
  let time = 0;
  starts.forEach((start, index) => {
    const group = byStart.get(start)!;
    const next = starts[index + 1] ?? length;
    const end = Math.min(next, Math.max(...group.map((note) => note.end)));
    shortened += group.filter((note) => note.end > end).length;
    if (start > time) events.push({ start: time, end: start, pitches: [] });
    events.push({ start, end, pitches: [...new Set(group.map((note) => note.midi))].sort((a, b) => a - b) });
    time = end;
  });
  if (time < length) events.push({ start: time, end: length, pitches: [] });
  return { events, shortened };
}

/** Trois premières mesures (levée comprise) de la main droite, ou de la gauche si la droite ne joue pas encore. */
function previewOf(voices: Record<Hand, VoiceEvent[]>, pickup: number, measureUnits: number): string {
  const end = pickup + (pickup ? 2 : 3) * measureUnits;
  const played = (hand: Hand) => voices[hand].filter((event) => event.pitches.length > 0 && event.start < end);
  const events = played('right').length ? played('right') : played('left');
  const barOf = (time: number) => (time < pickup ? 0 : Math.floor((time - pickup) / measureUnits) + (pickup ? 1 : 0));
  const bars: string[][] = [];
  for (const event of events) {
    const name = [...event.pitches].sort((a, b) => a - b).map(frenchNoteName).join('+');
    (bars[barOf(event.start)] ??= []).push(name);
  }
  return [...bars].map((bar) => (bar ?? ['—']).join(' ')).join(' | ') + ' …';
}

/**
 * Noms de piste d'en-tête posés par les logiciels, qui ne sont pas un titre : « control track » (LilyPond, donc tous
 * les fichiers du Mutopia Project), « Track 1 », « Untitled », « Sequence », « Tempo Track »…
 */
const GENERIC_NAME = /^(control track|tempo track|conductor|track\s*\d*|untitled.*|sequence.*|piano|midi.*|\d+)$/i;

/** Titre : nom de la piste d'en-tête (format 0, ou piste sans notes du format 1), sinon nom du fichier. */
function titleOf(tracks: { name: string; notes: unknown[] }[], fileName: string): string {
  const header = tracks[0];
  const fromFile = fileName.replace(/\.[^.]+$/, '');
  const name = header?.name.trim();
  if (name && !GENERIC_NAME.test(name) && (tracks.length === 1 || header.notes.length === 0)) return name;
  return fromFile;
}
