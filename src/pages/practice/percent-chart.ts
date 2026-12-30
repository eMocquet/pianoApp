import type { ScoreResult } from '../../storage/score-entry';
import { $ } from '../../ui/dom';
import { bindTip, chartWidth, endLabels, newChart, numbersTable, passDate, passDateShort, passLabel, svg } from './chart';

/** Courbes en pour cent des passages d'une partition, de 0 à 100 % : justesse, rythme, nuances. */

export interface PercentSeries {
  label: string;
  className: string;
  /** Valeur d'un passage ; aucune : la courbe saute ce passage. */
  value: (result: ScoreResult) => number | undefined;
}

export interface PercentChart {
  /** Début des identifiants de la page : `<id>-chart`, `<id>-legend`, `<id>-table`. */
  id: string;
  label: string;
  series: PercentSeries[];
  /** Détail ajouté à l'infobulle d'un passage. */
  note?: (result: ScoreResult) => string;
}

/** Dessine les passages qui ont au moins une valeur ; renvoie false, sans rien dessiner, s'il n'y en a aucun. */
export function renderPercentChart({ id, label, series, note }: PercentChart, results: ScoreResult[]): boolean {
  const passes = results.map((result, index) => ({ result, index })).filter(({ result }) => series.some(({ value }) => value(result) !== undefined));
  const n = passes.length;
  if (n === 0) return false;
  const width = chartWidth(`${id}-chart`);
  const height = 240;
  const pad = { left: 48, right: 150, top: 14, bottom: 30 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const x = (i: number) => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (percent: number) => pad.top + plotH - (percent / 100) * plotH;
  const chart = newChart(width, height, label);
  for (const percent of [0, 25, 50, 75, 100]) {
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y(percent), y2: y(percent), class: percent ? 'grid' : 'axis' }));
    chart.append(svg('text', { x: pad.left - 6, y: y(percent) + 4, class: 'tick', 'text-anchor': 'end' }, `${percent} %`));
  }
  for (const i of n === 1 ? [0] : [0, n - 1]) {
    const text = passLabel(passes[i].index, passes[i].result, plotW);
    chart.append(svg('text', { x: x(i), y: height - 10, class: 'tick', 'text-anchor': n === 1 ? 'middle' : i === 0 ? 'start' : 'end' }, text));
  }
  const present = series.filter(({ value }) => passes.some(({ result }) => value(result) !== undefined));
  const labels: { y: number; text: string }[] = [];
  for (const { label: name, className, value } of present) {
    const points = passes.map(({ result }, i) => ({ percent: value(result), i })).filter((point): point is { percent: number; i: number } => point.percent !== undefined);
    if (points.length > 1) {
      chart.append(svg('polyline', { points: points.map(({ percent, i }) => `${x(i)},${y(percent)}`).join(' '), class: `line ${className}` }));
    }
    for (const { percent, i } of points) chart.append(svg('circle', { cx: x(i), cy: y(percent), r: 4.5, class: `dot ${className}` }));
    // Étiquette directe au bout de la ligne (texte en couleur de texte, repère de couleur dans la légende).
    const last = points[points.length - 1].percent;
    labels.push({ y: y(last) + 4, text: `${name} ${last} %` });
  }
  endLabels(chart, pad.left + plotW + 10, labels);
  // Survol : ligne verticale qui suit le passage le plus proche.
  const cross = svg('line', { y1: pad.top, y2: pad.top + plotH, class: 'crosshair', visibility: 'hidden' });
  const hit = svg('rect', { x: pad.left - 10, y: pad.top, width: plotW + 20, height: plotH, class: 'hit' });
  chart.append(cross, hit);
  bindTip(
    hit,
    (px) => {
      const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - pad.left) / plotW) * (n - 1))));
      const { result, index } = passes[i];
      cross.setAttribute('x1', String(x(i)));
      cross.setAttribute('x2', String(x(i)));
      cross.setAttribute('visibility', 'visible');
      const values = present.filter(({ value }) => value(result) !== undefined).map(({ label: name, value }) => `${name} : <strong>${value(result)} %</strong>`);
      return `<strong>Passage ${index + 1}</strong> · ${passDate(result)}<br>${values.join('<br>')}${note?.(result) ?? ''}`;
    },
    () => cross.setAttribute('visibility', 'hidden'),
  );
  $(`${id}-chart`).replaceChildren(chart);
  $(`${id}-legend`).innerHTML =
    present.length > 1 ? present.map(({ label: name, className }) => `<span class="legend-item"><span class="legend-swatch ${className}"></span>${name}</span>`).join('') : '';
  $(`${id}-table`).innerHTML = numbersTable(
    ['Passage', 'Date', ...present.map(({ label: name }) => name)],
    passes.map(({ result, index }) => [index + 1, passDateShort(result), ...present.map(({ value }) => (value(result) === undefined ? '—' : `${value(result)} %`))]),
  );
  return true;
}
