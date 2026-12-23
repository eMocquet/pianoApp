/**
 * Comparaison des notes jouées avec un pas de la partition (une position du curseur), sans rien afficher :
 * logique pure, testable seule.
 *
 * Règles (mode attente) :
 * - un pas est réussi quand chacune de ses notes a été enfoncée depuis le début du pas, dans n'importe quel ordre
 *   (un accord peut être arpégé, et rien n'oblige à tenir les premières notes) ;
 * - une note attendue enfoncée est « juste » (vert) si aucune fausse note n'a été jouée sur ce pas avant elle,
 *   « juste après erreur » (orange) sinon ;
 * - une note qui n'est pas attendue est une fausse note : les notes encore à trouver passent en rouge ;
 * - réenfoncer une note déjà trouvée sur ce pas ne compte ni juste ni fausse.
 */

export type PressResult =
  | { kind: 'hit'; midi: number; late: boolean; complete: boolean }
  | { kind: 'wrong'; midi: number }
  | { kind: 'repeat'; midi: number };

export interface PracticeStats {
  /** Notes justes du premier coup. */
  hits: number;
  /** Notes justes trouvées après une fausse note sur le même pas. */
  lateHits: number;
  /** Fausses notes enfoncées. */
  wrongs: number;
}

export class StepMatcher {
  private expected = new Set<number>();
  private found = new Set<number>();
  private hadError = false;
  private counting = true;
  private readonly totals: PracticeStats = { hits: 0, lateHits: 0, wrongs: 0 };

  /**
   * Commence un pas avec les notes attendues (numéros MIDI, doublons ignorés). `hadError` : une fausse note a déjà été
   * jouée sur ce pas (ses notes compteront « après erreur ») ; `counting` faux : notes justes non comptées (passage
   * rejoué après une reprise de mesure ; les fausses notes, elles, comptent toujours).
   */
  start(expected: Iterable<number>, options: { hadError?: boolean; counting?: boolean } = {}): void {
    this.expected = new Set(expected);
    this.found.clear();
    this.hadError = options.hadError ?? false;
    this.counting = options.counting ?? true;
  }

  press(midi: number): PressResult {
    if (!this.expected.has(midi)) {
      this.hadError = true;
      this.totals.wrongs++;
      return { kind: 'wrong', midi };
    }
    if (this.found.has(midi)) return { kind: 'repeat', midi };
    this.found.add(midi);
    // Note rejouée après une reprise de mesure : ni juste ni après erreur.
    if (this.counting && this.hadError) this.totals.lateHits++;
    else if (this.counting) this.totals.hits++;
    return { kind: 'hit', midi, late: this.hadError, complete: this.isComplete };
  }

  /** Notes du pas pas encore trouvées, en numéros MIDI croissants. */
  get remaining(): number[] {
    return [...this.expected].filter((midi) => !this.found.has(midi)).sort((a, b) => a - b);
  }

  get isComplete(): boolean {
    return this.expected.size > 0 && this.found.size === this.expected.size;
  }

  get stats(): PracticeStats {
    return { ...this.totals };
  }

  resetStats(): void {
    this.totals.hits = 0;
    this.totals.lateHits = 0;
    this.totals.wrongs = 0;
  }
}
