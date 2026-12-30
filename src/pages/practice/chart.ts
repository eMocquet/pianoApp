import { $ } from '../../ui/dom';
import type { ScoreResult } from '../../storage/score-entry';

/** Outils communs aux graphiques du suivi de pratique : éléments SVG, infobulle, dates. */

export const dateFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'numeric' });
export const passDate = (result: ScoreResult) => new Date(result.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
export const passDateShort = (result: ScoreResult) => new Date(result.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
/** Date locale d'un jour du journal (« 2026-12-23 »). */
export const toDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export function svg(tag: string, attributes: Record<string, string | number>, text?: string): SVGElement {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

/** Largeur d'un graphique : celle de sa place, en pixels ; les textes gardent ainsi leur taille sur tous les écrans. */
export const chartWidth = (id: string) => Math.max(300, $(id).clientWidth);

export const newChart = (width: number, height: number, label: string) =>
  svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart-svg', role: 'img', 'aria-label': label });

/** Graduation « ronde » d'un axe en minutes : 4 lignes au plus. */
export const niceStep = (max: number) => [1, 2, 5, 10, 15, 20, 30, 60, 120, 180, 300].find((step) => max / step <= 4) ?? 600;
export const minutesTick = (min: number) => (min < 60 ? `${min}` : min % 60 ? `${Math.floor(min / 60)} h ${min % 60}` : `${min / 60} h`);

/** Barre posée sur `base`, bout arrondi en haut. */
export function barPath(x: number, base: number, width: number, height: number): string {
  const top = base - height;
  const r = Math.min(4, height, width / 2);
  return `M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + width - r} Q${x + width},${top} ${x + width},${top + r} V${base} Z`;
}

/** Infobulle près du pointeur (gardée dans la fenêtre). */
function showTip(event: PointerEvent, html: string): void {
  const tooltip = $('tooltip');
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  const { width, height } = tooltip.getBoundingClientRect();
  const x = Math.min(event.clientX + 14, innerWidth - width - 8);
  const y = event.clientY - height - 12 < 8 ? event.clientY + 16 : event.clientY - height - 12;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}

/**
 * Infobulle d'une zone : au survol à la souris ; au doigt, elle reste après le toucher, jusqu'au toucher suivant ou au
 * défilement. `html` reçoit l'abscisse du pointeur dans le dessin ; `leave` est appelé quand l'infobulle s'en va.
 */
export function bindTip(zone: SVGElement, html: (x: number) => string, leave?: () => void): void {
  const show = (event: PointerEvent) => {
    const chart = zone.ownerSVGElement!;
    const box = chart.getBoundingClientRect();
    showTip(event, html(((event.clientX - box.left) / box.width) * chart.viewBox.baseVal.width));
  };
  const hide = () => {
    $('tooltip').hidden = true;
    leave?.();
  };
  zone.addEventListener('pointermove', show);
  zone.addEventListener('pointerdown', (event) => {
    show(event);
    if (event.pointerType === 'mouse') return;
    const stop = new AbortController();
    const away = () => {
      stop.abort();
      hide();
    };
    // Après ce toucher-ci : le suivant ferme l'infobulle, avant d'ouvrir la sienne.
    setTimeout(() => {
      if (stop.signal.aborted) return;
      document.addEventListener('pointerdown', away, { capture: true, signal: stop.signal });
      document.addEventListener('scroll', away, { capture: true, signal: stop.signal });
    });
  });
  zone.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') hide();
  });
}

/** Tableau des chiffres d'un graphique. */
export const numbersTable = (heads: string[], rows: (string | number)[][]) =>
  `<table class="help-table"><thead><tr>${heads.map((head) => `<th>${head}</th>`).join('')}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((value) => `<td>${value}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;

/** Nom d'un passage sous un graphique ; sa date seule quand la place manque. */
export const passLabel = (index: number, result: ScoreResult, room: number) =>
  `${room < 280 ? '' : `passage ${index + 1} · `}${shortDate.format(new Date(result.date))}`;

/** Étiquettes de bout de ligne, écartées d'au moins 14 unités quand les valeurs sont proches. */
export function endLabels(chart: SVGElement, x: number, labels: { y: number; text: string }[]): void {
  labels.sort((a, b) => a.y - b.y);
  labels.forEach((label, i) => {
    if (i > 0) label.y = Math.max(label.y, labels[i - 1].y + 14);
    chart.append(svg('text', { x, y: label.y, class: 'end-label' }, label.text));
  });
}
