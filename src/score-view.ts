import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';

/** Durées mesurées au dernier chargement, pour juger des performances (notamment sur la Tab A8). */
export interface RenderTimings {
  loadMs: number;
  renderMs: number;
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

  constructor(container: HTMLElement) {
    this.osmd = new OpenSheetMusicDisplay(container, {
      autoResize: true,
      backend: 'svg',
      drawTitle: true,
      drawComposer: true,
      followCursor: true,
    });
  }

  /** Charge une partition (texte MusicXML, ou fichier .musicxml/.xml/.mxl) puis l'affiche, curseur au début. */
  async load(content: string | Blob, title?: string): Promise<RenderTimings> {
    this.loaded = false;
    const t0 = performance.now();
    await this.osmd.load(content, title);
    const t1 = performance.now();
    this.osmd.render();
    const t2 = performance.now();
    this.loaded = true;
    this.osmd.cursor.reset();
    this.osmd.cursor.show();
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
    if (this.loaded) this.osmd.render();
  }

  zoomIn(): void {
    this.setZoom(this.zoom + ZOOM_STEP);
  }

  zoomOut(): void {
    this.setZoom(this.zoom - ZOOM_STEP);
  }
}
