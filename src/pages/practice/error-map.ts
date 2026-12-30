import { weakSpot, type ScoreEntry, type ScoreResult } from '../../storage/score-entry';
import { plural } from '../../text';
import { $ } from '../../ui/dom';
import { urlOf } from '../../views';
import { bindTip, chartWidth, newChart, numbersTable, passDateShort, shortDate, svg } from './chart';

/**
 * Carte des erreurs d'une partition : une ligne par passage (les derniers, le plus récent en bas), une colonne par
 * mesure, plus foncée quand il y a plus d'erreurs. Toucher une colonne propose d'ouvrir la partition sur ses mesures.
 */

const MAX_PASSES = 20;
/** Largeur d'une colonne : trop étroite, on ne pourrait plus la toucher ; elle regroupe alors plusieurs mesures. */
const PITCH = { min: 13, max: 44 };
const LEVELS = [
  { from: 1, label: '1 erreur' },
  { from: 2, label: '2' },
  { from: 3, label: '3 ou 4' },
  { from: 5, label: '5 et plus' },
];
const levelOf = (errors: number) => LEVELS.filter(({ from }) => errors >= from).length;

interface Column {
  from: number;
  to: number;
}
const nameOf = ({ from, to }: Column) => (from === to ? `mesure ${from}` : `mesures ${from} à ${to}`);

export function renderErrorMap(entry: ScoreEntry): void {
  const passes = entry.results
    .map((result, index) => ({ result, index }))
    .filter((pass): pass is { result: ScoreResult & { measures: NonNullable<ScoreResult['measures']> }; index: number } => !!pass.result.measures)
    .slice(-MAX_PASSES);
  $('errors-empty').hidden = passes.length > 0;
  $('errors-block').hidden = passes.length === 0;
  if (!passes.length) return;
  // Une levée est la mesure 0 : connue seulement si on s'y est trompé.
  const played = passes.flatMap(({ result }) => result.measures.map(({ measure }) => measure));
  const first = Math.min(1, ...played);
  const last = Math.max(first + entry.measures - 1, ...played);
  const width = chartWidth('errors-chart');
  const pad = { left: 92, right: 4, top: 20 };
  const room = width - pad.left - pad.right;
  const size = Math.ceil((last - first + 1) / Math.floor(room / PITCH.min));
  const columns: Column[] = [];
  for (let from = first; from <= last; from += size) columns.push({ from, to: Math.min(from + size - 1, last) });
  const errorsIn = (result: ScoreResult, { from, to }: Column) =>
    result.measures!.reduce((sum, { measure, errors }) => (measure >= from && measure <= to ? sum + errors : sum), 0);

  const pitch = Math.min(PITCH.max, room / columns.length);
  const row = 18;
  const height = pad.top + passes.length * row;
  const chart = newChart(width, height + 4, `Erreurs par mesure des derniers passages de ${entry.title}`);
  const every = Math.ceil(30 / pitch);
  columns.forEach(({ from }, i) => {
    if (i % every === 0) chart.append(svg('text', { x: pad.left + i * pitch + pitch / 2, y: 12, class: 'tick', 'text-anchor': 'middle' }, String(from)));
  });
  chart.append(svg('text', { x: pad.left - 8, y: 12, class: 'tick', 'text-anchor': 'end' }, 'mesure'));
  passes.forEach(({ result, index }, line) => {
    const y = pad.top + line * row;
    chart.append(svg('text', { x: pad.left - 8, y: y + 12, class: 'tick', 'text-anchor': 'end' }, `n° ${index + 1} · ${shortDate.format(new Date(result.date))}`));
    columns.forEach((column, i) => {
      chart.append(
        svg('rect', { x: pad.left + i * pitch, y, width: pitch - 2, height: row - 2, rx: 2, class: `errors-${levelOf(errorsIn(result, column))}` }),
      );
    });
  });

  const frame = svg('rect', { y: pad.top - 2, width: pitch + 2, height: passes.length * row + 2, rx: 3, class: 'chosen', visibility: 'hidden' });
  chart.append(frame);
  const text = $('errors-text');
  const link = $<HTMLAnchorElement>('errors-link');
  const offer = (range: Column, sentence: string) => {
    text.textContent = sentence;
    link.hidden = false;
    link.textContent = `Travailler ${range.from === range.to ? 'la' : 'les'} ${nameOf(range)}`;
    link.href = urlOf('partition', { id: entry.id, measures: range });
  };
  columns.forEach((column, i) => {
    const counts = passes.map(({ result }) => errorsIn(result, column));
    const total = counts.reduce((a, b) => a + b, 0);
    const name = nameOf(column).replace('m', 'M');
    const hit = svg('rect', { x: pad.left + i * pitch, y: 0, width: pitch, height, class: 'hit pick' });
    bindTip(hit, () => `<strong>${name}</strong><br>${total ? `${plural(total, 'erreur')} en ${plural(passes.length, 'passage')}, dont ${counts[counts.length - 1]} au dernier` : 'aucune erreur'}`);
    hit.addEventListener('click', () => {
      frame.setAttribute('x', String(pad.left + i * pitch - 2));
      frame.setAttribute('visibility', 'visible');
      offer(column, `${name} : ${total ? `${plural(total, 'erreur')} en ${plural(passes.length, 'passage')}.` : 'aucune erreur.'}`);
    });
    chart.append(hit);
  });
  $('errors-chart').replaceChildren(chart);
  const weak = weakSpot(entry.results);
  if (weak) offer(weak, `À travailler en premier : ${nameOf(weak)}, ${plural(weak.errors, 'erreur')} sur ${weak.runs > 1 ? `les ${weak.runs} derniers passages` : 'le dernier passage'}.`);
  else {
    text.textContent = 'Aucune erreur sur les derniers passages : bravo !';
    link.hidden = true;
  }
  $('errors-legend').innerHTML = [{ label: 'aucune erreur' }, ...LEVELS]
    .map(({ label }, level) => `<span class="legend-item"><span class="legend-square errors-${level}"></span>${label}</span>`)
    .concat(size > 1 ? `<span class="muted">une colonne = ${size} mesures</span>` : [])
    .join('');
  $('errors-table').innerHTML = numbersTable(
    ['Passage', 'Date', 'Mesures avec des erreurs'],
    passes.map(({ result, index }) => [
      index + 1,
      passDateShort(result),
      [...result.measures].sort((a, b) => a.measure - b.measure).map(({ measure, errors }) => `${measure}${errors > 1 ? ` (${errors})` : ''}`).join(', ') || 'aucune',
    ]),
  );
}
