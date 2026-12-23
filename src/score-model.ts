import { measureUnitsOf, spell, writePianoScore, type VoiceEvent } from './musicxml-writer';

/**
 * Partition saisie au piano : une suite d'accords et de silences par main, avec leurs durées. C'est ce modèle qui est
 * gardé dans la bibliothèque ; le MusicXML en est tiré à chaque modification.
 */

export type Hand = 'right' | 'left';
export const HANDS: Hand[] = ['right', 'left'];

/** Unité de temps : la triple croche (8 par noire), pour écrire la double croche pointée. */
export const UNITS_PER_QUARTER = 8;

export type BaseValue = 'whole' | 'half' | 'quarter' | 'eighth' | '16th';
export const BASE_VALUES: BaseValue[] = ['whole', 'half', 'quarter', 'eighth', '16th'];
export const BASE_UNITS: Record<BaseValue, number> = { whole: 32, half: 16, quarter: 8, eighth: 4, '16th': 2 };
export const BASE_NAMES: Record<BaseValue, string> = {
  whole: 'ronde',
  half: 'blanche',
  quarter: 'noire',
  eighth: 'croche',
  '16th': 'double croche',
};

export interface ModelEvent {
  /** Hauteurs MIDI de l'accord, croissantes ; vide pour un silence. */
  pitches: number[];
  /** Durée en unités (UNITS_PER_QUARTER par noire). */
  units: number;
  /** Hauteurs écrites avec l'orthographe inverse de celle de l'armure. */
  flip?: number[];
}

export interface ScoreModel {
  version: 1;
  beats: number;
  beatType: number;
  fifths: number;
  minor: boolean;
  /** Tempo en noires par minute. */
  tempo: number;
  hands: Record<Hand, ModelEvent[]>;
}

export function emptyModel(options: { beats: number; beatType: number; fifths: number; tempo: number }): ScoreModel {
  return { version: 1, ...options, minor: false, hands: { right: [], left: [] } };
}

export function measureUnits(model: ScoreModel): number {
  return measureUnitsOf(model.beats, model.beatType, UNITS_PER_QUARTER);
}

function voiceEvents(events: ModelEvent[]): VoiceEvent[] {
  let time = 0;
  return events.map((event) => {
    const voiceEvent = { start: time, end: time + event.units, pitches: event.pitches, flip: event.flip };
    time += event.units;
    return voiceEvent;
  });
}

export const handLength = (events: ModelEvent[]) => events.reduce((total, event) => total + event.units, 0);

/** MusicXML de la partition ; `minLength` (en unités) garde une mesure de plus pour le curseur de saisie. */
export function modelToMusicXml(
  model: ScoreModel,
  info: { title: string; composer?: string },
  minLength = 0,
): { xml: string; measures: number } {
  return writePianoScore({
    title: info.title,
    composer: info.composer,
    software: 'pianoApp (saisie au piano)',
    beats: model.beats,
    beatType: model.beatType,
    fifths: model.fifths,
    minor: model.minor,
    bpm: model.tempo,
    showTempo: true,
    unitsPerQuarter: UNITS_PER_QUARTER,
    right: voiceEvents(model.hands.right),
    left: voiceEvents(model.hands.left),
    minLength,
  });
}

const FRENCH_STEPS: Record<string, string> = { C: 'do', D: 'ré', E: 'mi', F: 'fa', G: 'sol', A: 'la', B: 'si' };

/** Nom français écrit d'une hauteur, selon l'armure et l'orthographe choisie (ré♭4, fa♯3). */
export function spelledName(midi: number, fifths: number, flipped = false): string {
  const { step, alter, octave } = spell(midi, fifths, flipped);
  return `${FRENCH_STEPS[step]}${alter > 0 ? '♯' : alter < 0 ? '♭' : ''}${octave}`;
}

/** Nom d'une durée en unités (« noire pointée »), ou en nombre de doubles croches si elle n'a pas de nom. */
export function durationName(units: number): string {
  for (const base of BASE_VALUES) {
    if (units === BASE_UNITS[base]) return BASE_NAMES[base];
    if (units === BASE_UNITS[base] * 1.5) return `${BASE_NAMES[base]} pointée`;
  }
  return `${units / 2} doubles croches`;
}

const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);
const HISTORY_LIMIT = 200;

/**
 * Édition du modèle : chaque main a sa suite d'événements ; on ajoute à la fin, ou on corrige l'événement sélectionné
 * (remplacé par la prochaine note jouée, ou précédé d'une insertion). Chaque modification peut être annulée.
 */
export class ScoreEditor {
  hand: Hand = 'right';
  /** Événement sélectionné dans la main courante ; absent : la saisie s'ajoute à la fin de la main. */
  selected?: number;
  /** La prochaine saisie s'insère avant l'événement sélectionné au lieu de le remplacer. */
  insertBefore = false;
  base: BaseValue = 'quarter';
  dotted = false;
  private readonly history: string[] = [];

  constructor(public model: ScoreModel) {}

  get units(): number {
    return this.dotted ? BASE_UNITS[this.base] * 1.5 : BASE_UNITS[this.base];
  }

  get events(): ModelEvent[] {
    return this.model.hands[this.hand];
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  /** Début (en unités) de l'événement `index` de la main. */
  startOf(index: number, hand: Hand = this.hand): number {
    return handLength(this.model.hands[hand].slice(0, index));
  }

  /** Où ira la prochaine saisie : début de l'événement sélectionné, ou fin de la main. */
  get insertionTime(): number {
    return this.selected === undefined ? handLength(this.events) : this.startOf(this.selected);
  }

  get selectedEvent(): ModelEvent | undefined {
    return this.selected === undefined ? undefined : this.events[this.selected];
  }

  setHand(hand: Hand): void {
    this.hand = hand;
    this.selected = undefined;
    this.insertBefore = false;
  }

  /** Choisit la durée des prochaines notes ; une note sélectionnée la prend aussitôt. */
  setDuration(base: BaseValue, dotted = this.dotted): void {
    this.base = base;
    this.dotted = dotted;
    const event = this.selectedEvent;
    if (event && !this.insertBefore && event.units !== this.units) {
      this.snapshot();
      event.units = this.units;
    }
  }

  toggleDot(): void {
    this.setDuration(this.base, !this.dotted);
  }

  /** Saisit un accord (une note seule, ou un silence si `pitches` est vide). */
  enter(pitches: number[]): void {
    this.snapshot();
    const chord = [...new Set(pitches)].sort((a, b) => a - b);
    const events = this.events;
    if (this.selected === undefined) {
      events.push({ pitches: chord, units: this.units });
    } else if (this.insertBefore) {
      events.splice(this.selected, 0, { pitches: chord, units: this.units });
      this.selected++;
      this.insertBefore = false;
    } else {
      // Correction : nouvelles hauteurs, même durée ; la sélection passe à l'événement suivant.
      events[this.selected] = { pitches: chord, units: events[this.selected].units };
      this.selected = this.selected + 1 < events.length ? this.selected + 1 : undefined;
    }
  }

  /** Supprime l'événement sélectionné, ou le dernier de la main en ajout à la fin. */
  remove(): void {
    const events = this.events;
    if (events.length === 0) return;
    this.snapshot();
    if (this.selected === undefined) {
      events.pop();
      return;
    }
    events.splice(this.selected, 1);
    if (this.selected >= events.length) this.selected = undefined;
    this.insertBefore = false;
  }

  /** Sélection précédente (-1) ou suivante (+1) ; après la dernière, retour à l'ajout en fin de main. */
  move(delta: -1 | 1): void {
    const count = this.events.length;
    this.insertBefore = false;
    if (this.selected === undefined) {
      if (delta < 0 && count > 0) this.selected = count - 1;
      return;
    }
    const next = this.selected + delta;
    this.selected = next >= count ? undefined : Math.max(0, next);
  }

  /** Sélectionne l'événement de la main `hand` qui sonne à l'instant `time` (en unités). */
  select(hand: Hand, time: number): boolean {
    let start = 0;
    const events = this.model.hands[hand];
    for (let index = 0; index < events.length; index++) {
      const end = start + events[index].units;
      if (time >= start && time < end) {
        this.hand = hand;
        this.selected = index;
        this.insertBefore = false;
        return true;
      }
      start = end;
    }
    return false;
  }

  /** Revient à l'ajout en fin de main. */
  deselect(): void {
    this.selected = undefined;
    this.insertBefore = false;
  }

  toggleInsertBefore(): void {
    if (this.selected !== undefined) this.insertBefore = !this.insertBefore;
  }

  /**
   * Retourne l'orthographe des touches noires de l'événement sélectionné (ou du dernier, en ajout à la fin) :
   * do♯ ↔ ré♭. Renvoie faux s'il n'y a rien à retourner.
   */
  flipSpelling(): boolean {
    const event = this.selectedEvent ?? this.events[this.events.length - 1];
    const blacks = event?.pitches.filter(isBlack) ?? [];
    if (!event || blacks.length === 0) return false;
    this.snapshot();
    const flipped = new Set(event.flip ?? []);
    for (const midi of blacks) {
      if (flipped.has(midi)) flipped.delete(midi);
      else flipped.add(midi);
    }
    event.flip = flipped.size ? [...flipped] : undefined;
    return true;
  }

  undo(): boolean {
    const state = this.history.pop();
    if (!state) return false;
    const { hands, hand, selected } = JSON.parse(state) as { hands: ScoreModel['hands']; hand: Hand; selected?: number };
    this.model.hands = hands;
    this.hand = hand;
    this.selected = selected ?? undefined;
    this.insertBefore = false;
    return true;
  }

  private snapshot(): void {
    this.history.push(JSON.stringify({ hands: this.model.hands, hand: this.hand, selected: this.selected ?? null }));
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
  }
}
