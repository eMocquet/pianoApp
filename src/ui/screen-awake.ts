/**
 * Garde l'écran allumé tant qu'on le demande (API Screen Wake Lock de Chrome) : sans cela, la tablette se met en
 * veille pendant une lecture ou un exercice, faute de toucher l'écran. Chrome relâche le verrou quand la page est
 * cachée (autre appli, écran éteint à la main) : il est repris au retour si on le veut toujours.
 */
export class ScreenAwake {
  private wanted = false;
  private sentinel?: WakeLockSentinel;
  private requesting = false;

  constructor() {
    document.addEventListener('visibilitychange', () => void this.apply());
  }

  /** Vrai si le navigateur sait garder l'écran allumé. */
  static get isSupported(): boolean {
    return 'wakeLock' in navigator;
  }

  /** Demande (true) ou rend (false) l'écran allumé ; sans effet si rien ne change. */
  set(wanted: boolean): void {
    if (wanted === this.wanted) return;
    this.wanted = wanted;
    void this.apply();
  }

  private async apply(): Promise<void> {
    if (!ScreenAwake.isSupported) return;
    if (this.wanted && document.visibilityState === 'visible') {
      if ((this.sentinel && !this.sentinel.released) || this.requesting) return;
      this.requesting = true;
      try {
        this.sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Refusé (économie d'énergie, page pas au premier plan) : l'écran suivra le réglage de la tablette.
        this.sentinel = undefined;
      } finally {
        this.requesting = false;
      }
      // Plus voulu entre-temps : rendu tout de suite.
      if (!this.wanted) void this.release();
    } else if (!this.wanted) {
      await this.release();
    }
  }

  private async release(): Promise<void> {
    const sentinel = this.sentinel;
    this.sentinel = undefined;
    if (sentinel && !sentinel.released) await sentinel.release().catch(() => undefined);
  }
}
