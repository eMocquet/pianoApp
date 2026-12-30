import { formatPractice, shiftDay, type PracticeDay, type PracticeLog } from '../../storage/practice-log';
import { shelfOf, type ScoreEntry } from '../../storage/score-entry';
import { $ } from '../../ui/dom';
import { barPath, bindTip, chartWidth, minutesTick, newChart, niceStep, numbersTable, shortDate, svg, toDate } from './chart';

/** Temps joué par semaine (du lundi au dimanche), en barres empilées : une couleur par activité. */

/** Ordre et couleurs fixes, que l'activité soit présente ou non. */
const ACTIVITIES = [
  { key: 'pieces', label: 'morceaux' },
  { key: 'exercises', label: 'exercices' },
  { key: 'reading', label: 'lecture de notes' },
  { key: 'chords', label: 'accords' },
  { key: 'ear', label: 'oreille' },
] as const;
type Times = Record<(typeof ACTIVITIES)[number]['key'], number>;

const MAX_WEEKS = 26;
/** Semaines montrées au moins, même vides : une seule barre ne dirait rien. */
const MIN_WEEKS = 8;
/** Largeur d'une semaine, en pixels. */
const MIN_BAND = 20;

const emptyTimes = (): Times => ({ pieces: 0, exercises: 0, reading: 0, chords: 0, ear: 0 });
const totalOf = (times: Times) => ACTIVITIES.reduce((sum, { key }) => sum + times[key], 0);

/** Ajoute un jour ; une partition supprimée depuis compte comme un morceau. */
function addDay(times: Times, day: PracticeDay | undefined, exercises: Set<string>): void {
  if (!day) return;
  for (const [id, ms] of Object.entries(day.scores ?? {})) times[exercises.has(id) ? 'exercises' : 'pieces'] += ms;
  for (const key of ['reading', 'chords', 'ear'] as const) times[key] += day[key] ?? 0;
}

export function renderWeeks(log: PracticeLog, today: string, entries: ScoreEntry[]): void {
  const exercises = new Set(entries.filter((entry) => shelfOf(entry) === 'exercices').map(({ id }) => id));
  const width = chartWidth('weeks-chart');
  const height = 250;
  const pad = { left: 48, right: 8, top: 24, bottom: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const base = pad.top + plotH;

  const monday = shiftDay(today, -((toDate(today).getDay() + 6) % 7));
  const fit = Math.min(MAX_WEEKS, Math.floor(plotW / MIN_BAND));
  const all = Array.from({ length: fit }, (_, i) => {
    const start = shiftDay(monday, (i - fit + 1) * 7);
    const times = emptyTimes();
    for (let offset = 0; offset < 7; offset++) addDay(times, log[shiftDay(start, offset)], exercises);
    return { start, times, total: totalOf(times) };
  });
  // Pas de semaines vides avant les débuts.
  const firstPlayed = all.findIndex(({ total }) => total > 0);
  const weeks = all.slice(firstPlayed < 0 ? -MIN_WEEKS : Math.min(firstPlayed, Math.max(0, fit - MIN_WEEKS)));
  $('weeks-period').textContent = `· ${weeks.length} dernières semaines`;

  const maxMin = Math.max(10, ...weeks.map(({ total }) => total / 60_000));
  const step = niceStep(maxMin);
  const top = Math.ceil(maxMin / step) * step;
  const chart = newChart(width, height, `Temps joué par semaine et par activité, ${weeks.length} dernières semaines`);
  for (let min = 0; min <= top; min += step) {
    const y = base - (min / top) * plotH;
    chart.append(svg('line', { x1: pad.left, x2: width - pad.right, y1: y, y2: y, class: min ? 'grid' : 'axis' }));
    chart.append(svg('text', { x: pad.left - 6, y: y + 4, class: 'tick', 'text-anchor': 'end' }, minutesTick(min)));
  }
  chart.append(svg('text', { x: pad.left - 6, y: pad.top - 12, class: 'tick', 'text-anchor': 'end' }, 'min'));

  const band = plotW / weeks.length;
  const barW = Math.min(44, band - 4);
  const every = Math.ceil(52 / band);
  weeks.forEach(({ start, times, total }, index) => {
    const x = pad.left + band * index + (band - barW) / 2;
    const present = ACTIVITIES.filter(({ key }) => times[key] > 0);
    let bottom = base;
    present.forEach(({ key }, rank) => {
      const h = (times[key] / 60_000 / top) * plotH;
      const last = rank === present.length - 1;
      // Filet blanc de 2 pixels entre deux activités, pris sur celle du dessous.
      const drawn = Math.max(1, last ? h : h - 2);
      chart.append(
        last
          ? svg('path', { d: barPath(x, bottom, barW, drawn), class: `activity-${key}` })
          : svg('rect', { x, y: bottom - drawn, width: barW, height: drawn, class: `activity-${key}` }),
      );
      bottom -= h;
    });
    // Dates comptées depuis la semaine en cours, toujours écrite.
    if ((weeks.length - 1 - index) % every === 0) {
      chart.append(svg('text', { x: x + barW / 2, y: height - 8, class: 'tick', 'text-anchor': 'middle' }, shortDate.format(toDate(start))));
    }
    const hit = svg('rect', { x: pad.left + band * index, y: pad.top, width: band, height: plotH, class: 'hit' });
    bindTip(hit, () => {
      const lines = [...present].reverse().map(({ key, label }) => `<br><span class="legend-square activity-${key}"></span> ${label} ${formatPractice(times[key])}`);
      return `<strong>Semaine du ${shortDate.format(toDate(start))}</strong><br>${total ? `<strong>${formatPractice(total)}</strong>` : 'pas joué'}${lines.join('')}`;
    });
    chart.append(hit);
  });
  $('weeks-chart').replaceChildren(chart);

  // Légende avec la part de chaque activité sur la période : l'équilibre du travail en un coup d'œil.
  const sum = emptyTimes();
  for (const { times } of weeks) for (const { key } of ACTIVITIES) sum[key] += times[key];
  const whole = totalOf(sum);
  const played = ACTIVITIES.filter(({ key }) => sum[key] > 0);
  $('weeks-legend').innerHTML = whole
    ? played.map(({ key, label }) => `<span class="legend-item"><span class="legend-square activity-${key}"></span>${label} <span class="muted">${formatPractice(sum[key])} · ${Math.round((sum[key] / whole) * 100)} %</span></span>`).join('')
    : '<span class="muted">Rien encore : joue au piano, le temps se range ici tout seul.</span>';
  $('weeks-table').innerHTML = numbersTable(
    ['Semaine du', 'Total', ...ACTIVITIES.map(({ label }) => label)],
    [...weeks].reverse().map(({ start, times, total }) => [shortDate.format(toDate(start)), ...[total, ...ACTIVITIES.map(({ key }) => times[key])].map((ms) => (ms ? formatPractice(ms) : '—'))]),
  );
}
