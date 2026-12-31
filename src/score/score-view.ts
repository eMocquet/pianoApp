import { ArpeggioType, OpenSheetMusicDisplay, PointF2D, type GraphicalNote, type GraphicalVoiceEntry, type MusicSheet, type Note } from 'opensheetmusicdisplay';
import { DynamicsMap, levelFromName, type DynamicMark, type DynamicTarget, type Hairpin } from './dynamics';
import { isOnPiano } from '../ui/keyboard';

/** Durées mesurées au dernier chargement, pour juger des performances (notamment sur la Tab A8). */
export interface RenderTimings {
  loadMs: number;
  renderMs: number;
}

/** Délai de regroupement des clics de zoom (un seul rendu pour plusieurs clics rapprochés). */
const ZOOM_SETTLE_MS = 350;


/** Ce que la bibliothèque retient d'une partition à son import. */
export interface ScoreInfo {
  title: string;
  composer: string;
  measures: number;
  /** Notes à jouer hors des 88 touches (plus graves que la0 ou plus aiguës que do8), ignorées au jeu. */
  outOfRange?: OutOfRangeNotes;
}

/** Notes injouables sur un piano de 88 touches : leur nombre et les numéros imprimés de leurs mesures. */
export interface OutOfRangeNotes {
  count: number;
  measures: number[];
}

/**
 * Lit une partition sans l'afficher : vérifie qu'OSMD sait la charger et en tire titre, compositeur, nombre de
 * mesures et notes hors des 88 touches. Sans titre dans le fichier, le nom du fichier (sans extension) en tient lieu.
 */
export async function readScoreInfo(content: Blob, fileName: string): Promise<ScoreInfo> {
  const osmd = new OpenSheetMusicDisplay(document.createElement('div'), { autoResize: false });
  try {
    await osmd.load(content, fileName);
    const sheet = osmd.Sheet;
    let count = 0;
    const measures = new Set<number>();
    for (const measure of sheet.SourceMeasures) {
      for (const container of measure.VerticalSourceStaffEntryContainers) {
        for (const staffEntry of container.StaffEntries) {
          for (const voiceEntry of staffEntry?.VoiceEntries ?? []) {
            for (const note of voiceEntry.Notes) {
              if (!isPlayable(note) || isOnPiano(note.halfTone + OSMD_TO_MIDI)) continue;
              count++;
              measures.add(measure.getPrintedMeasureNumber());
            }
          }
        }
      }
    }
    return {
      title: sheet.TitleString.trim() || fileName.replace(/\.[^.]+$/, ''),
      composer: sheet.ComposerString.trim(),
      measures: sheet.SourceMeasures.length,
      outOfRange: count ? { count, measures: [...measures].sort((a, b) => a - b) } : undefined,
    };
  } finally {
    osmd.dispose();
  }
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

/**
 * Main d'une note dessinée, d'après la portée de sa mesure : plus sûr que la note source pour un silence de mesure
 * entière, qu'OSMD ne rattache pas toujours à sa portée.
 */
function handOfDrawn(graphicalNote: GraphicalNote): Hand | undefined {
  const staff = graphicalNote.parentVoiceEntry?.parentStaffEntry?.parentMeasure?.ParentStaff;
  const staves = staff?.ParentInstrument?.Staves ?? [];
  if (staff && staves.length === 2) return staves.indexOf(staff) === 0 ? 'right' : 'left';
  return handOf(graphicalNote.sourceNote);
}

const HAND_CLASSES: Record<Hand, string> = { right: 'hand-right', left: 'hand-left' };

/** Une note à jouer sous le curseur. */
export interface StepNote {
  /** Numéro MIDI (do central = 60). */
  midi: number;
  hand?: Hand;
  /** La note de la partition, qui survit aux nouveaux rendus (contrairement à son dessin) : c'est elle qu'on colore. */
  note: Note;
  /** Durée à faire sonner, en rondes (1 = ronde, 0,25 = noire), notes liées comprises. */
  durationWhole: number;
  /** Note d'un accord arpégé : son rang dans l'ordre de jeu, sur `count` notes ; `shortestWhole` : la plus brève. */
  roll?: { rank: number; count: number; shortestWhole: number };
}

/** Place d'une note dans son arpège (du grave à l'aigu, ou l'inverse si le signe le dit) ; rien sans arpège. */
function rollOf(note: Note): StepNote['roll'] {
  const arpeggio = note.Arpeggio;
  if (!arpeggio || arpeggio.notes.length < 2) return undefined;
  const down = arpeggio.type === ArpeggioType.ROLL_DOWN;
  const order = [...arpeggio.notes].sort((a, b) => (a.halfTone - b.halfTone) * (down ? -1 : 1));
  return { rank: order.indexOf(note), count: order.length, shortestWhole: Math.min(...order.map(soundingLength)) };
}

/** Durée d'une note en rondes ; une note qui commence une liaison de durée dure jusqu'au bout de la liaison. */
function soundingLength(note: Note): number {
  const tie = note.NoteTie;
  if (tie && tie.StartNote === note) return tie.Notes.reduce((total, tied) => total + tied.Length.RealValue, 0);
  return note.Length.RealValue;
}

/** Tempo par défaut quand la partition n'en indique pas (noires par minute). */
const DEFAULT_BPM = 100;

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
  /** Note VexFlow et son rang dans l'accord ; ses modificateurs : altérations, points, clé dessinée devant elle. */
  vfnote?: [{ modifiers?: { getCategory?(): string }[] }, number];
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

/** Unités du dessin SVG par unité d'OSMD (un interligne), quel que soit le zoom. */
const SVG_UNITS = 10;
/** Distance d'une portée (en interlignes) où un toucher compte encore pour sa mesure : notes très graves ou aiguës. */
const MEASURE_REACH = 10;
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
  /** Vrai pendant un rendu lancé par cette classe (renderFitted), pour ne pas réajuster deux fois. */
  private rendering = false;
  private handColors = false;
  /** Boucle sur un passage : mesures de `from` à `to` (numérotées à partir de 1), bornes comprises. */
  private loopRange?: { from: number; to: number };
  /** Passage montré avant d'être choisi, à la place de la boucle. */
  private previewRange?: { from: number; to: number };
  /** Notes surlignées : une main et un intervalle de temps, en rondes (saisie), ou des notes précises (correction). */
  private selection?: { hand: Hand; from: number; to: number } | Set<Note>;
  /** Nuances de la partition chargée, lues au premier besoin. */
  private dynamicsMap?: DynamicsMap;
  private readonly container: HTMLElement;
  /** Cadre qui défile autour de la partition (absent en mode compact). */
  private readonly frame?: HTMLElement;
  /**
   * Défilement et hauteur du cadre, et position de la partition dedans, gardés à jour par des écouteurs : les relire
   * au DOM à chaque pas forçait une mise en page (lente sur la tablette pendant la lecture).
   */
  private frameScroll = 0;
  private frameHeight = 0;
  private sheetTop = 0;

  /**
   * `compact` : sans titre, compositeur ni curseur (accord isolé du mode entraînement) ; `onSheet` : partition lue,
   * pas encore dessinée (écran Corriger).
   */
  constructor(
    container: HTMLElement,
    private readonly options: { compact?: boolean; onSheet?: (sheet: MusicSheet) => void } = {},
  ) {
    const full = !options.compact;
    // OSMD fait sa page aussi large que son conteneur, barre de défilement verticale comprise : dans le cadre qui
    // défile, la page dépassait de la largeur de cette barre (défilement horizontal de ~15 px). Il dessine donc dans un
    // conteneur intérieur, sans barre, et c'est le cadre autour qui défile.
    if (full) {
      const sheet = document.createElement('div');
      sheet.className = 'score-sheet';
      container.append(sheet);
      this.container = sheet;
      this.frame = container;
      container.addEventListener('scroll', () => (this.frameScroll = container.scrollTop), { passive: true });
      new ResizeObserver(() => (this.frameHeight = container.clientHeight)).observe(container);
    } else {
      this.container = container;
    }
    this.osmd = new OpenSheetMusicDisplay(this.container, {
      autoResize: true,
      backend: 'svg',
      drawTitle: full,
      drawSubtitle: full,
      drawComposer: full,
      drawPartNames: full,
      drawMeasureNumbers: full,
      // Suivi du curseur fait par l'app (`revealCursor`) : celui d'OSMD relançait un défilement animé à chaque pas,
      // et à chaque pas d'un saut de mesure, ce qui saccadait la lecture sur la tablette.
      followCursor: false,
      // Un rendu recrée tous les dessins, y compris ceux qu'OSMD lance seul (autoResize) : on repeint les couleurs.
      onRender: () => {
        // Rendu lancé par OSMD seul (autoResize) : réajuster l'étirement juste après, hors de ce rappel.
        if (!this.rendering) requestAnimationFrame(() => this.adjustStretch() && this.osmd.render());
        this.afterRender();
      },
    });
  }

  /** Après chaque rendu : recentrage (mode compact) et dessins de l'app repeints (boucle, mains, couleurs, noms). */
  private afterRender(): void {
    if (this.frame) this.sheetTop = this.container.offsetTop;
    if (this.options.compact) this.centerContent();
    this.drawLoopZone();
    this.paintHands();
    this.repaintMarks();
    this.paintSelection();
    this.drawNoteNames();
  }

  /** Charge une partition (texte MusicXML, ou fichier .musicxml/.xml/.mxl) puis l'affiche, curseur au début. */
  async load(content: string | Blob, title?: string): Promise<RenderTimings> {
    this.loaded = false;
    this.cancelPendingZoom();
    this.marks.clear();
    this.dynamicsMap = undefined;
    this.loopRange = undefined; // une boucle ne vaut que pour la partition où elle a été posée
    const t0 = performance.now();
    await this.osmd.load(content, title);
    this.options.onSheet?.(this.osmd.Sheet);
    const t1 = performance.now();
    const rules = this.osmd.EngravingRules;
    rules.StretchLastSystemLine = false;
    // Nom d'instrument devant les portées seulement s'il y en a plusieurs : seul, « Piano » décale la partition sans rien apprendre.
    rules.RenderPartNames = !this.options.compact && this.osmd.Sheet.Instruments.length > 1;
    this.renderFitted();
    const t2 = performance.now();
    this.loaded = true;
    if (!this.options.compact) {
      this.osmd.cursor.reset();
      this.osmd.cursor.show();
      this.revealCursor();
    }
    return { loadMs: t1 - t0, renderMs: t2 - t1 };
  }

  /**
   * Mode compact (accord isolé) : OSMD dessine contre sa marge gauche, la page restant vide à droite.
   * On décale le dessin pour centrer son contenu réel dans le cadre.
   */
  private centerContent(): void {
    const svg = this.container.querySelector('svg');
    if (!svg) return;
    svg.style.transform = '';
    const frame = svg.getBoundingClientRect();
    const boxes = [...svg.children]
      .map((child) => child.getBoundingClientRect())
      .filter((box) => box.width > 0);
    if (boxes.length === 0) return;
    const left = Math.min(...boxes.map((box) => box.left));
    const right = Math.max(...boxes.map((box) => box.right));
    const shift = frame.left + frame.width / 2 - (left + right) / 2;
    svg.style.transform = `translateX(${shift.toFixed(1)}px)`;
  }

  /** Rend la partition, puis une seconde fois si l'étirement de sa dernière ligne doit changer. */
  private renderFitted(): void {
    this.rendering = true;
    try {
      this.osmd.render();
      if (this.adjustStretch()) this.osmd.render();
    } finally {
      this.rendering = false;
    }
  }

  /**
   * Une partition qui tient sur une seule ligne est étirée sur toute la largeur (sinon OSMD la laisse courte, calée à
   * gauche) ; au-delà, la dernière ligne garde sa largeur naturelle, pour ne pas étirer une ou deux mesures finales.
   * Renvoie true si le réglage a changé (un nouveau rendu est alors nécessaire).
   */
  private adjustStretch(): boolean {
    if (this.options.compact) return false; // accord isolé de l'entraînement : pas d'étirement
    const pages = this.osmd.GraphicSheet?.MusicPages ?? [];
    const systems = pages.reduce((count, page) => count + page.MusicSystems.length, 0);
    const stretch = systems === 1;
    if (systems === 0 || this.osmd.EngravingRules.StretchLastSystemLine === stretch) return false;
    this.osmd.EngravingRules.StretchLastSystemLine = stretch;
    return true;
  }

  get isLoaded(): boolean {
    return this.loaded;
  }

  /**
   * Avance d'une position. Avec une boucle active, dépasser sa dernière mesure ramène au début de sa première :
   * renvoie alors true (un passage de la boucle vient de se terminer).
   */
  next(): boolean {
    if (!this.loaded || this.osmd.cursor.Iterator.EndReached) return false;
    this.osmd.cursor.next();
    if (this.loopRange && (this.atEnd || this.currentMeasure > this.loopRange.to)) {
      this.goToMeasure(this.loopRange.from);
      return true;
    }
    this.revealCursor();
    return false;
  }

  /** Revient au point de départ : début de la boucle si elle est active, sinon début de la partition. */
  restart(): void {
    if (this.loopRange) this.goToMeasure(this.loopRange.from);
    else this.reset();
  }

  /**
   * Numéros des mesures tels qu'imprimés (rang dans le fichier → numéro) : une levée porte le 0, la mesure suivante
   * le 1. L'app compte toujours en numéros imprimés (ligne d'état, boucle, mesures à retravailler, réglages).
   */
  private get measureNumbers(): number[] {
    return this.loaded ? this.osmd.Sheet.SourceMeasures.map((measure) => measure.getPrintedMeasureNumber()) : [];
  }

  /** Rang dans le fichier de la mesure de numéro `measure` (la première qui le porte, sinon la suivante). */
  private indexOfMeasure(measure: number): number {
    const numbers = this.measureNumbers;
    const exact = numbers.indexOf(measure);
    if (exact >= 0) return exact;
    const after = numbers.findIndex((number) => number > measure);
    return after >= 0 ? after : numbers.length - 1;
  }

  /** Place le curseur sur la première position de la mesure de numéro `measure`. */
  goToMeasure(measure: number): void {
    if (this.loaded) this.goToMeasureIndex(this.indexOfMeasure(measure));
  }

  /** Place le curseur au début de la mesure de rang `index` dans le fichier (la première fois qu'elle est jouée). */
  goToMeasureIndex(index: number): void {
    if (!this.loaded) return;
    const cursor = this.osmd.cursor;
    cursor.reset();
    while (!cursor.Iterator.EndReached && cursor.Iterator.CurrentMeasureIndex < index) cursor.next();
    this.revealCursor();
  }

  /** Numéros de la première et de la dernière mesure (0 et n avec une levée, 1 et n sinon). */
  get measureRange(): { first: number; last: number } {
    const numbers = this.measureNumbers;
    return numbers.length ? { first: Math.min(...numbers), last: Math.max(...numbers) } : { first: 1, last: 1 };
  }

  get loop(): { from: number; to: number } | undefined {
    return this.loopRange;
  }

  /** Active la boucle sur les mesures `from` à `to` (bornes remises dans l'ordre et dans la partition), ou la retire. */
  setLoop(range: { from: number; to: number } | undefined): void {
    if (range) {
      const { first, last } = this.measureRange;
      const clamp = (measure: number) => Math.min(Math.max(first, Math.round(measure)), last);
      const [from, to] = [clamp(range.from), clamp(range.to)].sort((a, b) => a - b);
      this.loopRange = { from, to };
    } else {
      this.loopRange = undefined;
    }
    if (this.loaded) this.drawLoopZone();
  }

  /** Surligne un passage sans le mettre en boucle ; sans argument, la boucle (s'il y en a une) revient. */
  preview(range: { from: number; to: number } | undefined): void {
    if (range?.from === this.previewRange?.from && range?.to === this.previewRange?.to) return;
    this.previewRange = range;
    if (this.loaded) this.drawLoopZone();
  }

  /** Numéro imprimé de la mesure de rang `index` dans le fichier. */
  measureNumber(index: number): number {
    return this.measureNumbers[index];
  }

  /** Surligne les mesures de la boucle, derrière la partition : un cadre par ligne de partition (système), toutes portées comprises. */
  private drawLoopZone(): void {
    for (const zone of this.container.querySelectorAll('.loop-zone')) zone.remove();
    const range = this.previewRange ?? this.loopRange;
    if (!range || !this.osmd.GraphicSheet) return;
    const measures = this.osmd.GraphicSheet.MeasureList;
    // Cadres des mesures de la boucle, regroupés par système (une boucle peut s'étendre sur plusieurs lignes).
    const systems = new Map<unknown, { svg: SVGSVGElement; boxes: DOMRect[]; left: number; right: number }>();
    const numbers = this.measureNumbers;
    for (let index = 0; index < measures.length; index++) {
      if (numbers[index] < range.from || numbers[index] > range.to) continue;
      for (const measure of measures[index] ?? []) {
        const group = measure?.getSVGGElement?.();
        const svg = group?.ownerSVGElement;
        if (!group || !svg) continue;
        const key = measure.ParentStaffLine?.ParentMusicSystem ?? group;
        const system = systems.get(key) ?? { svg, boxes: [], left: Infinity, right: -Infinity };
        system.boxes.push(group.getBBox());
        // À gauche et à droite, les barres de mesure : le dessin déborde sur la mesure voisine (liaisons).
        const x = measure.PositionAndShape.AbsolutePosition.x;
        system.left = Math.min(system.left, x * SVG_UNITS);
        system.right = Math.max(system.right, (x + measure.PositionAndShape.Size.width) * SVG_UNITS);
        systems.set(key, system);
      }
    }
    for (const { svg, boxes, left, right } of systems.values()) {
      const top = Math.min(...boxes.map((box) => box.y));
      const bottom = Math.max(...boxes.map((box) => box.y + box.height));
      const zone = document.createElementNS(SVG_NS, 'rect');
      zone.classList.add('loop-zone');
      zone.setAttribute('x', String(left));
      zone.setAttribute('y', String(top - 4));
      zone.setAttribute('width', String(right - left));
      zone.setAttribute('height', String(bottom - top + 8));
      zone.setAttribute('rx', '4');
      svg.insertBefore(zone, svg.firstChild);
    }
  }


  /**
   * Va au début d'une mesure dans l'ordre de jeu (reprises dépliées) : `delta` -1 la précédente, 0 le début de la
   * mesure en cours, +1 la suivante. Avec une boucle, reste dans ses mesures. Renvoie le numéro imprimé de la mesure
   * atteinte (undefined si la partition n'est pas chargée).
   */
  moveMeasure(delta: number): number | undefined {
    if (!this.loaded) return undefined;
    const numbers = this.measureNumbers;
    const here = this.atEnd ? Infinity : this.playedTime;
    const cursor = this.osmd.cursor;
    cursor.reset();
    // Parcours sans bouger le curseur : rang de chaque pas (nombre de next() depuis le début), débuts de mesure.
    const iterator = cursor.Iterator.clone();
    const starts: { step: number; measure: number }[] = [];
    let current = 0;
    let previous: { index: number; source: number } | undefined;
    for (let step = 0; !iterator.EndReached && step < 100_000; step++) {
      const index = iterator.CurrentMeasureIndex;
      const source = iterator.CurrentSourceTimestamp.RealValue;
      // Nouvelle mesure : autre mesure du fichier, ou retour en arrière dans la même (reprise d'une seule mesure).
      if (!previous || index !== previous.index || source <= previous.source) starts.push({ step, measure: numbers[index] });
      if (iterator.CurrentEnrolledTimestamp.RealValue <= here + 1e-6) current = starts.length - 1;
      previous = { index, source };
      iterator.moveToNextVisibleVoiceEntry(false);
    }
    const allowed = this.loopRange
      ? starts.filter(({ measure }) => measure >= this.loopRange!.from && measure <= this.loopRange!.to)
      : starts;
    if (allowed.length === 0) return undefined;
    // Position dans les mesures permises : la dernière qui commence au plus tard ici.
    const currentStart = starts[current];
    let position = 0;
    allowed.forEach((start, index) => {
      if (start.step <= (currentStart?.step ?? 0)) position = index;
    });
    const target = allowed[Math.min(Math.max(position + delta, 0), allowed.length - 1)];
    for (let step = 0; step < target.step; step++) cursor.next();
    this.revealCursor();
    return target.measure;
  }

  previous(): void {
    if (!this.loaded || this.osmd.cursor.Iterator.FrontReached) return;
    this.osmd.cursor.previous();
    this.revealCursor();
  }

  reset(): void {
    if (!this.loaded) return;
    this.osmd.cursor.reset();
    this.revealCursor();
  }

  /**
   * Notes à jouer à la position du curseur (les deux mains). Les notes hors des 88 touches sont écartées : ni
   * demandées, ni jugées, ni jouées (un pas qui n'a qu'elles passe comme un silence).
   */
  currentStep(): StepNote[] {
    if (!this.loaded || this.atEnd) return [];
    return this.osmd.cursor
      .GNotesUnderCursor()
      .filter((graphicalNote) => isPlayable(graphicalNote.sourceNote) && isOnPiano(midiOf(graphicalNote)))
      .map((graphicalNote) => ({
        midi: midiOf(graphicalNote),
        hand: handOf(graphicalNote.sourceNote),
        note: graphicalNote.sourceNote,
        durationWhole: soundingLength(graphicalNote.sourceNote),
        roll: rollOf(graphicalNote.sourceNote),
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
    // Barres de croches et hampes qu'elles relient : dessinées hors du groupe de la note, mais nommées d'après lui
    // (« vf-auto12-stem », « vf-auto12-beam0 »).
    const joined = new Map<string, Element[]>();
    for (const shape of this.container.querySelectorAll('.vf-measure > .vf-stem, .vf-measure > .vf-beam')) {
      const owner = shape.id.replace(/-(stem|beam\d*)$/, '');
      joined.set(owner, [...(joined.get(owner) ?? []), shape]);
    }
    for (const voiceEntry of this.drawnVoiceEntries()) {
      const first = voiceEntry.notes[0] as DrawnNote | undefined;
      const group = first?.getSVGGElement?.();
      if (!first || !group) continue;
      const shapes = [group, ...(joined.get(group.id) ?? [])];
      for (const shape of shapes) shape.classList.remove(...Object.values(HAND_CLASSES));
      this.markClefChange(first, group);
      const hand = handOf(first.sourceNote);
      if (this.handColors && hand) for (const shape of shapes) shape.classList.add(HAND_CLASSES[hand]);
    }
  }

  /**
   * Clé qui change en cours de mesure : OSMD la dessine avec les altérations de la note suivante ; repérée ici (le
   * dessin le plus large du groupe), elle reste noire comme les autres clés quand les mains sont colorées.
   */
  private markClefChange(note: DrawnNote, group: Element): void {
    if (!note.vfnote?.[0].modifiers?.some((modifier) => modifier.getCategory?.() === 'notesubgroup')) return;
    const shapes = [...group.querySelectorAll<SVGPathElement>('.vf-modifiers > path')];
    if (!shapes.length) return;
    const width = (shape: SVGPathElement) => shape.getBBox().width;
    shapes.reduce((widest, shape) => (width(shape) > width(widest) ? shape : widest)).classList.add('clef-change');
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

  /** Place le curseur sur la première position à partir de l'instant `time` (en rondes depuis le début). */
  goToTime(time: number): void {
    if (!this.loaded) return;
    const cursor = this.osmd.cursor;
    cursor.reset();
    while (!cursor.Iterator.EndReached && cursor.Iterator.CurrentSourceTimestamp.RealValue < time - 1e-6) cursor.next();
    this.revealCursor();
  }

  /**
   * Fait défiler le cadre pour que le curseur reste visible, seulement quand il sort de la zone affichée (en
   * pratique, au changement de ligne) : sa ligne est alors placée près du haut, pour voir la suite. La position du
   * curseur est lue dans son style (posé par OSMD), sans mesure de mise en page à chaque pas.
   */
  private revealCursor(): void {
    const frame = this.frame;
    const element = this.osmd.cursor?.cursorElement;
    if (!frame || !element || element.style.display === 'none') return;
    const top = this.sheetTop + (parseFloat(element.style.top) || 0);
    const height = parseFloat(element.style.height) || 0;
    const viewTop = this.frameScroll;
    const viewHeight = this.frameHeight;
    if (viewHeight === 0) return;
    if (top >= viewTop && top + height <= viewTop + viewHeight) return;
    const margin = Math.max(0, Math.min(viewHeight * 0.1, (viewHeight - height) / 2));
    frame.scrollTo({ top: Math.max(0, top - margin), behavior: 'smooth' });
  }

  /**
   * Note (ou silence) dessinée sous un point de l'écran, par exemple un toucher : sa main et son instant de début
   * (en rondes). Rien si le point est loin de toute note.
   */
  noteAt(clientX: number, clientY: number): { hand: Hand; time: number; note: Note } | undefined {
    const sheet = this.osmd.GraphicSheet;
    if (!this.loaded || !sheet) return undefined;
    const point = sheet.svgToOsmd(sheet.domToSvg(new PointF2D(clientX, clientY)));
    // Recherche parmi toutes les notes et tous les silences dessinés (GetNearestNote d'OSMD ignore les silences).
    // Unités OSMD : ~ un interligne ; au-delà de quelques-unes, le toucher n'était sur aucune note.
    let nearest: GraphicalNote | undefined;
    let best = Infinity;
    for (const voiceEntry of this.drawnVoiceEntries()) {
      for (const graphicalNote of voiceEntry.notes) {
        const position = graphicalNote.PositionAndShape.AbsolutePosition;
        const dx = position.x - point.x;
        const dy = position.y - point.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 5) continue;
        const distance = dx * dx + dy * dy;
        if (distance < best) {
          best = distance;
          nearest = graphicalNote;
        }
      }
    }
    if (!nearest?.sourceNote) return undefined;
    return { hand: handOfDrawn(nearest) ?? 'right', time: nearest.sourceNote.getAbsoluteTimestamp().RealValue, note: nearest.sourceNote };
  }

  /**
   * Rang dans le fichier de la mesure dessinée sous un point de l'écran ; rien si le point est hors de la partition
   * (titre, marges).
   */
  measureIndexAt(clientX: number, clientY: number): number | undefined {
    const sheet = this.osmd.GraphicSheet;
    if (!this.loaded || !sheet) return undefined;
    const point = sheet.svgToOsmd(sheet.domToSvg(new PointF2D(clientX, clientY)));
    let nearest: number | undefined;
    let best = MEASURE_REACH;
    sheet.MeasureList.forEach((staves, index) => {
      for (const measure of staves) {
        const box = measure?.PositionAndShape;
        if (!box) continue;
        const { x, y } = box.AbsolutePosition;
        if (point.x < x || point.x > x + box.Size.width) continue;
        // Distance aux lignes de la portée (4 interlignes de haut), pour choisir la bonne ligne de la partition.
        const distance = Math.max(y - point.y, point.y - (y + 4), 0);
        if (distance < best) {
          best = distance;
          nearest = index;
        }
      }
    });
    return nearest;
  }

  /** Surligne les notes et silences d'une main entre deux instants (en rondes), ou des notes précises ; sans argument, efface. */
  setSelection(selection?: { hand: Hand; from: number; to: number } | Set<Note>): void {
    this.selection = selection;
    if (this.loaded) this.paintSelection();
  }

  private paintSelection(): void {
    for (const element of this.container.querySelectorAll('.note-selected')) element.classList.remove('note-selected');
    const selection = this.selection;
    if (!selection) return;
    for (const voiceEntry of this.drawnVoiceEntries()) {
      const first = voiceEntry.notes[0];
      if (!first) continue;
      const chosen = selection instanceof Set ? selection : undefined;
      if (chosen) {
        if (!voiceEntry.notes.some(({ sourceNote }) => chosen.has(sourceNote))) continue;
      } else if (!(selection instanceof Set)) {
        if (handOfDrawn(first) !== selection.hand) continue;
        const time = first.sourceNote.getAbsoluteTimestamp().RealValue;
        if (time < selection.from - 1e-6 || time >= selection.to - 1e-6) continue;
      }
      const heads = noteheadsOf(voiceEntry.notes);
      for (const graphicalNote of voiceEntry.notes as DrawnNote[]) {
        if (chosen && !chosen.has(graphicalNote.sourceNote)) continue;
        const element = graphicalNote.sourceNote.isRest() ? graphicalNote.getSVGGElement?.() : heads.get(graphicalNote);
        element?.classList.add('note-selected');
      }
    }
  }

  /** Tempo constant : celui du début partout, sans les changements écrits. */
  steadyTempo = false;

  /** La partition change-t-elle de tempo en route ? */
  get hasTempoChanges(): boolean {
    if (!this.loaded) return false;
    const start = this.osmd.Sheet.DefaultStartTempoInBpm;
    return this.osmd.Sheet.TimestampSortedTempoExpressionsList.some(
      (tempo) => !!tempo.ContinuousTempo || (!!tempo.PlaybackTempoInBpm && Math.abs(tempo.PlaybackTempoInBpm - start) >= 1),
    );
  }

  /** Tempo à la position du curseur, en noires par minute (changements de la partition compris, sauf tempo constant). */
  get currentBpm(): number {
    if (!this.loaded) return DEFAULT_BPM;
    if (this.steadyTempo) return this.osmd.Sheet.DefaultStartTempoInBpm || DEFAULT_BPM;
    const bpm = this.osmd.cursor.Iterator.CurrentBpm || this.osmd.Sheet.DefaultStartTempoInBpm;
    return bpm > 0 ? bpm : DEFAULT_BPM;
  }

  /**
   * Durée, en rondes, entre la position du curseur et la suivante (sans bouger le curseur). En fin de partition
   * ou de boucle : ce qui reste de la mesure en cours.
   */
  stepLengthWhole(): number {
    if (!this.loaded || this.atEnd) return 0;
    const iterator = this.osmd.cursor.Iterator;
    const measure = iterator.CurrentMeasure;
    const restOfMeasure =
      measure.AbsoluteTimestamp.RealValue + measure.Duration.RealValue - iterator.CurrentSourceTimestamp.RealValue;
    const next = iterator.clone();
    next.moveToNext();
    const leavesLoop = !!this.loopRange && this.measureNumbers[next.CurrentMeasureIndex] > this.loopRange.to;
    if (next.EndReached || leavesLoop) return restOfMeasure > 0 ? restOfMeasure : 0.25;
    const length = next.CurrentEnrolledTimestamp.RealValue - iterator.CurrentEnrolledTimestamp.RealValue;
    return length > 0 ? length : 0.25;
  }

  /** Instant joué du curseur, en rondes depuis le début, reprises dépliées : il recule quand une boucle recommence. */
  get playedTime(): number {
    return this.loaded ? this.osmd.cursor.Iterator.CurrentEnrolledTimestamp.RealValue : 0;
  }

  /** Nuances de la partition (marques p, mf, f… et soufflets), lues une fois par chargement. */
  private get dynamics(): DynamicsMap {
    if (this.dynamicsMap) return this.dynamicsMap;
    const sheet = this.osmd.Sheet;
    const staves = sheet.Staves;
    const marks: DynamicMark[] = [];
    const hairpins: Hairpin[] = [];
    for (const measure of sheet.SourceMeasures) {
      measure.StaffLinkedExpressions.forEach((expressions, staff) => {
        for (const expression of expressions) {
          const time = expression.AbsoluteTimestamp.RealValue;
          const level = expression.InstantaneousDynamic && levelFromName(expression.InstantaneousDynamic.DynamicExpression);
          if (level) marks.push({ time, staff, level });
          const wedge = expression.StartingContinuousDynamic;
          const end = wedge?.EndMultiExpression?.AbsoluteTimestamp.RealValue;
          if (wedge && end !== undefined && end > time) {
            hairpins.push({ start: time, end, staff, kind: wedge.DynamicType === 0 ? 'cresc' : 'dim' });
          }
        }
      });
    }
    const groups = sheet.Instruments.map((instrument) => instrument.Staves.map((staff) => staves.indexOf(staff)));
    this.dynamicsMap = new DynamicsMap(marks, hairpins, groups);
    return this.dynamicsMap;
  }

  /** La partition porte-t-elle des nuances ? */
  get hasDynamics(): boolean {
    return this.loaded && !this.dynamics.isEmpty;
  }

  /** Nuance demandée pour une note de la partition (rien avant la première nuance écrite). */
  dynamicOf(note: Note): DynamicTarget | undefined {
    if (!this.loaded) return undefined;
    const staff = this.osmd.Sheet.Staves.indexOf(note.ParentStaff);
    return this.dynamics.at(note.getAbsoluteTimestamp().RealValue, staff);
  }

  /** Position du curseur en rondes depuis le début, sans déplier les reprises (pour `goToTime`). */
  get sourceTime(): number {
    return this.loaded ? this.osmd.cursor.Iterator.CurrentSourceTimestamp.RealValue : 0;
  }

  /** Chiffrage de la mesure sous le curseur (4/4 par défaut). */
  get timeSignature(): { beats: number; beatType: number } {
    const signature = this.loaded ? this.osmd.cursor.Iterator.CurrentMeasure?.ActiveTimeSignature : undefined;
    return signature ? { beats: signature.Numerator, beatType: signature.Denominator } : { beats: 4, beatType: 4 };
  }

  /**
   * Temps de la mesure qui tombent pendant le pas sous le curseur : leur décalage depuis le début du pas (en rondes),
   * et s'il s'agit du premier temps. Sert au métronome.
   */
  beatsInStep(): { offset: number; downbeat: boolean }[] {
    if (!this.loaded || this.atEnd) return [];
    const iterator = this.osmd.cursor.Iterator;
    const measure = iterator.CurrentMeasure;
    const beat = 1 / this.timeSignature.beatType;
    const position = iterator.CurrentSourceTimestamp.RealValue - measure.AbsoluteTimestamp.RealValue;
    const end = Math.min(position + this.stepLengthWhole(), measure.Duration.RealValue);
    const beats: { offset: number; downbeat: boolean }[] = [];
    for (let time = Math.ceil(position / beat - 1e-6) * beat; time < end - 1e-6; time += beat) {
      beats.push({ offset: time - position, downbeat: time < 1e-6 });
    }
    return beats;
  }

  /** Numéro imprimé de la mesure sous le curseur. */
  get currentMeasure(): number {
    if (!this.loaded) return 0;
    const index = this.osmd.cursor.Iterator.CurrentMeasureIndex;
    return this.measureNumbers[index] ?? index + 1;
  }

  get atEnd(): boolean {
    return this.loaded && this.osmd.cursor.Iterator.EndReached;
  }

  get zoom(): number {
    return this.pendingZoom ?? this.osmd.Zoom;
  }

  private pendingZoom?: number;
  private zoomTimer?: number;

  /**
   * Change le zoom (borné) et redessine la partition. Un rendu complet prend plusieurs secondes sur la tablette pour une
   * grande partition : la partition affichée est d'abord agrandie telle quelle (aperçu immédiat), et le rendu n'a lieu
   * qu'une fois les clics de zoom terminés.
   */
  setZoom(value: number): void {
    const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 10) / 10));
    if (!this.loaded || this.options.compact) {
      this.cancelPendingZoom();
      this.osmd.Zoom = zoom;
      if (this.loaded) this.renderFitted(); // les couleurs sont repeintes par onRender
      return;
    }
    this.pendingZoom = zoom;
    const scale = zoom / this.osmd.Zoom;
    // Aperçu : chaque élément (pages, curseur, zone de boucle) agrandi depuis le coin du cadre, pas depuis le sien.
    const frame = this.container.getBoundingClientRect();
    for (const child of this.container.children) {
      const element = child as HTMLElement | SVGElement;
      element.style.transform = '';
      if (scale === 1) continue;
      const box = element.getBoundingClientRect();
      const x = box.left - frame.left + this.container.scrollLeft;
      const y = box.top - frame.top + this.container.scrollTop;
      element.style.transformOrigin = '0 0';
      element.style.transform = `translate(${x * (scale - 1)}px, ${y * (scale - 1)}px) scale(${scale})`;
    }
    clearTimeout(this.zoomTimer);
    this.zoomTimer = window.setTimeout(() => {
      const target = this.pendingZoom;
      this.cancelPendingZoom();
      if (target === undefined || target === this.osmd.Zoom) return;
      this.osmd.Zoom = target;
      this.renderFitted();
    }, ZOOM_SETTLE_MS);
  }

  /** Abandonne un zoom en attente de rendu et retire son aperçu. */
  private cancelPendingZoom(): void {
    clearTimeout(this.zoomTimer);
    this.pendingZoom = undefined;
    for (const child of this.container.children) (child as HTMLElement | SVGElement).style.transform = '';
  }

  zoomIn(): void {
    this.setZoom(this.zoom + ZOOM_STEP);
  }

  zoomOut(): void {
    this.setZoom(this.zoom - ZOOM_STEP);
  }
}
