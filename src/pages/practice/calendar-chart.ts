import { STREAK_DAY_MS, formatPractice, shiftDay, type PracticeLog } from '../../storage/practice-log';
import { $ } from '../../ui/dom';
import { bindTip, chartWidth, dateFormat, newChart, numbersTable, svg, toDate } from './chart';

/** Calendrier de l'année écoulée : une colonne par semaine, un carré par jour, plus foncé quand on a joué plus longtemps. */

const WEEKS = 53;
/** Pas entre deux carrés, en pixels : au plus étroit (téléphone), on montre moins de semaines. */
const PITCH = { min: 12, max: 24 };
/** Seuils fixes, pour qu'une couleur veuille toujours dire la même durée ; le premier est celui d'un jour compté. */
const LEVELS = [
  { from: 1, label: 'moins de 5 min' },
  { from: STREAK_DAY_MS, label: '5 min' },
  { from: 15 * 60_000, label: '15 min' },
  { from: 30 * 60_000, label: '30 min' },
  { from: 60 * 60_000, label: '1 h et plus' },
];
const levelOf = (ms: number) => LEVELS.filter(({ from }) => ms >= from).length;
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
const monthYear = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

export function renderCalendar(log: PracticeLog, today: string): void {
  const width = chartWidth('calendar-chart');
  const pad = { left: 34, top: 18 };
  const weeks = Math.min(WEEKS, Math.floor((width - pad.left) / PITCH.min));
  const pitch = Math.min(PITCH.max, (width - pad.left) / weeks);
  const cell = pitch - 2;
  const period = weeks === WEEKS ? 'depuis un an' : `${weeks} dernières semaines`;
  $('calendar-period').textContent = `· ${period}`;
  const chart = newChart(width, pad.top + 7 * pitch, `Temps joué chaque jour, ${period}`);
  // Lundi de la première semaine : la dernière colonne est la semaine en cours.
  const weekday = (toDate(today).getDay() + 6) % 7;
  const start = shiftDay(today, -weekday - (weeks - 1) * 7);
  for (const [row, name] of [[0, 'lun'], [2, 'mer'], [4, 'ven'], [6, 'dim']] as const) {
    chart.append(svg('text', { x: pad.left - 6, y: pad.top + row * pitch + cell / 2 + 4, class: 'tick', 'text-anchor': 'end' }, name));
  }
  const months = new Map<string, { ms: number; days: number; counted: number }>();
  let lastLabel = -3;
  for (let index = 0, day = start; day <= today; index++, day = shiftDay(day, 1)) {
    const week = Math.floor(index / 7);
    const date = toDate(day);
    const ms = log[day]?.ms ?? 0;
    const month = months.get(day.slice(0, 7)) ?? { ms: 0, days: 0, counted: 0 };
    month.ms += ms;
    month.days += ms > 0 ? 1 : 0;
    month.counted += ms >= STREAK_DAY_MS ? 1 : 0;
    months.set(day.slice(0, 7), month);
    // Nom du mois au-dessus de la semaine où il commence, s'il a la place.
    if ((date.getDate() === 1 || index === 0) && week - lastLabel >= 3) {
      // Tout premier jour : son mois ne s'écrit que s'il lui reste au moins trois semaines.
      if (index > 0 || date.getDate() < 10) {
        chart.append(svg('text', { x: pad.left + week * pitch, y: 11, class: 'tick' }, monthName.format(date)));
        lastLabel = week;
      }
    }
    const square = svg('rect', {
      x: pad.left + week * pitch,
      y: pad.top + (index % 7) * pitch,
      width: cell,
      height: cell,
      rx: 2,
      class: `day time-${levelOf(ms)}${day === today ? ' today' : ''}`,
    });
    bindTip(square, () => `<strong>${dateFormat.format(date)}</strong><br>${ms ? formatPractice(ms) : 'pas joué'}`);
    chart.append(square);
  }
  $('calendar-chart').replaceChildren(chart);
  $('calendar-legend').innerHTML = [{ label: 'pas joué' }, ...LEVELS]
    .map(({ label }, level) => `<span class="legend-item"><span class="legend-square time-${level}"></span>${label}</span>`)
    .join('');
  $('calendar-table').innerHTML = numbersTable(
    ['Mois', 'Temps joué', 'Jours joués', 'Jours comptés (5 min)'],
    [...months].reverse().map(([month, { ms, days, counted }]) => [monthYear.format(toDate(`${month}-01`)), ms ? formatPractice(ms) : '—', days, counted]),
  );
}
