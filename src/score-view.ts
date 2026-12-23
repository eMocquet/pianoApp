import { OpenSheetMusicDisplay, type GraphicalNote, type Note } from 'opensheetmusicdisplay';

/** Durées mesurées au dernier chargement, pour juger des performances (notamment sur la Tab A8). */
export interface RenderTimings {
  loadMs: number;
  renderMs: number;
}

/** Une note à jouer sous le curseur. */
export interface StepNote {
  /** Numéro MIDI (do central = 60). */
  midi: number;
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

  /** `compact` : sans titre, compositeur ni curseur (accord isolé du mode entraînement). */
  constructor(
    container: HTMLElement,
    private readonly options: { compact?: boolean } = {},
  ) {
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
      onRender: () => this.repaintMarks(),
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
      .map((graphicalNote) => ({ midi: midiOf(graphicalNote), note: graphicalNote.sourceNote }));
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
