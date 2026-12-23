import { OpenSheetMusicDisplay, type GraphicalNote, type Note } from 'opensheetmusicdisplay';

/** Durées mesurées au dernier chargement, pour juger des performances (notamment sur la Tab A8). */
export interface RenderTimings {
  loadMs: number;
  renderMs: number;
}

/** Une note à jouer sous le curseur, avec sa tête de note dessinée pour la colorer. */
export interface StepNote {
  /** Numéro MIDI (do central = 60). */
  midi: number;
  element?: Element;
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
  private readonly marked = new Set<Element>();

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
    });
  }

  /** Charge une partition (texte MusicXML, ou fichier .musicxml/.xml/.mxl) puis l'affiche, curseur au début. */
  async load(content: string | Blob, title?: string): Promise<RenderTimings> {
    this.loaded = false;
    this.marked.clear();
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
    const graphicalNotes = this.osmd.cursor.GNotesUnderCursor();
    const heads = noteheadsOf(graphicalNotes);
    return graphicalNotes
      .filter((graphicalNote) => isPlayable(graphicalNote.sourceNote))
      .map((graphicalNote) => ({ midi: midiOf(graphicalNote), element: heads.get(graphicalNote) }));
  }

  /** Colore une tête de note (remplace sa couleur précédente). */
  mark(element: Element | undefined, result: NoteMark): void {
    if (!element) return;
    element.classList.remove(...Object.values(MARK_CLASSES));
    element.classList.add(MARK_CLASSES[result]);
    this.marked.add(element);
  }

  /** Efface toutes les couleurs posées. */
  clearMarks(): void {
    for (const element of this.marked) element.classList.remove(...Object.values(MARK_CLASSES));
    this.marked.clear();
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
    if (this.loaded) {
      this.marked.clear(); // le rendu recrée les dessins : les couleurs posées disparaissent
      this.osmd.render();
    }
  }

  zoomIn(): void {
    this.setZoom(this.zoom + ZOOM_STEP);
  }

  zoomOut(): void {
    this.setZoom(this.zoom - ZOOM_STEP);
  }
}
