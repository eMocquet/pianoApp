/**
 * Menu déroulant d'une barre d'outils : un bouton et son panneau (`.menu-panel` dans un `.menu-anchor`). Un choix le
 * referme, sauf les entrées de `keepOpen` ; un toucher ailleurs aussi. Échap reste à la page, qui sait ce qui est ouvert.
 */
export function setupMenu(toggle: HTMLButtonElement, panel: HTMLElement, keepOpen: HTMLElement[] = []): { close: () => void } {
  function close(): void {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }
  toggle.addEventListener('click', () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    // Bouton loin à droite d'un écran étroit : le panneau est ramené dans la page.
    panel.style.left = '0';
    const overflow = panel.getBoundingClientRect().right + 8 - document.documentElement.clientWidth;
    if (overflow > 0) panel.style.left = `${-overflow}px`;
    panel.querySelector<HTMLElement>('.menu-item')?.focus();
  });
  panel.addEventListener('click', (event) => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.menu-item');
    if (item && !keepOpen.includes(item)) close();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!panel.hidden && !toggle.parentElement!.contains(event.target as Node)) close();
  });
  return { close };
}
