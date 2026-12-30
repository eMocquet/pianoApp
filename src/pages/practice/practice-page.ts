import { homeLink, icon, labelled } from '../../ui/icons';
import { listScores } from '../../storage/library';
import {
  STREAK_DAY_MS,
  formatPractice,
  lastDays,
  loadLog,
  localDay,
  streaks,
  totalsByScore,
  type PracticeLog,
} from '../../storage/practice-log';
import { $, appRoot } from '../../ui/dom';
import type { ScoreEntry, ScoreResult } from '../../storage/score-entry';
import { urlOf } from '../../views';
import { renderCalendar } from './calendar-chart';
import { barPath, bindTip, chartWidth, dateFormat, endLabels, minutesTick, newChart, niceStep, numbersTable, passDate, passDateShort, passLabel, shortDate, svg, toDate } from './chart';
import { renderErrorMap } from './error-map';
import { renderTempoChart } from './tempo-chart';
import { renderWeeks } from './week-chart';

/**
 * Suivi de pratique (?vue=pratique) : temps joué par jour, jours d'affilée, calendrier de l'année, temps par semaine et par
 * activité, et progression de
 * chaque partition (justesse, tempo et erreurs de ses passages enregistrés). Graphiques en SVG, avec infobulles et
 * tableau des chiffres.
 */

const app = appRoot();

const DAYS = 30;

app.innerHTML = `
  <header class="toolbar">
    ${homeLink()}
    <h1>Suivi de pratique</h1>
    <span class="separator"></span>
    <a class="button icon-button" href="${urlOf('aide', { hash: 'pratique' })}" ${labelled('Aide')}>${icon('help')}</a>
  </header>
  <main class="panel practice-stats viz-root">
    <section class="stat-tiles" id="tiles"></section>
    <div class="day-charts">
      <section class="viz-card">
        <h2>Calendrier <span id="calendar-period" class="muted"></span></h2>
        <div id="calendar-chart" class="chart"></div>
        <div id="calendar-legend" class="chart-legend"></div>
        <details class="chart-table"><summary>Voir les chiffres</summary><div id="calendar-table"></div></details>
      </section>
      <section class="viz-card">
        <h2>Temps joué par jour <span class="muted">· ${DAYS} derniers jours</span></h2>
        <div id="days-chart" class="chart"></div>
        <details class="chart-table"><summary>Voir les chiffres</summary><div id="days-table"></div></details>
      </section>
      <section class="viz-card weeks">
        <h2>Temps par semaine et par activité <span id="weeks-period" class="muted"></span></h2>
        <div id="weeks-legend" class="chart-legend"></div>
        <div id="weeks-chart" class="chart"></div>
        <details class="chart-table"><summary>Voir les chiffres</summary><div id="weeks-table"></div></details>
      </section>
    </div>
    <section class="viz-card">
      <h2>Progression par partition</h2>
      <p class="muted">Justesse de chaque passage complet enregistré (fenêtre de fin de morceau), et temps joué sur la partition. Toucher une ligne pour voir ses courbes.</p>
      <div id="scores" class="wide-table"></div>
      <div id="score-chart-block" hidden>
        <h3 id="score-chart-title"></h3>
        <div class="chart-pair">
          <div>
            <h4>Justesse</h4>
            <div id="score-legend" class="chart-legend"></div>
            <div id="score-chart" class="chart"></div>
            <details class="chart-table"><summary>Voir les chiffres</summary><div id="score-table"></div></details>
          </div>
          <div>
            <h4>Tempo</h4>
            <p id="tempo-empty" class="muted">Rien encore : le tempo est relevé quand tu joues ce morceau en entier, en mesure.</p>
            <div id="tempo-block">
              <div id="tempo-legend" class="chart-legend"></div>
              <div id="tempo-chart" class="chart"></div>
              <details class="chart-table"><summary>Voir les chiffres</summary><div id="tempo-table"></div></details>
            </div>
          </div>
        </div>
        <h4>Erreurs par mesure</h4>
        <p id="errors-empty" class="muted">Rien encore : les erreurs de chaque mesure sont relevées quand tu joues ce morceau en entier.</p>
        <div id="errors-block">
          <div id="errors-legend" class="chart-legend"></div>
          <div id="errors-chart" class="chart"></div>
          <p class="errors-pick"><span id="errors-text"></span> <a id="errors-link" href=""></a></p>
          <details class="chart-table"><summary>Voir les chiffres</summary><div id="errors-table"></div></details>
        </div>
      </div>
    </section>
  </main>
  <div id="tooltip" class="chart-tooltip" role="status" hidden></div>
`;

function renderTiles(log: PracticeLog, today: string): void {
  const days = lastDays(log, today, 7);
  const week = days.reduce((sum, d) => sum + d.ms, 0);
  const total = Object.values(log).reduce((sum, d) => sum + d.ms, 0);
  const { current, best } = streaks(log, today);
  const todayMs = log[today]?.ms ?? 0;
  const left = STREAK_DAY_MS - todayMs;
  const tiles = [
    { label: "Aujourd'hui", value: formatPractice(todayMs), note: left > 0 ? `encore ${formatPractice(left)} pour compter le jour` : 'jour compté ✓' },
    { label: '7 derniers jours', value: formatPractice(week), note: `${days.filter((d) => d.ms >= STREAK_DAY_MS).length} jours comptés sur 7` },
    { label: "Jours d'affilée", value: String(current), note: `record : ${best} · un jour compte à partir de ${formatPractice(STREAK_DAY_MS)}` },
    { label: 'Depuis le début', value: formatPractice(total), note: `${Object.keys(log).length} jours de pratique` },
  ];
  $('tiles').innerHTML = tiles
    .map(({ label, value, note }) => `<div class="stat-tile"><span class="stat-label">${label}</span><span class="stat-value">${value}</span><span class="stat-note">${note}</span></div>`)
    .join('');
}

/** Barres des minutes jouées par jour, avec la ligne du temps qui fait compter un jour. */
function renderDays(log: PracticeLog, today: string): void {
  const days = lastDays(log, today, DAYS);
  const width = chartWidth('days-chart');
  const height = 230;
  const pad = { left: 48, right: 84, top: 24, bottom: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxMin = Math.max(STREAK_DAY_MS / 60_000 + 1, ...days.map((d) => d.ms / 60_000));
  const step = niceStep(maxMin);
  const top = Math.ceil(maxMin / step) * step;
  const y = (min: number) => pad.top + plotH - (min / top) * plotH;
  const band = plotW / days.length;
  const barW = Math.min(32, band - 2);
  const chart = newChart(width, height, `Minutes jouées par jour sur ${DAYS} jours`);
  for (let min = 0; min <= top; min += step) {
    chart.append(svg('line', { x1: pad.left, x2: width - pad.right, y1: y(min), y2: y(min), class: min ? 'grid' : 'axis' }));
    const label = svg('text', { x: pad.left - 6, y: y(min) + 4, class: 'tick', 'text-anchor': 'end' });
    label.textContent = minutesTick(min);
    chart.append(label);
  }
  const unit = svg('text', { x: pad.left - 6, y: pad.top - 12, class: 'tick', 'text-anchor': 'end' });
  unit.textContent = 'min';
  chart.append(unit);
  // Ligne de référence : temps à partir duquel un jour compte pour la série.
  const goal = y(STREAK_DAY_MS / 60_000);
  chart.append(svg('line', { x1: pad.left, x2: width - pad.right, y1: goal, y2: goal, class: 'goal' }));
  // Libellé dans la marge de droite, hors des barres.
  for (const [text, dy] of [['jour compté', -2], [`(${formatPractice(STREAK_DAY_MS)})`, 11]] as const) {
    const goalLabel = svg('text', { x: width - pad.right + 6, y: goal + dy, class: 'tick', 'text-anchor': 'start' });
    goalLabel.textContent = text;
    chart.append(goalLabel);
  }

  days.forEach(({ day, ms }, index) => {
    const min = ms / 60_000;
    const cx = pad.left + band * index + band / 2;
    if (ms > 0) {
      const h = Math.max(2, (min / top) * plotH);
      chart.append(svg('path', { d: barPath(cx - barW / 2, pad.top + plotH, barW, h), class: `bar${ms >= STREAK_DAY_MS ? '' : ' bar-short'}` }));
    }
    if (index % 7 === (days.length - 1) % 7) {
      const label = svg('text', { x: cx, y: height - 8, class: 'tick', 'text-anchor': 'middle' });
      label.textContent = day === today ? "auj." : shortDate.format(toDate(day));
      chart.append(label);
    }
    // Zone de survol : toute la colonne du jour.
    const hit = svg('rect', { x: pad.left + band * index, y: pad.top, width: band, height: plotH, class: 'hit' });
    bindTip(hit, () => {
      const detail = log[day];
      const parts = detail
        ? [
            Object.values(detail.scores ?? {}).reduce((a, b) => a + b, 0) && `partitions ${formatPractice(Object.values(detail.scores).reduce((a, b) => a + b, 0))}`,
            detail.reading && `lecture de notes ${formatPractice(detail.reading)}`,
            detail.chords && `accords ${formatPractice(detail.chords)}`,
            detail.ear && `oreille ${formatPractice(detail.ear)}`,
          ].filter(Boolean)
        : [];
      return `<strong>${dateFormat.format(toDate(day))}</strong><br>${ms ? formatPractice(ms) : 'pas joué'}${parts.length ? `<br><span class="muted">${parts.join(' · ')}</span>` : ''}`;
    });
    chart.append(hit);
  });
  $('days-chart').replaceChildren(chart);
  $('days-table').innerHTML = `<table class="help-table"><thead><tr><th>Jour</th><th>Temps joué</th></tr></thead><tbody>${[...days]
    .reverse()
    .map(({ day, ms }) => `<tr><td>${dateFormat.format(toDate(day))}</td><td>${ms ? formatPractice(ms) : '—'}</td></tr>`)
    .join('')}</tbody></table>`;
}

const MODES = [
  { mode: 'attente', label: 'mode attente', className: 'series-1' },
  { mode: 'mesure', label: 'en mesure', className: 'series-2' },
] as const;

const modeOf = (result: ScoreResult) => result.mode ?? 'attente';

/** Courbe de justesse des passages d'une partition : une ligne par exercice, de 0 à 100 %. */
function renderScoreChart(entry: ScoreEntry): void {
  const results = entry.results;
  $('score-chart-block').hidden = false;
  $('score-chart-title').textContent = entry.title;
  const width = chartWidth('score-chart');
  const height = 240;
  const pad = { left: 48, right: 150, top: 14, bottom: 30 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const n = results.length;
  const x = (index: number) => pad.left + (n <= 1 ? plotW / 2 : (index / (n - 1)) * plotW);
  const y = (percent: number) => pad.top + plotH - (percent / 100) * plotH;
  const chart = newChart(width, height, `Justesse des passages de ${entry.title}`);
  for (const percent of [0, 25, 50, 75, 100]) {
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y(percent), y2: y(percent), class: percent ? 'grid' : 'axis' }));
    const label = svg('text', { x: pad.left - 6, y: y(percent) + 4, class: 'tick', 'text-anchor': 'end' });
    label.textContent = `${percent} %`;
    chart.append(label);
  }
  for (const index of n <= 1 ? [0] : [0, n - 1]) {
    const label = svg('text', { x: x(index), y: height - 10, class: 'tick', 'text-anchor': index === 0 && n > 1 ? 'start' : 'end' });
    label.textContent = passLabel(index, results[index], plotW);
    chart.append(label);
  }
  const present = MODES.filter(({ mode }) => results.some((r) => modeOf(r) === mode));
  const labels: { y: number; text: string }[] = [];
  for (const { mode, label, className } of present) {
    const points = results.map((r, i) => ({ r, i })).filter(({ r }) => modeOf(r) === mode);
    if (points.length > 1) {
      chart.append(svg('polyline', { points: points.map(({ r, i }) => `${x(i)},${y(r.accuracy)}`).join(' '), class: `line ${className}` }));
    }
    for (const { r, i } of points) chart.append(svg('circle', { cx: x(i), cy: y(r.accuracy), r: 4.5, class: `dot ${className}` }));
    // Étiquette directe au bout de la ligne (texte en couleur de texte, repère de couleur à côté).
    const last = points[points.length - 1];
    labels.push({ y: y(last.r.accuracy) + 4, text: `${label} ${last.r.accuracy} %` });
  }
  endLabels(chart, pad.left + plotW + 10, labels);
  // Survol : ligne verticale qui suit le passage le plus proche.
  const cross = svg('line', { y1: pad.top, y2: pad.top + plotH, class: 'crosshair', visibility: 'hidden' });
  chart.append(cross);
  const hit = svg('rect', { x: pad.left - 10, y: pad.top, width: plotW + 20, height: plotH, class: 'hit' });
  chart.append(hit);
  bindTip(
    hit,
    (px) => {
      const index = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - pad.left) / plotW) * (n - 1))));
      const r = results[index];
      cross.setAttribute('x1', String(x(index)));
      cross.setAttribute('x2', String(x(index)));
      cross.setAttribute('visibility', 'visible');
      const onTime = r.onTimePercent === undefined ? '' : ` · ${r.onTimePercent} % à temps`;
      return `<strong>Passage ${index + 1}</strong> · ${passDate(r)}<br>${MODES.find((m) => m.mode === modeOf(r))!.label} : <strong>${r.accuracy} %</strong>${onTime}`;
    },
    () => cross.setAttribute('visibility', 'hidden'),
  );
  $('score-chart').replaceChildren(chart);
  $('score-legend').innerHTML =
    present.length > 1 ? present.map(({ label, className }) => `<span class="legend-item"><span class="legend-swatch ${className}"></span>${label}</span>`).join('') : '';
  $('score-table').innerHTML = numbersTable(
    ['Passage', 'Date', 'Exercice', 'Justesse'],
    results.map((r, i) => [i + 1, passDateShort(r), MODES.find((m) => m.mode === modeOf(r))!.label, `${r.accuracy} %`]),
  );
}

/** Redessine les graphiques de la partition choisie. */
let drawChosen = () => {};

function renderScores(log: PracticeLog, entries: ScoreEntry[]): void {
  const totals = totalsByScore(log);
  const rows = entries
    .filter((entry) => totals.has(entry.id) || entry.results.length)
    .sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || b.results.length - a.results.length);
  if (rows.length === 0) {
    $('scores').innerHTML = '<p>Rien encore : joue une partition au piano (mode attente, en mesure ou parcours d’étude) pour la voir ici.</p>';
    return;
  }
  const best = (entry: ScoreEntry) => (entry.results.length ? `${Math.max(...entry.results.map((r) => r.accuracy))} %` : '—');
  const lastOf = (entry: ScoreEntry) => (entry.results.length ? `${entry.results[entry.results.length - 1].accuracy} %` : '—');
  $('scores').innerHTML = `<table class="help-table score-progress"><thead><tr><th>Partition</th><th>Temps joué</th><th>Passages</th><th>Dernier</th><th>Meilleur</th></tr></thead><tbody>${rows
    .map(
      (entry) =>
        `<tr data-id="${entry.id}" tabindex="0" class="${entry.results.length ? 'has-chart' : ''}"><td>${entry.title.replace(/</g, '&lt;')}</td><td>${totals.has(entry.id) ? formatPractice(totals.get(entry.id)!) : '—'}</td><td>${entry.results.length}</td><td>${lastOf(entry)}</td><td>${best(entry)}</td></tr>`,
    )
    .join('')}</tbody></table>`;
  const select = (id: string) => {
    const entry = rows.find((row) => row.id === id);
    if (!entry?.results.length) return;
    for (const row of document.querySelectorAll('.score-progress tr')) row.classList.toggle('selected', (row as HTMLElement).dataset.id === id);
    drawChosen = () => {
      renderScoreChart(entry);
      renderTempoChart(entry);
      renderErrorMap(entry);
    };
    drawChosen();
  };
  for (const row of document.querySelectorAll<HTMLTableRowElement>('.score-progress tbody tr')) {
    row.addEventListener('click', () => select(row.dataset.id!));
    row.addEventListener('keydown', (event) => event.key === 'Enter' && select(row.dataset.id!));
  }
  const first = rows.find((row) => row.results.length);
  if (first) select(first.id);
}

const log = loadLog();
const today = localDay(new Date());
renderTiles(log, today);
/** Fiches de la bibliothèque, une fois lues : elles disent quels temps sont des morceaux et lesquels des exercices. */
let entries: ScoreEntry[] | undefined;
void listScores().then((scores) => {
  entries = scores;
  renderWeeks(log, today, entries);
  renderScores(log, entries);
});

// Graphiques dessinés à la largeur de leur place : refaits quand elle change (fenêtre, tablette tournée).
let drawnWidth = 0;
new ResizeObserver(([{ contentRect }]) => {
  if (contentRect.width === drawnWidth) return;
  drawnWidth = contentRect.width;
  renderCalendar(log, today);
  renderDays(log, today);
  if (entries) renderWeeks(log, today, entries);
  drawChosen();
}).observe(document.querySelector('main')!);
