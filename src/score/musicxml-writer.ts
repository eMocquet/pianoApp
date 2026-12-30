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
  /** Hauteurs jouées en arpège, du grave à l'aigu (signe écrit à partir de deux). */
  rolled?: number[];
}

export interface TempoChange {
  at: number;
  bpm: number;
  show: boolean;
}

/** Portion en triolet, sextolet ou quintolet (3, 6 ou 5 fois `step`) d'une noire, d'une croche ou d'une double croche. */
export interface Tuplet {
  from: number;
  to: number;
  step: number;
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
  /** Portions en triolet ou quintolet de chaque main : les notes y commencent et finissent sur leur découpage. */
  tuplets?: { right: Tuplet[]; left: Tuplet[] };
  /** Clés choisies d'après les notes (changements en cours de morceau) ; sinon sol à droite et fa à gauche partout. */
  autoClefs?: boolean;
  /** Altérations étrangères à l'armure choisies d'après la tonalité (do♯ en ré mineur), voir `sharpsInFlatKey`. */
  autoSpelling?: boolean;
}

/**
 * Valeurs de notes écrites, en noires, de la plus longue à la plus courte (pointées comprises). `within` : portion (en
 * noires) dont une valeur pointée rapide ne sort pas ; elle en part, ou finit avec elle.
 */
const VALUES: { quarters: number; type: string; dot: boolean; within?: number }[] = [
  { quarters: 4, type: 'whole', dot: false },
  { quarters: 3, type: 'half', dot: true },
  { quarters: 2, type: 'half', dot: false },
  { quarters: 1.5, type: 'quarter', dot: true },
  { quarters: 1, type: 'quarter', dot: false },
  { quarters: 0.75, type: 'eighth', dot: true },
  { quarters: 0.5, type: 'eighth', dot: false },
  { quarters: 0.375, type: '16th', dot: true, within: 0.5 },
  { quarters: 0.25, type: '16th', dot: false },
  { quarters: 0.1875, type: '32nd', dot: true, within: 0.25 },
  { quarters: 0.125, type: '32nd', dot: false },
  { quarters: 0.0625, type: '64th', dot: false },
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

/** Rang de chaque touche noire, écrite avec un dièse, dans l'ordre des quintes (do = 0). */
const SHARP_FIFTHS = [[6, 6], [1, 7], [8, 8], [3, 9], [10, 10]];

/**
 * Touches noires (0 à 11) écrites avec un dièse malgré une armure en bémols : celles qui restent proches de la
 * tonalité dans l'ordre des quintes, dont la sensible du ton mineur (do♯ et non ré♭ en ré mineur). Les autres armures
 * gardent leurs dièses : sans armure, un fichier est souvent dans un autre ton, qu'on ne connaît pas.
 */
export function sharpsInFlatKey(fifths: number, minor: boolean): Set<number> {
  if (fifths >= 0) return new Set();
  const highest = fifths + (minor ? 9 : 8);
  return new Set(SHARP_FIFTHS.filter(([, rank]) => rank <= highest).map(([key]) => key));
}

/**
 * `clefChanges` : clés écrites autres que sol à droite et fa à gauche au début (0 sans `autoClefs`) ; `respelled` :
 * notes écrites avec l'autre orthographe que celle de l'armure (`autoSpelling`) ; `compoundValues` : valeurs de
 * notes écrites d'après le temps ternaire (6/8, 9/8, 12/8) ; `beams` : groupes de notes reliées par une barre.
 */
export function writePianoScore(score: PianoScore): {
  xml: string;
  measures: number;
  clefChanges: number;
  respelled: number;
  compoundValues: number;
  beams: number;
} {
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

  const keyFlips = score.autoSpelling ? sharpsInFlatKey(score.fifths, score.minor) : new Set<number>();
  let respelled = 0;
  const pitch = (midi: number, event: VoiceEvent) => {
    const flipped = keyFlips.has(midi % 12);
    if (flipped) respelled++;
    const { step, alter, octave } = spell(midi, score.fifths, flipped !== !!event.flip?.includes(midi));
    return `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
  };

  /**
   * Découpe une durée en valeurs liées, chacune sur une subdivision du temps (une blanche ne part pas d'une croche
   * faible). En mesure composée, une valeur peut aussi partir de n'importe quelle croche du temps si elle y tient
   * (croche puis noire) ; un silence, seulement du début du temps (deux demi-soupirs, pas un soupir, après une croche).
   */
  let compoundValues = 0;
  let beams = 0;
  const written = (position: number, units: number, rest: boolean) => {
    const pieces: typeof values = [];
    while (units > 0) {
      const inBeat = position % beatUnits;
      const regular = ({ units: size, within }: (typeof values)[number]) => {
        if (!within) return position % Math.min(size, beatUnits) === 0;
        const inside = position % (within * upq);
        return inside === 0 || inside + size === within * upq;
      };
      const value =
        values.find(
          (candidate) =>
            candidate.units <= units &&
            (regular(candidate) ||
              (compound &&
                inBeat % (upq / 2) === 0 &&
                inBeat + candidate.units <= beatUnits &&
                (!rest || inBeat === 0))),
        ) ?? values[values.length - 1];
      if (compound && !regular(value)) compoundValues++;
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
    where: { voice: number; staff: number; stem?: 'up' | 'down'; tuplets?: Tuplet[]; clefs?: ClefChange[] },
    /** Position dans la mesure du début de la portion (la levée occupe la fin d'une mesure). */
    phase: number,
  ) => {
    const inMeasure = events.filter((event) => event.end > from && event.start < to);
    const tail = `<voice>${where.voice}</voice>`;
    const staff = `${where.stem ? `<stem>${where.stem}</stem>` : ''}<staff>${where.staff}</staff>`;
    if (inMeasure.every((event) => event.pitches.length === 0)) {
      return `<note><rest measure="yes"/><duration>${to - from}</duration>${tail}${staff}</note>`;
    }
    // Portions où cette voix a vraiment un triolet : l'autre voix de la main peut jouer des croches ordinaires contre lui.
    const tuplets = (where.tuplets ?? [])
      .filter((tuplet) => tuplet.from < to && tuplet.to > from)
      .flatMap((tuplet) => {
        const length = tuplet.to - tuplet.from;
        const places = inMeasure
          .flatMap((event) => [event.start - tuplet.from, event.end - tuplet.from])
          .filter((place) => place > 0 && place < length);
        if (places.every((place) => place % (length / 4) === 0)) return [];
        // Un sextolet dont la voix ne joue que les tiers s'écrit en triolet.
        const thirds = tuplet.step === length / 6 && places.every((place) => place % (length / 3) === 0);
        return [{ ...tuplet, step: thirds ? length / 3 : tuplet.step }];
      })
      .sort((a, b) => a.from - b.from);
    // Le texte est monté en morceaux : la place des barres de croches (`beam`) est remplie une fois la mesure lue.
    const chunks: string[] = [];
    const flagged: FlaggedNote[] = [];
    for (const event of inMeasure) {
      const clef = event.start > from && where.clefs?.find((change) => change.at === event.start);
      if (clef) chunks.push(`<attributes>${clefMark(where.staff, clef.clef)}</attributes>`);
      const start = Math.max(event.start, from);
      const end = Math.min(event.end, to);
      const rest = event.pitches.length === 0;
      const pieces: Piece[] = [];
      let time = start;
      for (const beat of tuplets) {
        if (beat.to <= time || beat.from >= end) continue;
        if (beat.from > time) pieces.push(...written(time - from + phase, beat.from - time, rest));
        const inner = Math.max(time, beat.from);
        time = Math.min(end, beat.to);
        pieces.push(...tupletPieces(inner - beat.from, time - inner, beat, upq));
      }
      if (time < end) pieces.push(...written(time - from + phase, end - time, rest));
      let position = start - from + phase;
      pieces.forEach((value, index) => {
        const at = position;
        position += value.units;
        const type = `<type>${value.type}</type>${value.dot ? '<dot/>' : ''}${value.ratio ?? ''}`;
        const bracket = value.bracket ? `<tuplet type="${value.bracket}"/>` : '';
        if (event.pitches.length === 0) {
          const notations = bracket ? `<notations>${bracket}</notations>` : '';
          chunks.push(`<note><rest/><duration>${value.units}</duration>${tail}${type}<staff>${where.staff}</staff>${notations}</note>`);
          return;
        }
        const fromBefore = index > 0 || event.start < from;
        const toAfter = index < pieces.length - 1 || event.end > to;
        const ties = (fromBefore ? '<tie type="stop"/>' : '') + (toAfter ? '<tie type="start"/>' : '');
        const tied = (fromBefore ? '<tied type="stop"/>' : '') + (toAfter ? '<tied type="start"/>' : '');
        event.pitches.forEach((midi, rank) => {
          // L'arpège se joue à l'attaque seulement, pas sur les notes liées qui la prolongent.
          const rolled = !fromBefore && event.rolled?.includes(midi) && event.pitches.filter((other) => event.rolled!.includes(other)).length > 1;
          const marks = tied + (rank === 0 ? bracket : '') + (rolled ? '<arpeggiate/>' : '');
          const notations = marks ? `<notations>${marks}</notations>` : '';
          chunks.push(
            `<note>${rank > 0 ? '<chord/>' : ''}${pitch(midi, event)}<duration>${value.units}</duration>${ties}` +
              `${tail}${type}${staff}`,
          );
          const level = BEAM_LEVELS[value.type];
          // Barre écrite sur la première note de l'accord seulement.
          if (rank === 0 && level) flagged.push({ at, end: at + value.units, level, chunk: chunks.push('') - 1 });
          chunks.push(`${notations}</note>`);
        });
      });
    }
    beams += writeBeams(flagged, chunks, beats, beatType, upq);
    return chunks.join('');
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
    const hand = (first: VoiceEvent[], second: VoiceEvent[], staff: number, voiceNumber: number, clefs: ClefChange[], tuplets?: Tuplet[]) => {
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
  return { xml, measures, clefChanges: clefCount, respelled, compoundValues, beams };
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

/** Nombre de barres (ou de crochets) de chaque valeur de note. */
const BEAM_LEVELS: Record<string, number> = { eighth: 1, '16th': 2, '32nd': 3, '64th': 4 };

/** Note à crochet d'une voix : place dans la mesure, nombre de barres, morceau de texte où les écrire. */
interface FlaggedNote {
  at: number;
  end: number;
  level: number;
  chunk: number;
}

/**
 * Relie par des barres les croches et valeurs plus courtes d'une voix dans une mesure : par temps (noire, ou noire
 * pointée en mesure composée ; la mesure entière en 3/8), et par moitié de mesure en 2/4 et 4/4 quand elle n'a que
 * quatre croches. Un silence ou une valeur plus longue coupe la barre. Renvoie le nombre de groupes.
 */
function writeBeams(notes: FlaggedNote[], chunks: string[], beats: number, beatType: number, upq: number): number {
  const span = beatType === 8 && beats % 3 === 0 ? (3 * upq) / 2 : upq;
  const groups: FlaggedNote[][] = [];
  for (const note of notes) {
    const group = groups[groups.length - 1];
    const last = group?.[group.length - 1];
    if (last && last.end === note.at && Math.floor(last.at / span) === Math.floor(note.at / span)) group.push(note);
    else groups.push([note]);
  }
  if (beatType === 4 && beats % 2 === 0) {
    const plain = (group: FlaggedNote[]) => group.length === 2 && group.every(({ at, end }) => end - at === upq / 2);
    for (let i = 0; i + 1 < groups.length; i++) {
      const [first, second] = [groups[i], groups[i + 1]];
      if (first[0].at % (2 * upq) === 0 && second[0].at === first[0].at + upq && plain(first) && plain(second)) {
        groups.splice(i, 2, [...first, ...second]);
      }
    }
  }
  const beamed = groups.filter((group) => group.length > 1);
  for (const group of beamed) {
    group.forEach((note, index) => {
      for (let level = 1; level <= note.level; level++) {
        const before = index > 0 && group[index - 1].level >= level;
        const after = index < group.length - 1 && group[index + 1].level >= level;
        // Barre isolée d'une note plus courte que ses voisines : tournée vers la note du même demi-temps.
        const hook = index === 0 || (index < group.length - 1 && note.at % (upq / 2) === 0) ? 'forward hook' : 'backward hook';
        const state = before ? (after ? 'continue' : 'end') : after ? 'begin' : hook;
        chunks[note.chunk] += `<beam number="${level}">${state}</beam>`;
      }
    });
  }
  return beamed.length;
}

/** Une valeur écrite ; dans un triolet, son rapport de durée et le début ou la fin du crochet. */
interface Piece {
  type: string;
  dot: boolean;
  units: number;
  ratio?: string;
  bracket?: 'start' | 'stop';
}

/** Valeurs écrites dans un triolet, un sextolet ou un quintolet, de `position` (depuis son début) pour `units`. */
function tupletPieces(position: number, units: number, { from, to, step }: Tuplet, upq: number): Piece[] {
  const length = to - from;
  const actual = length / step;
  const normal = actual === 3 ? 2 : 4;
  /** Valeur écrite de la plus petite note : trois croches de triolet durent une noire, cinq doubles croches aussi. */
  const base = VALUES.findIndex(({ quarters, dot }) => !dot && quarters === length / normal / upq);
  const plain = VALUES.slice(0, base + 1).filter(({ dot }) => !dot).reverse();
  // Une valeur double part d'un rang pair (sauf dans un triolet : croche puis noire).
  const pair = actual === 3 ? step : 2 * step;
  const pieces: Piece[] = [];
  while (units > 0) {
    const [size, type] = [4, 2, 1]
      .map((count, index): [number, string] => [count * step, plain[2 - index]?.type])
      .find(([candidate, name]) => name && candidate <= units && position % Math.min(candidate, pair) === 0)!;
    pieces.push({
      type,
      dot: false,
      units: size,
      ratio: `<time-modification><actual-notes>${actual}</actual-notes><normal-notes>${normal}</normal-notes></time-modification>`,
      bracket: position === 0 ? 'start' : position + size === length ? 'stop' : undefined,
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
