import { spell } from '../score/musicxml-writer';
import { measuresOf, partsOf } from './excerpt';

/**
 * Corrections faites directement dans le MusicXML d'une partition : seule la note visée change, tout le reste du
 * fichier (voix, triolets, nuances, doigtés…) est gardé tel quel. Sans affichage.
 */

/** Correction impossible : le message est montré tel quel, rien n'a changé. */
export class CorrectionError extends Error {}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const NAMES: Record<string, string> = { C: 'do', D: 'ré', E: 'mi', F: 'fa', G: 'sol', A: 'la', B: 'si' };
const SIGNS: Record<string, string> = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };

/** Ordre imposé des éléments d'une note en MusicXML. */
const NOTE_ORDER = [
  'grace', 'cue', 'chord', 'pitch', 'unpitched', 'rest', 'duration', 'tie', 'instrument', 'footnote', 'level', 'voice', 'type',
  'dot', 'accidental', 'time-modification', 'stem', 'notehead', 'notehead-text', 'staff', 'beam', 'notations', 'lyric', 'play', 'listen',
];
/** Ce qu'un accord porte sur sa première note : passe à la suivante si on supprime celle-ci. */
const CHORD_NOTATIONS = ['tuplet', 'slur', 'articulations', 'ornaments', 'fermata', 'arpeggiate', 'dynamics'];
const PAIRED = ['slur', 'glissando', 'slide', 'wavy-line'];

const child = (parent: Element, name: string) => [...parent.children].find((node) => node.localName === name);
const childrenOf = (parent: Element, name: string) => [...parent.children].filter((node) => node.localName === name);
const textOf = (parent: Element | undefined, name: string) => (parent && child(parent, name)?.textContent?.trim()) || '';
const has = (parent: Element, name: string) => !!child(parent, name);
const removeAll = (parent: Element, ...names: string[]) => names.forEach((name) => childrenOf(parent, name).forEach((node) => node.remove()));
const voiceOf = (note: Element) => textOf(note, 'voice') || '1';
const staffOf = (note: Element) => textOf(note, 'staff') || '1';
export const isRest = (note: Element) => has(note, 'rest');

function insertOrdered(note: Element, node: Element): void {
  const rank = NOTE_ORDER.indexOf(node.localName);
  const after = [...note.children].find((other) => NOTE_ORDER.indexOf(other.localName) > rank);
  note.insertBefore(node, after ?? null);
}

/** Numéro MIDI d'une note du fichier ; undefined pour un silence. */
export function midiOfNote(note: Element): number | undefined {
  const pitch = child(note, 'pitch');
  if (!pitch) return undefined;
  return (Number(textOf(pitch, 'octave')) + 1) * 12 + STEPS[textOf(pitch, 'step')] + Math.round(Number(textOf(pitch, 'alter') || 0));
}

export function nameOfNote(note: Element): string {
  const pitch = child(note, 'pitch');
  if (!pitch) return 'silence';
  return `${NAMES[textOf(pitch, 'step')]}${SIGNS[String(Math.round(Number(textOf(pitch, 'alter') || 0)))] ?? ''}${textOf(pitch, 'octave')}`;
}

/** Notes frappées ensemble dans la même voix (l'accord de `note`), dans l'ordre du fichier. */
export function chordOf(note: Element): Element[] {
  let head = note;
  while (has(head, 'chord') && head.previousElementSibling?.localName === 'note') head = head.previousElementSibling;
  const chord = [head];
  for (let next = head.nextElementSibling; next?.localName === 'note' && has(next, 'chord'); next = next.nextElementSibling) chord.push(next);
  return chord;
}

interface Snapshot {
  part: number;
  measure: number;
  content: Element;
}
interface Step {
  snapshots: Snapshot[];
  corrected: number[];
}

export class ScoreCorrector {
  private readonly undoSteps: Step[] = [];
  private readonly redoSteps: Step[] = [];
  /** Rangs dans le fichier des mesures corrigées. */
  private correctedRanks: Set<number>;

  constructor(
    readonly doc: XMLDocument,
    corrected: number[] = [],
  ) {
    this.correctedRanks = new Set(corrected);
  }

  get corrected(): number[] {
    return [...this.correctedRanks].sort((a, b) => a - b);
  }
  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }
  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }
  get measureCount(): number {
    return Math.max(...partsOf(this.doc).map((part) => measuresOf(part).length));
  }

  /** Numéro écrit de la mesure de rang `rank`. */
  measureName(rank: number): string {
    return measuresOf(partsOf(this.doc)[0])[rank]?.getAttribute('number') ?? String(rank + 1);
  }

  rankOf(note: Element): number {
    const measure = note.closest('measure')!;
    return measuresOf(measure.parentElement!).indexOf(measure);
  }

  /** Remplace la hauteur d'une note ; `chain` : la note et celles que des liaisons de durée prolongent, qui changent avec elle. */
  setPitch(chain: Element[], midi: number): void {
    if (chain.some(isRest)) {
      this.fillRest(chain[0], midi);
      return;
    }
    if (midiOfNote(chain[0]) === midi) throw new CorrectionError('C’est déjà cette note.');
    this.checkFree(chain, midi);
    this.edit(chain, () => chain.forEach((note) => this.writePitch(note, spell(midi, this.fifthsAt(note)))));
  }

  /** Do♯ ↔ ré♭ : même touche, autre écriture. */
  flip(chain: Element[]): void {
    const midi = midiOfNote(chain[0]);
    if (midi === undefined) throw new CorrectionError('Un silence n’a pas d’altération.');
    const options = [spell(midi, 0), spell(midi, 0, true)];
    if (!options[0].alter) throw new CorrectionError('Touche blanche : une seule écriture simple.');
    const sharp = Number(textOf(child(chain[0], 'pitch'), 'alter')) > 0;
    this.edit(chain, () => chain.forEach((note) => this.writePitch(note, options[sharp ? 1 : 0])));
  }

  /** Ajoute une note à l'accord de `note`, avec la même durée ; renvoie la note ajoutée. */
  addToChord(note: Element, midi: number): Element {
    if (isRest(note)) return this.fillRest(note, midi);
    this.checkFree([note], midi);
    const chord = chordOf(note);
    const added = note.ownerDocument.createElementNS(note.namespaceURI, 'note');
    this.edit([note], () => {
      for (const name of ['grace', 'cue', 'duration', 'voice', 'type', 'dot', 'time-modification', 'stem', 'staff']) {
        for (const item of childrenOf(chord[0], name)) added.append(item.cloneNode(true));
      }
      insertOrdered(added, this.create(note, 'chord'));
      chord.at(-1)!.after(added);
      this.writePitch(added, spell(midi, this.fifthsAt(note)));
    });
    return added;
  }

  /** Supprime une note (et celles qui la prolongent) ; seule, elle laisse un silence de même durée. */
  remove(chain: Element[]): void {
    if (chain.some(isRest)) throw new CorrectionError('C’est déjà un silence : joue une note pour l’écrire à sa place.');
    const partners = chain.flatMap((note) => (chordOf(note).length === 1 ? this.pairsOf(note) : []));
    const beamed = chain.flatMap((note) => this.beamGroup(chordOf(note)[0]));
    this.edit([...chain, ...beamed, ...partners.map((node) => node.closest('note')!)], () => {
      for (const node of partners) this.dropNotation(node);
      for (const note of chain) this.removeOne(note);
    });
  }

  undo(): void {
    this.swap(this.undoSteps, this.redoSteps);
  }
  redo(): void {
    this.swap(this.redoSteps, this.undoSteps);
  }

  // Modifications élémentaires.

  private create(near: Element, name: string, text = ''): Element {
    const node = near.ownerDocument.createElementNS(near.namespaceURI, name);
    if (text) node.textContent = text;
    return node;
  }

  private writePitch(note: Element, { step, alter, octave }: { step: string; alter: number; octave: number }): void {
    // L'altération écrite et la place à l'écran étaient celles de l'ancienne hauteur.
    removeAll(note, 'pitch', 'accidental');
    for (const name of ['default-x', 'default-y']) note.removeAttribute(name);
    const pitch = this.create(note, 'pitch');
    pitch.append(this.create(note, 'step', step));
    if (alter) pitch.append(this.create(note, 'alter', String(alter)));
    pitch.append(this.create(note, 'octave', String(octave)));
    insertOrdered(note, pitch);
    // Voix seule sur sa portée, sans barre de croches : la hampe reprend son sens naturel.
    const measure = note.closest('measure')!;
    const voices = new Set([...measure.querySelectorAll('note')].filter((other) => staffOf(other) === staffOf(note)).map(voiceOf));
    const chord = note.parentElement ? chordOf(note) : [note];
    if (voices.size === 1 && !chord.some((other) => has(other, 'beam')) && textOf(note, 'stem') !== 'none') {
      for (const other of chord) removeAll(other, 'stem');
    }
  }

  /** Écrit une note à la place d'un silence, avec sa durée. */
  private fillRest(note: Element, midi: number): Element {
    if (!has(note, 'type')) throw new CorrectionError('Silence d’une mesure entière : sa durée ne correspond pas à une seule note.');
    this.edit([note], () => {
      removeAll(note, 'rest');
      this.writePitch(note, spell(midi, this.fifthsAt(note)));
    });
    return note;
  }

  private removeOne(note: Element): void {
    const chord = chordOf(note);
    if (chord.length > 1) {
      if (note === chord[0]) this.passHead(note, chord[1]);
      note.remove();
      return;
    }
    this.leaveBeam(note);
    if (has(note, 'grace')) {
      note.remove(); // une note d'ornement n'a pas de durée : pas de silence à sa place
      return;
    }
    const tuplets = [...note.querySelectorAll('notations > tuplet')];
    const kept = ['cue', 'duration', 'voice', 'type', 'dot', 'time-modification', 'staff'];
    for (const node of [...note.children]) if (!kept.includes(node.localName)) node.remove();
    insertOrdered(note, this.create(note, 'rest'));
    if (tuplets.length) {
      const notations = this.create(note, 'notations');
      notations.append(...tuplets);
      insertOrdered(note, notations);
    }
  }

  /** La deuxième note d'un accord en devient la première : elle reprend ce que l'accord portait. */
  private passHead(head: Element, next: Element): void {
    removeAll(next, 'chord');
    if (!has(next, 'beam')) for (const beam of childrenOf(head, 'beam')) insertOrdered(next, beam);
    if (!has(next, 'lyric')) for (const lyric of childrenOf(head, 'lyric')) insertOrdered(next, lyric);
    for (const notations of childrenOf(head, 'notations')) {
      for (const item of [...notations.children]) {
        if (!CHORD_NOTATIONS.includes(item.localName)) continue;
        let target = child(next, 'notations');
        const same = target && childrenOf(target, item.localName).some((other) => other.getAttribute('type') === item.getAttribute('type') && other.getAttribute('number') === item.getAttribute('number'));
        if (same) continue;
        if (!target) insertOrdered(next, (target = this.create(next, 'notations')));
        target.append(item);
      }
    }
  }

  /** Notes (premières d'accord) reliées par la même barre de croches. */
  private beamGroup(head: Element): Element[] {
    if (!has(head, 'beam')) return [];
    const line = [...head.closest('measure')!.querySelectorAll('note')].filter(
      (note) => !has(note, 'chord') && has(note, 'beam') && voiceOf(note) === voiceOf(head) && has(note, 'grace') === has(head, 'grace'),
    );
    const level = (note: Element) => childrenOf(note, 'beam').find((beam) => (beam.getAttribute('number') ?? '1') === '1')?.textContent?.trim();
    let from = line.indexOf(head);
    let to = from;
    while (from > 0 && level(line[from]) !== 'begin') from--;
    while (to < line.length - 1 && level(line[to]) !== 'end') to++;
    return line.slice(from, to + 1);
  }

  /** Retire une note d'une barre de croches : ses voisines la commencent ou la finissent à sa place. */
  private leaveBeam(note: Element): void {
    const group = this.beamGroup(note);
    const at = group.indexOf(note);
    for (const beam of childrenOf(note, 'beam')) {
      const number = beam.getAttribute('number') ?? '1';
      const type = beam.textContent?.trim();
      const neighbour = type === 'begin' ? group[at + 1] : type === 'end' ? group[at - 1] : undefined;
      const other = neighbour && childrenOf(neighbour, 'beam').find((item) => (item.getAttribute('number') ?? '1') === number);
      if (!other) continue;
      const alone = other.textContent?.trim() !== 'continue';
      if (!alone) other.textContent = type!;
      else if (number === '1') other.remove();
      else other.textContent = type === 'begin' ? 'backward hook' : 'forward hook';
    }
    // Plus qu'une note dans le groupe : elle retrouve ses crochets.
    const left = group.filter((other) => other !== note);
    if (left.length === 1) removeAll(left[0], 'beam');
    removeAll(note, 'beam');
  }

  /** Liaisons d'expression et glissandos dont `note` porte un bout : ce bout et l'autre. */
  private pairsOf(note: Element): Element[] {
    const part = note.closest('part')!;
    const found: Element[] = [];
    for (const name of PAIRED) {
      const all = [...part.querySelectorAll(name)];
      for (const node of note.querySelectorAll(name)) {
        found.push(node);
        const type = node.getAttribute('type');
        const wanted = type === 'start' ? 'stop' : type === 'stop' ? 'start' : undefined;
        if (!wanted) continue;
        const matches = (other: Element) => other.getAttribute('type') === wanted && other.getAttribute('number') === node.getAttribute('number');
        const at = all.indexOf(node);
        const partner = type === 'start' ? all.slice(at + 1).find(matches) : all.slice(0, at).findLast(matches);
        if (partner) found.push(partner);
      }
    }
    return [...new Set(found)];
  }

  private dropNotation(node: Element): void {
    let parent = node.parentElement;
    node.remove();
    while (parent && parent.localName !== 'note' && !parent.children.length) {
      const empty = parent;
      parent = parent.parentElement;
      empty.remove();
    }
  }

  private checkFree(chain: Element[], midi: number): void {
    if (chain.some((note) => chordOf(note).some((other) => !chain.includes(other) && midiOfNote(other) === midi))) {
      throw new CorrectionError('Cette note est déjà dans l’accord.');
    }
    if (chain.length === 1 && midiOfNote(chain[0]) === midi) throw new CorrectionError('Cette note est déjà dans l’accord.');
  }

  /** Armure en vigueur à une note (nombre de dièses, négatif pour des bémols). */
  private fifthsAt(note: Element): number {
    const part = note.closest('part')!;
    let fifths = 0;
    for (const node of part.querySelectorAll('key, note')) {
      if (node === note) break;
      if (node.localName !== 'key') continue;
      const staff = node.getAttribute('number');
      if (!staff || staff === staffOf(note)) fifths = Number(textOf(node, 'fifths')) || 0;
    }
    return fifths;
  }

  // Annulation : les mesures touchées sont copiées avant chaque correction.

  private edit(notes: Element[], change: () => void): void {
    const parts = partsOf(this.doc);
    const measures = [...new Set(notes.map((note) => note.closest('measure')!))];
    const step: Step = {
      corrected: this.corrected,
      snapshots: measures.map((measure) => ({
        part: parts.indexOf(measure.parentElement!),
        measure: measuresOf(measure.parentElement!).indexOf(measure),
        content: measure.cloneNode(true) as Element,
      })),
    };
    change();
    for (const { measure } of step.snapshots) this.correctedRanks.add(measure);
    this.undoSteps.push(step);
    this.redoSteps.length = 0;
  }

  private swap(from: Step[], to: Step[]): void {
    const step = from.pop();
    if (!step) return;
    const parts = partsOf(this.doc);
    const back: Step = { corrected: this.corrected, snapshots: [] };
    for (const { part, measure, content } of step.snapshots) {
      const current = measuresOf(parts[part])[measure];
      current.replaceWith(content);
      back.snapshots.push({ part, measure, content: current });
    }
    this.correctedRanks = new Set(step.corrected);
    to.push(back);
  }
}
