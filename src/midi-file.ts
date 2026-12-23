/**
 * Lecture d'un fichier MIDI standard (.mid, formats 0 et 1) : notes de chaque piste et indications de mesure,
 * d'armure et de tempo. Rien d'autre n'est gardé (contrôleurs, pédale, changements de programme).
 */

export interface MidiFileNote {
  midi: number;
  /** Début et fin en tics (unité du fichier, `ticksPerQuarter` par noire). */
  start: number;
  end: number;
  velocity: number;
  channel: number;
}

export interface MidiFileTrack {
  name: string;
  notes: MidiFileNote[];
}

export interface MidiFile {
  format: number;
  ticksPerQuarter: number;
  tracks: MidiFileTrack[];
  timeSignatures: { tick: number; beats: number; beatType: number }[];
  /** Armure : nombre de dièses (positif) ou de bémols (négatif), et mode mineur. */
  keySignatures: { tick: number; fifths: number; minor: boolean }[];
  tempos: { tick: number; bpm: number }[];
}

export class MidiFileError extends Error {}

class Reader {
  position = 0;
  constructor(private readonly bytes: Uint8Array) {}

  get done(): boolean {
    return this.position >= this.bytes.length;
  }

  byte(): number {
    if (this.position >= this.bytes.length) throw new MidiFileError('fichier MIDI tronqué');
    return this.bytes[this.position++];
  }

  uint(length: number): number {
    let value = 0;
    for (let i = 0; i < length; i++) value = value * 256 + this.byte();
    return value;
  }

  /** Nombre de longueur variable (7 bits par octet, bit de poids fort = suite). */
  varUint(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.byte();
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
    throw new MidiFileError('nombre de longueur variable invalide');
  }

  text(length: number): string {
    const slice = this.bytes.subarray(this.position, this.position + length);
    this.position += length;
    // Les noms de piste sont souvent en Latin-1 : décodés en UTF-8 seulement s'ils en sont.
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(slice);
    } catch {
      return new TextDecoder('latin1').decode(slice);
    }
  }

  skip(length: number): void {
    this.position += length;
  }

  sub(length: number): Reader {
    if (this.position + length > this.bytes.length) throw new MidiFileError('fichier MIDI tronqué');
    const reader = new Reader(this.bytes.subarray(this.position, this.position + length));
    this.position += length;
    return reader;
  }
}

export function parseMidiFile(data: ArrayBuffer | Uint8Array): MidiFile {
  const reader = new Reader(data instanceof Uint8Array ? data : new Uint8Array(data));
  if (reader.text(4) !== 'MThd') throw new MidiFileError("ce n'est pas un fichier MIDI (en-tête MThd absent)");
  const header = reader.sub(reader.uint(4));
  const format = header.uint(2);
  const trackCount = header.uint(2);
  const division = header.uint(2);
  if (division & 0x8000) throw new MidiFileError('fichier MIDI en temps SMPTE, non géré');
  if (format > 2) throw new MidiFileError(`format MIDI ${format} inconnu`);

  const file: MidiFile = {
    format,
    ticksPerQuarter: division,
    tracks: [],
    timeSignatures: [],
    keySignatures: [],
    tempos: [],
  };
  for (let index = 0; index < trackCount && !reader.done; index++) {
    const id = reader.text(4);
    const chunk = reader.sub(reader.uint(4));
    if (id === 'MTrk') file.tracks.push(readTrack(chunk, file));
  }
  if (file.tracks.length === 0) throw new MidiFileError('aucune piste dans le fichier MIDI');
  const byTick = (a: { tick: number }, b: { tick: number }) => a.tick - b.tick;
  file.timeSignatures.sort(byTick);
  file.keySignatures.sort(byTick);
  file.tempos.sort(byTick);
  return file;
}

function readTrack(reader: Reader, file: MidiFile): MidiFileTrack {
  const track: MidiFileTrack = { name: '', notes: [] };
  /** Notes enfoncées pas encore relâchées, par canal et hauteur (une pile : la même note peut être redoublée). */
  const open = new Map<number, { start: number; velocity: number }[]>();
  let tick = 0;
  let status = 0;

  const noteOff = (channel: number, midi: number) => {
    const started = open.get(channel * 128 + midi)?.shift();
    if (started) track.notes.push({ midi, start: started.start, end: tick, velocity: started.velocity, channel });
  };

  while (!reader.done) {
    tick += reader.varUint();
    const byte = reader.byte();
    if (byte === 0xff) {
      const type = reader.byte();
      const length = reader.varUint();
      if (type === 0x03 && !track.name) track.name = reader.text(length).trim();
      else if (type === 0x51 && length === 3) file.tempos.push({ tick, bpm: 60_000_000 / reader.uint(3) });
      else if (type === 0x58 && length >= 2) {
        const beats = reader.byte();
        const beatType = 2 ** reader.byte();
        reader.skip(length - 2);
        file.timeSignatures.push({ tick, beats, beatType });
      } else if (type === 0x59 && length === 2) {
        const fifths = (reader.byte() << 24) >> 24; // octet signé
        file.keySignatures.push({ tick, fifths, minor: reader.byte() === 1 });
      } else if (type === 0x2f) break;
      else reader.skip(length);
      continue;
    }
    if (byte === 0xf0 || byte === 0xf7) {
      reader.skip(reader.varUint());
      continue;
    }
    if (byte & 0x80) status = byte;
    else if (!status) throw new MidiFileError('message MIDI sans statut');
    else reader.position--; // statut courant (running status) : l'octet lu est déjà une donnée
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    if (kind === 0x90 || kind === 0x80) {
      const midi = reader.byte();
      const velocity = reader.byte();
      if (kind === 0x90 && velocity > 0) {
        const key = channel * 128 + midi;
        open.set(key, [...(open.get(key) ?? []), { start: tick, velocity }]);
      } else {
        noteOff(channel, midi);
      }
    } else if (kind === 0xc0 || kind === 0xd0) {
      reader.skip(1);
    } else {
      reader.skip(2); // 0xA0, 0xB0, 0xE0
    }
  }
  // Notes jamais relâchées : terminées à la fin de la piste.
  for (const [key, starts] of open) {
    for (const started of starts) {
      track.notes.push({ midi: key % 128, start: started.start, end: tick, velocity: started.velocity, channel: Math.floor(key / 128) });
    }
  }
  track.notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  return track;
}
