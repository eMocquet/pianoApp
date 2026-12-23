import { MidiFileError, parseMidiFile, type MidiFileNote } from './midi-file';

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
}

/** Grille de quantification : la double croche (4 unités par noire). La division MusicXML vaut donc 4. */
const UNITS_PER_QUARTER = 4;
/** Valeurs de notes écrites, en doubles croches, de la plus longue à la plus courte (pointées comprises). */
const VALUES: { units: number; type: string; dot: boolean }[] = [
  { units: 16, type: 'whole', dot: false },
  { units: 12, type: 'half', dot: true },
  { units: 8, type: 'half', dot: false },
  { units: 6, type: 'quarter', dot: true },
  { units: 4, type: 'quarter', dot: false },
  { units: 3, type: 'eighth', dot: true },
  { units: 2, type: 'eighth', dot: false },
  { units: 1, type: '16th', dot: false },
];
const MIDDLE_C = 60;
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const KEY_NAMES_MAJOR = ['do♭', 'sol♭', 'ré♭', 'la♭', 'mi♭', 'si♭', 'fa', 'do', 'sol', 'ré', 'la', 'mi', 'si', 'fa♯', 'do♯'];
const KEY_NAMES_MINOR = ['la♭', 'mi♭', 'si♭', 'fa', 'do', 'sol', 'ré', 'la', 'mi', 'si', 'fa♯', 'do♯', 'sol♯', 'ré♯', 'la♯'];

interface GridNote {
  midi: number;
  start: number;
  end: number;
}

/** Un accord (ou un silence si `pitches` est vide) de la voix unique d'une main, en unités de la grille. */
interface VoiceEvent {
  start: number;
  end: number;
  pitches: number[];
}

type Hand = 'right' | 'left';

export function midiToMusicXml(data: ArrayBuffer | Uint8Array, fileName: string): MidiConversion {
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
  const measureUnits = (beats * UNITS_PER_QUARTER * 4) / beatType;
  // Temps : la noire, ou la noire pointée en mesure composée (6/8, 9/8, 12/8).
  const compound = beatType === 8 && beats % 3 === 0 && beats > 3;
  const beatUnits = compound ? 6 : (UNITS_PER_QUARTER * 4) / beatType;

  // Armure.
  const key = file.keySignatures[0];
  const fifths = Math.max(-7, Math.min(7, key?.fifths ?? 0));
  const minor = key?.minor ?? false;
  const keyName = `${(minor ? KEY_NAMES_MINOR : KEY_NAMES_MAJOR)[fifths + 7]} ${minor ? 'mineur' : 'majeur'}`;
  remarks.push(key ? `Armure de ${keyName} lue dans le fichier.` : 'Armure absente du fichier : do majeur par défaut (altérations écrites note par note).');
  const names = fifths < 0 ? FLAT_NAMES : SHARP_NAMES;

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
  const measures = Math.max(1, Math.ceil(lastEnd / measureUnits));
  const length = measures * measureUnits;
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
  const pitch = (midi: number) => {
    const name = names[midi % 12];
    const octave = Math.floor(midi / 12) - 1;
    const alter = name.length > 1 ? (name[1] === '#' ? 1 : -1) : 0;
    return `<pitch><step>${name[0]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
  };

  const parts: string[] = [];
  for (let index = 0; index < measures; index++) {
    const from = index * measureUnits;
    const to = from + measureUnits;
    let body = '';
    if (index === 0) {
      body +=
        '<attributes><divisions>4</divisions>' +
        `<key><fifths>${fifths}</fifths><mode>${minor ? 'minor' : 'major'}</mode></key>` +
        `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>` +
        '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef>' +
        '<clef number="2"><sign>F</sign><line>4</line></clef></attributes>';
      body += firstTempo
        ? '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>' +
          `<per-minute>${bpm}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${bpm}"/></direction>`
        : `<sound tempo="${bpm}"/>`;
    }
    body += measureVoice(voices.right, from, to, beatUnits, { voice: 1, staff: 1 }, pitch);
    body += `<backup><duration>${measureUnits}</duration></backup>`;
    body += measureVoice(voices.left, from, to, beatUnits, { voice: 5, staff: 2 }, pitch);
    parts.push(`<measure number="${index + 1}">${body}</measure>`);
  }

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    '<score-partwise version="4.0">' +
    `<work><work-title>${escapeXml(title)}</work-title></work>` +
    '<identification><encoding><software>pianoApp (conversion MIDI)</software></encoding></identification>' +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>' +
    `<part id="P1">${parts.join('\n')}</part></score-partwise>\n`;
  return { xml, title, measures, remarks };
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

/** Une voix sur une mesure : événements coupés à la barre (notes liées), durées écrites en valeurs de notes. */
function measureVoice(
  events: VoiceEvent[],
  from: number,
  to: number,
  beatUnits: number,
  where: { voice: number; staff: number },
  pitch: (midi: number) => string,
): string {
  const inMeasure = events.filter((event) => event.end > from && event.start < to);
  const tail = `<voice>${where.voice}</voice>`;
  const staff = `<staff>${where.staff}</staff>`;
  if (inMeasure.every((event) => event.pitches.length === 0)) {
    return `<note><rest measure="yes"/><duration>${to - from}</duration>${tail}${staff}</note>`;
  }
  let xml = '';
  for (const event of inMeasure) {
    const start = Math.max(event.start, from);
    const end = Math.min(event.end, to);
    const pieces = writtenValues(start - from, end - start, beatUnits);
    pieces.forEach((value, index) => {
      const tiedFromBefore = event.pitches.length > 0 && (index > 0 || event.start < from);
      const tiedToAfter = event.pitches.length > 0 && (index < pieces.length - 1 || event.end > to);
      const ties = (tiedFromBefore ? '<tie type="stop"/>' : '') + (tiedToAfter ? '<tie type="start"/>' : '');
      const tied = (tiedFromBefore ? '<tied type="stop"/>' : '') + (tiedToAfter ? '<tied type="start"/>' : '');
      const notations = tied ? `<notations>${tied}</notations>` : '';
      const type = `<type>${value.type}</type>${value.dot ? '<dot/>' : ''}`;
      if (event.pitches.length === 0) {
        xml += `<note><rest/><duration>${value.units}</duration>${tail}${type}${staff}</note>`;
        return;
      }
      event.pitches.forEach((midi, rank) => {
        xml +=
          `<note>${rank > 0 ? '<chord/>' : ''}${pitch(midi)}<duration>${value.units}</duration>${ties}` +
          `${tail}${type}${staff}${notations}</note>`;
      });
    });
  }
  return xml;
}

/**
 * Découpe une durée en valeurs de notes liées, en partant de la position `position` dans la mesure : la plus longue
 * valeur qui tient et qui tombe sur une subdivision du temps (une blanche ne commence pas sur une croche faible).
 */
function writtenValues(position: number, units: number, beatUnits: number): (typeof VALUES)[number][] {
  const pieces: (typeof VALUES)[number][] = [];
  while (units > 0) {
    const value =
      VALUES.find((candidate) => candidate.units <= units && position % Math.min(candidate.units, beatUnits) === 0) ??
      VALUES[VALUES.length - 1];
    pieces.push(value);
    position += value.units;
    units -= value.units;
  }
  return pieces;
}

/** Titre : nom de la piste d'en-tête (format 0, ou piste sans notes du format 1), sinon nom du fichier. */
function titleOf(tracks: { name: string; notes: unknown[] }[], fileName: string): string {
  const header = tracks[0];
  const fromFile = fileName.replace(/\.[^.]+$/, '');
  if (header?.name && (tracks.length === 1 || header.notes.length === 0)) return header.name;
  return fromFile;
}

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
