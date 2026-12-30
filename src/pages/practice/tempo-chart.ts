import { COURSE_SUCCESS, courseStepOf } from '../../learning/course';
import type { ScoreEntry, ScoreResult } from '../../storage/score-entry';
import { $ } from '../../ui/dom';
import { bindTip, chartWidth, endLabels, newChart, numbersTable, passDate, passDateShort, passLabel, svg } from './chart';

/** Tempo des passages en mesure d'une partition, une courbe par main ; tempo visé pour un exercice du parcours. */

const HANDS = [
  { hands: 'both', label: 'deux mains', className: 'hands-both' },
  { hands: 'right', label: 'main droite', className: 'hands-right' },
  { hands: 'left', label: 'main gauche', className: 'hands-left' },
] as const;

/** Retrait des premiers et derniers repères, pour ne pas toucher les chiffres de l'axe. */
const INSET = 10;

type TempoResult = ScoreResult & { bpm: number };
const handsOf = (result: ScoreResult) => result.hands ?? 'both';
const labelOf = (result: ScoreResult) => HANDS.find(({ hands }) => hands === handsOf(result))!.label;

/** Repère d'un passage, d'une forme par main (la couleur seule ne suffit pas à tous) ; vide si trop de fausses notes. */
function marker(result: TempoResult, x: number, y: number, className: string): SVGElement {
  const look = `dot ${className}${result.accuracy >= COURSE_SUCCESS ? '' : ' hollow'}`;
  if (handsOf(result) === 'both') return svg('circle', { cx: x, cy: y, r: 4.5, class: look });
  if (handsOf(result) === 'right') return svg('path', { d: `M${x},${y - 6} l5.5,9.5 h-11 Z`, class: look });
  return svg('rect', { x: x - 4.2, y: y - 4.2, width: 8.4, height: 8.4, class: look });
}

/** Bornes et pas « ronds » de l'axe du tempo, autour des valeurs. */
function scale(values: number[]): { low: number; high: number; step: number } {
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const step = [5, 10, 20, 40, 50].find((candidate) => (max - min) / candidate <= 4) ?? 100;
  const low = Math.max(0, Math.floor((min - 1) / step) * step);
  return { low, high: Math.max(low + 2 * step, Math.ceil((max + 1) / step) * step), step };
}

export function renderTempoChart(entry: ScoreEntry): void {
  const passes = entry.results.map((result, index) => ({ result, index })).filter(({ result }) => result.mode === 'mesure' && result.bpm !== undefined) as {
    result: TempoResult;
    index: number;
  }[];
  const n = passes.length;
  $('tempo-empty').hidden = n > 0;
  $('tempo-block').hidden = n === 0;
  if (n === 0) return;
  const goal = courseStepOf(entry)?.step.bpm;
  const [width, height] = [chartWidth('tempo-chart'), 240];
  const pad = { left: 48, right: 150, top: 24, bottom: 30 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const { low, high, step } = scale([...passes.map(({ result }) => result.bpm), ...(goal ? [goal] : [])]);
  const x = (i: number) => pad.left + (n === 1 ? plotW / 2 : INSET + (i / (n - 1)) * (plotW - 2 * INSET));
  const y = (bpm: number) => pad.top + plotH - ((bpm - low) / (high - low)) * plotH;
  const chart = newChart(width, height, `Tempo des passages en mesure de ${entry.title}`);
  chart.append(svg('text', { x: pad.left - 6, y: 12, class: 'tick' }, 'noires par minute'));
  for (let bpm = low; bpm <= high; bpm += step) {
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y(bpm), y2: y(bpm), class: bpm === low ? 'axis' : 'grid' }));
    chart.append(svg('text', { x: pad.left - 6, y: y(bpm) + 4, class: 'tick', 'text-anchor': 'end' }, String(bpm)));
  }
  for (const i of n === 1 ? [0] : [0, n - 1]) {
    const text = passLabel(passes[i].index, passes[i].result, plotW);
    chart.append(svg('text', { x: x(i), y: height - 10, class: 'tick', 'text-anchor': n === 1 ? 'middle' : i === 0 ? 'start' : 'end' }, text));
  }
  const labels: { y: number; text: string }[] = [];
  if (goal) {
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y(goal), y2: y(goal), class: 'goal' }));
    labels.push({ y: y(goal) + 4, text: `tempo visé ${goal}` });
  }
  const present = HANDS.filter(({ hands }) => passes.some(({ result }) => handsOf(result) === hands));
  for (const { hands, label, className } of present) {
    const points = passes.map(({ result }, i) => ({ result, i })).filter(({ result }) => handsOf(result) === hands);
    if (points.length > 1) {
      chart.append(svg('polyline', { points: points.map(({ result, i }) => `${x(i)},${y(result.bpm)}`).join(' '), class: `line ${className}` }));
    }
    for (const { result, i } of points) chart.append(marker(result, x(i), y(result.bpm), className));
    const { bpm } = points[points.length - 1].result;
    labels.push({ y: y(bpm) + 4, text: `${label} ${bpm}` });
  }
  endLabels(chart, pad.left + plotW + 10, labels);
  const cross = svg('line', { y1: pad.top, y2: pad.top + plotH, class: 'crosshair', visibility: 'hidden' });
  const hit = svg('rect', { x: pad.left - 10, y: pad.top, width: plotW + 20, height: plotH, class: 'hit' });
  chart.append(cross, hit);
  bindTip(
    hit,
    (px) => {
      const i = n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - pad.left - INSET) / (plotW - 2 * INSET)) * (n - 1))));
      const { result, index } = passes[i];
      cross.setAttribute('x1', String(x(i)));
      cross.setAttribute('x2', String(x(i)));
      cross.setAttribute('visibility', 'visible');
      return `<strong>Passage ${index + 1}</strong> · ${passDate(result)}<br>${labelOf(result)} : <strong>${result.bpm}</strong> à la noire · ${result.accuracy} % justes`;
    },
    () => cross.setAttribute('visibility', 'hidden'),
  );
  $('tempo-chart').replaceChildren(chart);
  // Légende : les mains s'il y en a plusieurs, et le sens des repères vides s'il y en a.
  const key = (example: SVGElement, text: string) => {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const drawing = svg('svg', { viewBox: '0 0 14 14', width: 14, height: 14, class: 'chart-key' });
    drawing.append(example);
    item.append(drawing, text);
    return item;
  };
  const example = (hands: TempoResult['hands'], accuracy: number) => ({ hands, accuracy }) as TempoResult;
  $('tempo-legend').replaceChildren(
    ...(present.length > 1 ? present.map(({ hands, label, className }) => key(marker(example(hands, 100), 7, 7, className), label)) : []),
    ...(passes.some(({ result }) => result.accuracy < COURSE_SUCCESS)
      ? [key(marker(example(present[0].hands, 0), 7, 7, present[0].className), `repère vide : moins de ${COURSE_SUCCESS} % de notes justes`)]
      : []),
  );
  $('tempo-table').innerHTML = numbersTable(
    ['Passage', 'Date', 'Mains', 'Tempo', 'Justesse'],
    passes.map(({ result, index }) => [index + 1, passDateShort(result), labelOf(result), result.bpm, `${result.accuracy} %`]),
  );
}
