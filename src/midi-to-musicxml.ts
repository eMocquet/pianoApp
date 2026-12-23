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
}

export interface MidiConversionOptions {
  /** Levée, en doubles croches : le morceau commence par une mesure incomplète de cette durée (0 : pas de levée). */
  pickup?: number;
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

interface GridNote {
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
  const beats = timeUsable ? firstTime.beats : 4;
  const beatType = timeUsable ? firstTime.beatType : 4;
  remarks.push(timeUsable ? `Mesure ${beats}/${beatType} lue dans le fichier.` : 'Mesure absente du fichier : 4/4 par défaut.');
  if (file.timeSignatures.some((time) => time.beats !== beats || time.beatType !== beatType)) {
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
  return { xml, title, measures, remarks, measureUnits, preview: previewOf(voices, pickup, measureUnits) };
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
