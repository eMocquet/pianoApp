import { updateScore } from '../../storage/library';
import type { ScoreSettings } from '../../storage/score-entry';

/** Réglages sans la mesure du curseur, qui change sans cesse pendant le jeu. */
const withoutMeasure = (settings: ScoreSettings) => JSON.stringify({ ...settings, measure: undefined });

/** Réglages de la partition, enregistrés dans sa fiche peu après chaque changement (et en quittant la page). */
export class SettingsSaver {
  private lastSaved = '';
  private timer: number | undefined;

  constructor(
    private readonly scoreId: string,
    private readonly page: {
      /** Partition affichée : rien n'est enregistré avant. */
      loaded: () => boolean;
      /** Lecture ou exercice en cours. */
      playing: () => boolean;
      current: () => ScoreSettings;
    },
  ) {
    window.addEventListener('pagehide', () => this.save());
  }

  /** Les réglages affichés sont ceux de la fiche (partition tout juste ouverte). */
  markSaved(): void {
    this.lastSaved = JSON.stringify(this.page.current());
  }

  save(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.page.loaded()) return;
    const settings = this.page.current();
    const json = JSON.stringify(settings);
    if (json === this.lastSaved) return;
    this.lastSaved = json;
    void updateScore(this.scoreId, (entry) => {
      entry.settings = settings;
    });
  }

  /**
   * Enregistre bientôt. À l'arrêt : une fois les changements finis. Pendant un exercice ou la lecture, appelé à chaque
   * pas : seulement si un réglage a changé (la mesure attend la pause), sans que les pas suivants repoussent l'échéance.
   */
  schedule(): void {
    if (this.page.playing()) {
      if (this.timer !== undefined || (this.lastSaved && withoutMeasure(this.page.current()) === withoutMeasure(JSON.parse(this.lastSaved)))) return;
    }
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.save(), 800);
  }
}
