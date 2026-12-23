import { OpenSheetMusicDisplay, type GraphicalNote, type GraphicalVoiceEntry, type Note } from 'opensheetmusicdisplay';

/** Durées mesurées au dernier chargement, pour juger des performances (notamment sur la Tab A8). */
export interface RenderTimings {
  loadMs: number;
  renderMs: number;
}

/** Main qui joue une note : portée du haut (droite) ou du bas (gauche) d'un instrument à deux portées. */
export type Hand = 'right' | 'left';

/** Main d'une note ; undefined hors d'un instrument à deux portées (partition à une portée, autres instruments). */
export function handOf(note: Note): Hand | undefined {
  const staff = note.ParentStaff;
  const staves = staff?.ParentInstrument?.Staves ?? [];
  if (staves.length !== 2) return undefined;
  return staves.indexOf(staff) === 0 ? 'right' : 'left';
}

const HAND_CLASSES: Record<Hand, string> = { right: 'hand-right', left: 'hand-left' };

/** Une note à jouer sous le curseur. */
export interface StepNote {
  /** Numéro MIDI (do central = 60). */
  midi: number;
  hand?: Hand;
  /** La note de la partition, qui survit aux nouveaux rendus (contrairement à son dessin) : c'est elle qu'on colore. */
  note: Note;
}

/** Résultat affiché sur une note : vert (juste), orange (juste après une fausse note), rouge (pas encore trouvée après une fausse note). */
export type NoteMark = 'ok' | 'late' | 'wrong';

const MARK_CLASSES: Record<NoteMark, string> = { ok: 'note-ok', late: 'note-late', wrong: 'note-wrong' };

/** OSMD numérote les demi-tons 12 plus bas que le MIDI (do4 : 48 chez OSMD, 60 en MIDI). */
const OSMD_TO_MIDI = 12;

/** Une note à rejouer à cette position : ni silence, ni suite d'une liaison de durée, ni note d'ornement, ni note invisible. */
function isPlayable(note: Note): boolean {
  if (note.isRest() || note.IsGraceNote || note.IsCueNote || !note.PrintObject) return false;
  const tie = note.NoteTie;
  return !tie || tie.StartNote === note;
}

/** Méthodes SVG des notes dessinées par VexFlow (absentes du type GraphicalNote générique). */
type DrawnNote = GraphicalNote & {
  getSVGGElement?: () => SVGGElement | undefined;
  getNoteheadSVGs?: () => HTMLElement[];
};

const midiOf = (graphicalNote: GraphicalNote) => graphicalNote.sourceNote.halfTone + OSMD_TO_MIDI;

/**
 * Tête de note de chaque note dessinée. Les notes d'un accord partagent un même dessin, et chacune renvoie
 * toutes les têtes de l'accord, de la plus grave à la plus aiguë : on garde celle de son rang de hauteur.
 */
function noteheadsOf(graphicalNotes: GraphicalNote[]): Map<GraphicalNote, Element | undefined> {
  const chords = new Map<Element | undefined, DrawnNote[]>();
  for (const graphicalNote of graphicalNotes as DrawnNote[]) {
    const group = graphicalNote.getSVGGElement?.() ?? undefined;
    chords.set(group, [...(chords.get(group) ?? []), graphicalNote]);
  }
  const heads = new Map<GraphicalNote, Element | undefined>();
  for (const [group, notes] of chords) {
    const byPitch = [...notes].sort((a, b) => midiOf(a) - midiOf(b));
    byPitch.forEach((note, rank) => {
      const noteheads = note.getNoteheadSVGs?.() ?? [];
      heads.set(note, noteheads.length === notes.length ? noteheads[rank] : (noteheads[0] ?? group));
    });
  }
  return heads;
}

/** Noms des notes affichés sous les têtes : aucun, en français (do ré mi) ou en anglais (C D E). */
export type NoteNames = 'off' | 'fr' | 'en';

const SVG_NS = 'http://www.w3.org/2000/svg';
const NAMES_BY_SEMITONE: Record<NoteNames, Record<number, string>> = {
  off: {},
  fr: { 0: 'do', 2: 'ré', 4: 'mi', 5: 'fa', 7: 'sol', 9: 'la', 11: 'si' },
  en: { 0: 'C', 2: 'D', 4: 'E', 5: 'F', 7: 'G', 9: 'A', 11: 'B' },
};
const ACCIDENTAL_SIGNS: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };

/** Nom écrit d'une note (orthographe de la partition : mi♭ reste mi♭), sans octave. */
function writtenName(note: Note, names: NoteNames): string {
  const pitch = note.Pitch;
  return `${NAMES_BY_SEMITONE[names][pitch.FundamentalNote]}${ACCIDENTAL_SIGNS[Math.round(pitch.AccidentalHalfTones)] ?? ''}`;
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2;
const ZOOM_STEP = 0.1;

/**
 * Affichage d'une partition MusicXML avec OpenSheetMusicDisplay, et son curseur.
 * Seul module qui parle à OSMD : le reste de l'app passe par lui.
 */
export class ScoreView {
  private readonly osmd: OpenSheetMusicDisplay;
  private loaded = false;
  /** Couleurs posées, retenues sur les notes de la partition et repeintes après chaque rendu (zoom, redimensionnement). */
  private readonly marks = new Map<Note, NoteMark>();
  private noteNames: NoteNames = 'off';
  private handColors = false;
  private readonly container: HTMLElement;

  /** `compact` : sans titre, compositeur ni curseur (accord isolé du mode entraînement). */
  constructor(
    container: HTMLElement,
    private readonly options: { compact?: boolean } = {},
  ) {
    this.container = container;
    const full = !options.compact;
    this.osmd = new OpenSheetMusicDisplay(container, {
      autoResize: true,
      backend: 'svg',
      drawTitle: full,
      drawSubtitle: full,
      drawComposer: full,
      drawPartNames: full,
      drawMeasureNumbers: full,
      followCursor: full,
      // Un rendu recrée tous les dessins, y compris ceux qu'OSMD lance seul (autoResize) : on repeint les couleurs.
      onRender: () => {
        this.paintHands();
        this.repaintMarks();
        this.drawNoteNames();
      },
    });
  }

  /** Charge une partition (texte MusicXML, ou fichier .musicxml/.xml/.mxl) puis l'affiche, curseur au début. */
  async load(content: string | Blob, title?: string): Promise<RenderTimings> {
    this.loaded = false;
    this.marks.clear();
    const t0 = performance.now();
    await this.osmd.load(content, title);
    const t1 = performance.now();
    this.osmd.render();
    const t2 = performance.now();
    this.loaded = true;
    if (!this.options.compact) {
      this.osmd.cursor.reset();
      this.osmd.cursor.show();
    }
    return { loadMs: t1 - t0, renderMs: t2 - t1 };
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  next(): void {
    if (!this.loaded || this.osmd.cursor.Iterator.EndReached) return;
    this.osmd.cursor.next();
  }

  previous(): void {
    if (!this.loaded || this.osmd.cursor.Iterator.FrontReached) return;
    this.osmd.cursor.previous();
  }

  reset(): void {
    if (!this.loaded) return;
    this.osmd.cursor.reset();
  }

  /** Notes à jouer à la position du curseur (les deux mains). */
  currentStep(): StepNote[] {
    if (!this.loaded || this.atEnd) return [];
    return this.osmd.cursor
      .GNotesUnderCursor()
      .filter((graphicalNote) => isPlayable(graphicalNote.sourceNote))
      .map((graphicalNote) => ({
        midi: midiOf(graphicalNote),
        hand: handOf(graphicalNote.sourceNote),
        note: graphicalNote.sourceNote,
      }));
  }

  /** Colore une note (remplace sa couleur précédente) ; la couleur est gardée après un nouveau rendu. */
  mark(note: Note, result: NoteMark): void {
    this.marks.set(note, result);
    this.paint(note, result);
  }

  /** Efface toutes les couleurs posées. */
  clearMarks(): void {
    for (const note of this.marks.keys()) this.paint(note, undefined);
    this.marks.clear();
  }

  get noteNamesMode(): NoteNames {
    return this.noteNames;
  }

  /** Affiche ou masque les noms des notes sous les têtes (redessinés après chaque rendu). */
  setNoteNames(names: NoteNames): void {
    this.noteNames = names;
    if (this.loaded) this.drawNoteNames();
  }

  /** Écrit les noms des notes dans le SVG de la partition, taille proportionnelle à la tête de note. */
  private drawNoteNames(): void {
    for (const label of this.container.querySelectorAll('.note-name')) label.remove();
    if (this.noteNames === 'off') return;
    for (const voiceEntry of this.drawnVoiceEntries()) {
      const heads = noteheadsOf(voiceEntry.notes);
      const named = voiceEntry.notes
        .filter((graphicalNote) => !graphicalNote.sourceNote.isRest() && graphicalNote.sourceNote.PrintObject)
        .map((graphicalNote) => ({ head: heads.get(graphicalNote), midi: midiOf(graphicalNote), note: graphicalNote.sourceNote }))
        .filter((entry): entry is { head: SVGGraphicsElement; midi: number; note: Note } => entry.head instanceof SVGGraphicsElement)
        .sort((a, b) => b.midi - a.midi); // du plus aigu au plus grave, comme on lit l'accord
      if (named.length === 0) continue;
      // Sous la tête la plus grave : une ligne par note (un nom posé sous chaque tête chevaucherait la suivante).
      const lowest = named[named.length - 1].head;
      named.forEach((entry, line) => this.addLabel(lowest, writtenName(entry.note, this.noteNames), line));
    }
  }

  /** Toutes les entrées de voix dessinées (une note ou un accord, ou un silence, d'une voix à un instant). */
  private *drawnVoiceEntries(): Generator<GraphicalVoiceEntry> {
    for (const measures of this.osmd.GraphicSheet?.MeasureList ?? []) {
      for (const measure of measures) {
        for (const staffEntry of measure?.staffEntries ?? []) yield* staffEntry.graphicalVoiceEntries;
      }
    }
  }

  get handColorsOn(): boolean {
    return this.handColors;
  }

  /** Colore les notes selon la main qui les joue (portée du haut ou du bas). */
  setHandColors(on: boolean): void {
    this.handColors = on;
    if (this.loaded) this.paintHands();
  }

  private paintHands(): void {
    for (const voiceEntry of this.drawnVoiceEntries()) {
      const first = voiceEntry.notes[0] as DrawnNote | undefined;
      const group = first?.getSVGGElement?.();
      if (!first || !group) continue;
      group.classList.remove(...Object.values(HAND_CLASSES));
      const hand = handOf(first.sourceNote);
      if (this.handColors && hand) group.classList.add(HAND_CLASSES[hand]);
    }
  }

  /** Écrit un nom sous une tête de note, à la ligne `line` (0 = juste sous la tête). */
  private addLabel(head: SVGGraphicsElement, name: string, line: number): void {
    const svg = head.ownerSVGElement;
    if (!svg) return;
    const box = head.getBBox();
    const size = box.height * 0.95;
    const label = document.createElementNS(SVG_NS, 'text');
    label.textContent = name;
    label.classList.add('note-name');
    label.setAttribute('x', String(box.x + box.width / 2));
    label.setAttribute('y', String(box.y + box.height + size * (0.85 + line)));
    label.setAttribute('font-size', String(size));
    svg.append(label);
  }

  private repaintMarks(): void {
    for (const [note, result] of this.marks) this.paint(note, result);
  }

  private paint(note: Note, result: NoteMark | undefined): void {
    const head = this.noteheadOf(note);
    if (!head) return;
    head.classList.remove(...Object.values(MARK_CLASSES));
    if (result) head.classList.add(MARK_CLASSES[result]);
  }

  /** Tête de note dessinée d'une note de la partition, dans le rendu actuel. */
  private noteheadOf(note: Note): Element | undefined {
    const staffEntry = this.osmd.GraphicSheet?.GetGraphicalFromSourceStaffEntry(note.ParentStaffEntry);
    if (!staffEntry) return undefined;
    const graphicalNote = staffEntry.findGraphicalNoteFromNote(note);
    if (!graphicalNote) return undefined;
    // Les autres notes de l'accord, pour choisir la bonne tête parmi celles du dessin commun.
    const chord = note.ParentVoiceEntry.Notes.map((chordNote) => staffEntry.findGraphicalNoteFromNote(chordNote)).filter(
      (chordNote): chordNote is GraphicalNote => !!chordNote,
    );
    return noteheadsOf(chord).get(graphicalNote);
  }

  /** Numéro de la mesure sous le curseur (à partir de 1). */
  get currentMeasure(): number {
    return this.loaded ? this.osmd.cursor.Iterator.CurrentMeasureIndex + 1 : 0;
  }

  get atEnd(): boolean {
    return this.loaded && this.osmd.cursor.Iterator.EndReached;
  }

  get zoom(): number {
    return this.osmd.Zoom;
  }

  /** Change le zoom (borné) et redessine la partition. */
  setZoom(value: number): void {
    const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 10) / 10));
    this.osmd.Zoom = zoom;
    if (this.loaded) this.osmd.render(); // les couleurs sont repeintes par onRender
  }

  zoomIn(): void {
    this.setZoom(this.zoom + ZOOM_STEP);
  }

  zoomOut(): void {
    this.setZoom(this.zoom - ZOOM_STEP);
  }
}
