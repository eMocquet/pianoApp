/**
 * Écriture d'une partition de piano en MusicXML (deux portées, une ou deux voix par main), commune à la conversion
 * MIDI et à la saisie au piano. Le temps est compté en unités entières (`unitsPerQuarter` par noire).
 */

import { clefChanges, type Clef, type ClefChange } from './clefs';

/** Un accord (ou un silence si `pitches` est vide) d'une main, de `start` à `end` (en unités). */
export interface VoiceEvent {
  start: number;
  end: number;
  pitches: number[];
  /** Hauteurs écrites avec l'autre orthographe que celle de l'armure (ré♭ au lieu de do♯, ou l'inverse). */
  flip?: number[];
}

export interface TempoChange {
  at: number;
  bpm: number;
  show: boolean;
}

export interface PianoScore {
  title: string;
  composer?: string;
  /** Logiciel noté dans le fichier (identification). */
  software: string;
  beats: number;
  beatType: number;
  /** Armure : dièses (positif) ou bémols (négatif). */
  fifths: number;
  minor: boolean;
  bpm: number;
  /** Indication de métronome écrite (sinon le tempo ne sert qu'à la lecture). */
  showTempo: boolean;
  /** Changements de tempo en cours de morceau, dans l'ordre (`at` en unités) ; `show` : indication écrite. */
  tempoChanges?: TempoChange[];
  unitsPerQuarter: number;
  right: VoiceEvent[];
  left: VoiceEvent[];
  /**
   * Deuxième voix de chaque main (hampes en bas), pour les notes tenues pendant que la même main en joue d'autres ;
   * écrite seulement dans les mesures où elle a des notes, la première voix a alors ses hampes en haut.
   */
  right2?: VoiceEvent[];
  left2?: VoiceEvent[];
  /** Longueur minimale (en unités) : une mesure vide de plus pour la saisie, par exemple. */
  minLength?: number;
  /**
   * Levée (anacrouse), en unités : la partition commence par une mesure incomplète de cette durée, numérotée 0, et
   * les barres suivantes sont décalées d'autant. 0 ou absent : pas de levée.
   */
  pickup?: number;
  /**
   * Temps en triolet de chaque main : début du temps → plus petite valeur (un tiers ou un sixième de noire), en
   * unités. Les notes de ces temps commencent et finissent sur ce découpage ; `unitsPerQuarter` vaut alors 12.
   */
  tuplets?: { right: Map<number, number>; left: Map<number, number> };
  /** Clés choisies d'après les notes (changements en cours de morceau) ; sinon sol à droite et fa à gauche partout. */
  autoClefs?: boolean;
}

/** Valeurs de notes écrites, en noires, de la plus longue à la plus courte (pointées comprises). */
const VALUES: { quarters: number; type: string; dot: boolean }[] = [
  { quarters: 4, type: 'whole', dot: false },
  { quarters: 3, type: 'half', dot: true },
  { quarters: 2, type: 'half', dot: false },
  { quarters: 1.5, type: 'quarter', dot: true },
  { quarters: 1, type: 'quarter', dot: false },
  { quarters: 0.75, type: 'eighth', dot: true },
  { quarters: 0.5, type: 'eighth', dot: false },
  { quarters: 0.375, type: '16th', dot: true },
  { quarters: 0.25, type: '16th', dot: false },
  { quarters: 0.125, type: '32nd', dot: false },
];

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export function measureUnitsOf(beats: number, beatType: number, unitsPerQuarter: number): number {
  return (beats * unitsPerQuarter * 4) / beatType;
}

/** Hauteur MusicXML d'une note : dièses ou bémols selon l'armure, ou l'inverse si l'orthographe est retournée. */
export function spell(midi: number, fifths: number, flipped = false): { step: string; alter: number; octave: number } {
  const flats = fifths < 0 !== flipped;
  const name = (flats ? FLAT_NAMES : SHARP_NAMES)[midi % 12];
  return {
    step: name[0],
    alter: name.length > 1 ? (name[1] === '#' ? 1 : -1) : 0,
    octave: Math.floor(midi / 12) - 1,
  };
}

/** `clefChanges` : clés écrites autres que sol à droite et fa à gauche au début (0 sans `autoClefs`). */
export function writePianoScore(score: PianoScore): { xml: string; measures: number; clefChanges: number } {
  const { unitsPerQuarter: upq, beats, beatType } = score;
  const measureUnits = measureUnitsOf(beats, beatType, upq);
  // Temps : la noire, ou la noire pointée en mesure composée (6/8, 9/8, 12/8).
  const compound = beatType === 8 && beats % 3 === 0 && beats > 3;
  const beatUnits = compound ? (3 * upq) / 2 : (upq * 4) / beatType;
  const values = VALUES.map((value) => ({ ...value, units: value.quarters * upq })).filter((value) =>
    Number.isInteger(value.units),
  );
  const all = [...score.right, ...score.left, ...(score.right2 ?? []), ...(score.left2 ?? [])];
  const length = Math.max(score.minLength ?? 0, ...all.map((event) => event.end), 1);
  const pickup = score.pickup && score.pickup > 0 && score.pickup < measureUnits ? score.pickup : 0;
  // Bornes des mesures : la levée d'abord (si elle existe), puis des mesures entières.
  const bounds: { from: number; to: number }[] = pickup ? [{ from: 0, to: pickup }] : [];
  for (let from = pickup; from < length || bounds.length === 0; from += measureUnits) {
    bounds.push({ from, to: from + measureUnits });
  }
  const measures = bounds.length;
  const total = bounds[bounds.length - 1].to;
  const right = complete(score.right, total);
  const left = complete(score.left, total);
  const right2 = complete(score.right2 ?? [], total);
  const left2 = complete(score.left2 ?? [], total);
  // Clés : la première de chaque portée est écrite avec l'armure, les autres là où elles changent.
  const barlines = new Set(bounds.map(({ from }) => from));
  const clefsOf = (first: VoiceEvent[], second: VoiceEvent[], home: Clef): { start: Clef; changes: ClefChange[] } => {
    const changes = score.autoClefs ? clefChanges(first, second, home, (time) => barlines.has(time)) : [];
    return changes[0]?.at === 0 ? { start: changes[0].clef, changes: changes.slice(1) } : { start: home, changes };
  };
  const rightClefs = clefsOf(right, right2, 'G');
  const leftClefs = clefsOf(left, left2, 'F');
  const sounding = (events: VoiceEvent[], from: number, to: number) =>
    events.some((event) => event.pitches.length > 0 && event.end > from && event.start < to);

  const pitch = (midi: number, event: VoiceEvent) => {
    const { step, alter, octave } = spell(midi, score.fifths, event.flip?.includes(midi));
    return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
  };

  /** Découpe une durée en valeurs liées, chacune sur une subdivision du temps (une blanche ne part pas d'une croche faible). */
  const written = (position: number, units: number) => {
    const pieces: typeof values = [];
    while (units > 0) {
      const value =
        values.find((candidate) => candidate.units <= units && position % Math.min(candidate.units, beatUnits) === 0) ??
        values[values.length - 1];
      pieces.push(value);
      position += value.units;
      units -= value.units;
    }
    return pieces;
  };

  /** Une main sur une mesure : événements coupés à la barre (notes liées), durées écrites en valeurs de notes. */
  const voice = (
    events: VoiceEvent[],
    from: number,
    to: number,
    where: { voice: number; staff: number; stem?: 'up' | 'down'; tuplets?: Map<number, number>; clefs?: ClefChange[] },
    /** Position dans la mesure du début de la portion (la levée occupe la fin d'une mesure). */
    phase: number,
  ) => {
    const inMeasure = events.filter((event) => event.end > from && event.start < to);
    const tail = `<voice>${where.voice}</voice>`;
    const staff = `${where.stem ? `<stem>${where.stem}</stem>` : ''}<staff>${where.staff}</staff>`;
    if (inMeasure.every((event) => event.pitches.length === 0)) {
      return `<note><rest measure="yes"/><duration>${to - from}</duration>${tail}${staff}</note>`;
    }
    // Temps où cette voix a vraiment un triolet : l'autre voix de la main peut jouer des croches ordinaires contre lui.
    const tuplets = [...(where.tuplets ?? [])]
      .filter(([beat]) => beat < to && beat + upq > from)
      .flatMap(([beat, step]) => {
        const places = inMeasure
          .flatMap((event) => [event.start - beat, event.end - beat])
          .filter((place) => place > 0 && place < upq);
        if (places.every((place) => place % (upq / 4) === 0)) return [];
        return [{ from: beat, to: beat + upq, step: places.every((place) => place % (upq / 3) === 0) ? upq / 3 : step }];
      })
      .sort((a, b) => a.from - b.from);
    let xml = '';
    for (const event of inMeasure) {
      const clef = event.start > from && where.clefs?.find((change) => change.at === event.start);
      if (clef) xml += `<attributes>${clefMark(where.staff, clef.clef)}</attributes>`;
      const start = Math.max(event.start, from);
      const end = Math.min(event.end, to);
      const pieces: Piece[] = [];
      let time = start;
      for (const beat of tuplets) {
        if (beat.to <= time || beat.from >= end) continue;
        if (beat.from > time) pieces.push(...written(time - from + phase, beat.from - time));
        const inner = Math.max(time, beat.from);
        time = Math.min(end, beat.to);
        pieces.push(...tupletPieces(inner - beat.from, time - inner, beat.step, upq));
      }
      if (time < end) pieces.push(...written(time - from + phase, end - time));
      pieces.forEach((value, index) => {
        const type = `<type>${value.type}</type>${value.dot ? '<dot/>' : ''}${value.ratio ?? ''}`;
        const bracket = value.bracket ? `<tuplet type="${value.bracket}"/>` : '';
        if (event.pitches.length === 0) {
          const notations = bracket ? `<notations>${bracket}</notations>` : '';
          xml += `<note><rest/><duration>${value.units}</duration>${tail}${type}<staff>${where.staff}</staff>${notations}</note>`;
          return;
        }
        const fromBefore = index > 0 || event.start < from;
        const toAfter = index < pieces.length - 1 || event.end > to;
        const ties = (fromBefore ? '<tie type="stop"/>' : '') + (toAfter ? '<tie type="start"/>' : '');
        const tied = (fromBefore ? '<tied type="stop"/>' : '') + (toAfter ? '<tied type="start"/>' : '');
        event.pitches.forEach((midi, rank) => {
          const marks = tied + (rank === 0 ? bracket : '');
          const notations = marks ? `<notations>${marks}</notations>` : '';
          xml +=
            `<note>${rank > 0 ? '<chord/>' : ''}${pitch(midi, event)}<duration>${value.units}</duration>${ties}` +
            `${tail}${type}${staff}${notations}</note>`;
        });
      });
    }
    return xml;
  };

  const parts: string[] = [];
  bounds.forEach(({ from, to }, index) => {
    const phase = measureUnits - (to - from);
    let body = '';
    if (index === 0) {
      body +=
        `<attributes><divisions>${upq}</divisions>` +
        `<key><fifths>${score.fifths}</fifths><mode>${score.minor ? 'minor' : 'major'}</mode></key>` +
        `<time><beats>${beats}</beats><beat-type>${beatType}</beat-type></time>` +
        `<staves>2</staves>${clefMark(1, rightClefs.start)}${clefMark(2, leftClefs.start)}</attributes>`;
      body += tempoMark({ at: from, bpm: score.bpm, show: score.showTempo }, 0);
    }
    const atBarline = [rightClefs, leftClefs].flatMap(({ changes }, hand) =>
      changes.filter((change) => change.at === from).map((change) => clefMark(hand + 1, change.clef)),
    );
    if (atBarline.length) body += `<attributes>${atBarline.join('')}</attributes>`;
    for (const change of score.tempoChanges ?? []) {
      if (change.at >= from && change.at < to) body += tempoMark(change, change.at - from);
    }
    // Chaque main : sa première voix, puis la deuxième si elle a des notes dans la mesure (hampes opposées).
    const hand = (first: VoiceEvent[], second: VoiceEvent[], staff: number, voiceNumber: number, clefs: ClefChange[], tuplets?: Map<number, number>) => {
      const two = sounding(second, from, to);
      let xml = voice(first, from, to, { voice: voiceNumber, staff, stem: two ? 'up' : undefined, tuplets, clefs }, phase);
      if (two) {
        xml += `<backup><duration>${to - from}</duration></backup>`;
        xml += voice(second, from, to, { voice: voiceNumber + 1, staff, stem: 'down', tuplets }, phase);
      }
      return xml;
    };
    body += hand(right, right2, 1, 1, rightClefs.changes, score.tuplets?.right);
    body += `<backup><duration>${to - from}</duration></backup>`;
    body += hand(left, left2, 2, 5, leftClefs.changes, score.tuplets?.left);
    const number = pickup ? index : index + 1;
    parts.push(`<measure number="${number}"${pickup && index === 0 ? ' implicit="yes"' : ''}>${body}</measure>`);
  });

  const composer = score.composer ? `<creator type="composer">${escapeXml(score.composer)}</creator>` : '';
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n' +
    '<score-partwise version="4.0">' +
    `<work><work-title>${escapeXml(score.title)}</work-title></work>` +
    `<identification>${composer}<encoding><software>${escapeXml(score.software)}</software></encoding></identification>` +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>' +
    `<part id="P1">${parts.join('\n')}</part></score-partwise>\n`;
  const clefCount = rightClefs.changes.length + leftClefs.changes.length + (rightClefs.start === 'G' ? 0 : 1) + (leftClefs.start === 'F' ? 0 : 1);
  return { xml, measures, clefChanges: clefCount };
}

const clefMark = (staff: number, clef: Clef) =>
  `<clef number="${staff}"><sign>${clef}</sign><line>${clef === 'G' ? 2 : 4}</line></clef>`;

/** Tempo à `offset` unités du début de la mesure : indication de métronome, ou simple consigne de lecture. */
function tempoMark({ bpm, show }: TempoChange, offset: number): string {
  const place = offset ? `<offset>${offset}</offset>` : '';
  const sound = place ? `<sound tempo="${bpm}">${place}</sound>` : `<sound tempo="${bpm}"/>`;
  if (!show) return sound;
  return (
    '<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>' +
    `<per-minute>${bpm}</per-minute></metronome></direction-type>${place}<staff>1</staff>${sound}</direction>`
  );
}

/** Une valeur écrite ; dans un triolet, son rapport de durée et le début ou la fin du crochet. */
interface Piece {
  type: string;
  dot: boolean;
  units: number;
  ratio?: string;
  bracket?: 'start' | 'stop';
}

/** Valeurs écrites dans un temps en triolet, de `position` (depuis le début du temps) pour `units`. */
function tupletPieces(position: number, units: number, step: number, beatUnits: number): Piece[] {
  const third = beatUnits / 3;
  const ratio = step < third ? [6, 4] : [3, 2];
  const pieces: Piece[] = [];
  while (units > 0) {
    // Noire, croche ou double croche de triolet, la plus longue qui tient ; une croche ne part pas d'un sixième.
    const [size, type] = (
      [[2 * third, 'quarter'], [third, 'eighth'], [third / 2, '16th']] as [number, string][]
    ).find(([candidate]) => candidate <= units && position % Math.min(candidate, third) === 0)!;
    pieces.push({
      type,
      dot: false,
      units: size,
      ratio: `<time-modification><actual-notes>${ratio[0]}</actual-notes><normal-notes>${ratio[1]}</normal-notes></time-modification>`,
      bracket: position === 0 ? 'start' : position + size === beatUnits ? 'stop' : undefined,
    });
    position += size;
    units -= size;
  }
  return pieces;
}

/** Comble de silences les trous d'une main, jusqu'à `total`. */
function complete(events: VoiceEvent[], total: number): VoiceEvent[] {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const result: VoiceEvent[] = [];
  let time = 0;
  for (const event of sorted) {
    if (event.start > time) result.push({ start: time, end: event.start, pitches: [] });
    result.push(event);
    time = Math.max(time, event.end);
  }
  if (time < total) result.push({ start: time, end: total, pitches: [] });
  return result;
}

function escapeXml(text: string): string {
  return text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
