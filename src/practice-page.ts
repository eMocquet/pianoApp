import './style.css';
import { icon, labelled } from './icons';
import { listScores, type ScoreEntry, type ScoreResult } from './library';
import {
  STREAK_DAY_MS,
  formatPractice,
  lastDays,
  loadLog,
  localDay,
  streaks,
  totalsByScore,
  type PracticeLog,
} from './practice-log';

/**
 * Suivi de pratique (pratique.html) : temps joué par jour, jours d'affilée, et progression de chaque partition
 * (justesse de ses passages enregistrés). Graphiques en SVG faits ici, avec infobulles et tableau des chiffres.
 */

const base = import.meta.env.BASE_URL;
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

const SVG_NS = 'http://www.w3.org/2000/svg';
const DAYS = 30;

app.innerHTML = `
  <header class="toolbar">
    <a class="button icon-button" href="${base}" ${labelled('Bibliothèque')}>${icon('library')}</a>
    <h1>Suivi de pratique</h1>
    <span class="separator"></span>
    <a class="button icon-button" href="${base}aide.html#pratique" ${labelled('Aide')}>${icon('help')}</a>
  </header>
  <main class="panel practice-stats viz-root">
    <section class="stat-tiles" id="tiles"></section>
    <section class="viz-card">
      <h2>Temps joué par jour <span class="muted">· ${DAYS} derniers jours</span></h2>
      <div id="days-chart" class="chart"></div>
      <details class="chart-table"><summary>Voir les chiffres</summary><div id="days-table"></div></details>
    </section>
    <section class="viz-card">
      <h2>Progression par partition</h2>
      <p class="muted">Justesse de chaque passage complet enregistré (fenêtre de fin de morceau), et temps joué sur la partition. Toucher une ligne pour voir sa courbe.</p>
      <div id="scores"></div>
      <div id="score-chart-block" hidden>
        <h3 id="score-chart-title"></h3>
        <div id="score-legend" class="chart-legend"></div>
        <div id="score-chart" class="chart"></div>
        <details class="chart-table"><summary>Voir les chiffres</summary><div id="score-table"></div></details>
      </div>
    </section>
  </main>
  <div id="tooltip" class="chart-tooltip" role="status" hidden></div>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tooltip = $<HTMLDivElement>('tooltip');

const dateFormat = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const shortDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'numeric' });
const toDate = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
};

function svg(tag: string, attributes: Record<string, string | number>): SVGElement {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** Infobulle près du pointeur (gardée dans la fenêtre). */
function showTip(event: PointerEvent, html: string): void {
  tooltip.innerHTML = html;
  tooltip.hidden = false;
  const { width, height } = tooltip.getBoundingClientRect();
  const x = Math.min(event.clientX + 14, innerWidth - width - 8);
  const y = event.clientY - height - 12 < 8 ? event.clientY + 16 : event.clientY - height - 12;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}
const hideTip = () => (tooltip.hidden = true);

/** Graduation « ronde » de l'axe des minutes : 4 lignes au plus. */
function niceStep(max: number): number {
  for (const step of [1, 2, 5, 10, 15, 20, 30, 60, 120]) if (max / step <= 4) return step;
  return 240;
}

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
  const width = 720;
  const height = 230;
  const pad = { left: 40, right: 84, top: 24, bottom: 28 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const maxMin = Math.max(STREAK_DAY_MS / 60_000 + 1, ...days.map((d) => d.ms / 60_000));
  const step = niceStep(maxMin);
  const top = Math.ceil(maxMin / step) * step;
  const y = (min: number) => pad.top + plotH - (min / top) * plotH;
  const band = plotW / days.length;
  const barW = Math.min(24, band - 2);
  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart-svg', role: 'img', 'aria-label': `Minutes jouées par jour sur ${DAYS} jours` });
  for (let min = 0; min <= top; min += step) {
    chart.append(svg('line', { x1: pad.left, x2: width - pad.right, y1: y(min), y2: y(min), class: min ? 'grid' : 'axis' }));
    const label = svg('text', { x: pad.left - 6, y: y(min) + 4, class: 'tick', 'text-anchor': 'end' });
    label.textContent = min >= 60 ? `${min / 60} h` : `${min}`;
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
      const x0 = cx - barW / 2;
      const yTop = pad.top + plotH - h;
      const r = Math.min(4, h, barW / 2);
      // Bout arrondi en haut, carré sur l'axe.
      chart.append(
        svg('path', {
          d: `M${x0},${pad.top + plotH} V${yTop + r} Q${x0},${yTop} ${x0 + r},${yTop} H${x0 + barW - r} Q${x0 + barW},${yTop} ${x0 + barW},${yTop + r} V${pad.top + plotH} Z`,
          class: `bar${ms >= STREAK_DAY_MS ? '' : ' bar-short'}`,
        }),
      );
    }
    if (index % 7 === (days.length - 1) % 7) {
      const label = svg('text', { x: cx, y: height - 8, class: 'tick', 'text-anchor': 'middle' });
      label.textContent = day === today ? "auj." : shortDate.format(toDate(day));
      chart.append(label);
    }
    // Zone de survol : toute la colonne du jour.
    const hit = svg('rect', { x: pad.left + band * index, y: pad.top, width: band, height: plotH, class: 'hit' });
    hit.addEventListener('pointermove', (event) => {
      const detail = log[day];
      const parts = detail
        ? [
            Object.values(detail.scores ?? {}).reduce((a, b) => a + b, 0) && `partitions ${formatPractice(Object.values(detail.scores).reduce((a, b) => a + b, 0))}`,
            detail.reading && `lecture de notes ${formatPractice(detail.reading)}`,
            detail.chords && `accords ${formatPractice(detail.chords)}`,
            detail.ear && `oreille ${formatPractice(detail.ear)}`,
          ].filter(Boolean)
        : [];
      showTip(event as PointerEvent, `<strong>${dateFormat.format(toDate(day))}</strong><br>${ms ? formatPractice(ms) : 'pas joué'}${parts.length ? `<br><span class="muted">${parts.join(' · ')}</span>` : ''}`);
    });
    hit.addEventListener('pointerleave', hideTip);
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
  const width = 720;
  const height = 240;
  const pad = { left: 40, right: 150, top: 14, bottom: 30 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const n = results.length;
  const x = (index: number) => pad.left + (n <= 1 ? plotW / 2 : (index / (n - 1)) * plotW);
  const y = (percent: number) => pad.top + plotH - (percent / 100) * plotH;
  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart-svg', role: 'img', 'aria-label': `Justesse des passages de ${entry.title}` });
  for (const percent of [0, 25, 50, 75, 100]) {
    chart.append(svg('line', { x1: pad.left, x2: pad.left + plotW, y1: y(percent), y2: y(percent), class: percent ? 'grid' : 'axis' }));
    const label = svg('text', { x: pad.left - 6, y: y(percent) + 4, class: 'tick', 'text-anchor': 'end' });
    label.textContent = `${percent} %`;
    chart.append(label);
  }
  for (const index of n <= 1 ? [0] : [0, n - 1]) {
    const label = svg('text', { x: x(index), y: height - 10, class: 'tick', 'text-anchor': index === 0 && n > 1 ? 'start' : 'end' });
    label.textContent = `passage ${index + 1} · ${shortDate.format(new Date(results[index].date))}`;
    chart.append(label);
  }
  const present = MODES.filter(({ mode }) => results.some((r) => modeOf(r) === mode));
  const endLabels: { y: number; text: string }[] = [];
  for (const { mode, label, className } of present) {
    const points = results.map((r, i) => ({ r, i })).filter(({ r }) => modeOf(r) === mode);
    if (points.length > 1) {
      chart.append(svg('polyline', { points: points.map(({ r, i }) => `${x(i)},${y(r.accuracy)}`).join(' '), class: `line ${className}` }));
    }
    for (const { r, i } of points) chart.append(svg('circle', { cx: x(i), cy: y(r.accuracy), r: 4.5, class: `dot ${className}` }));
    // Étiquette directe au bout de la ligne (texte en couleur de texte, repère de couleur à côté).
    const last = points[points.length - 1];
    endLabels.push({ y: y(last.r.accuracy) + 4, text: `${label} ${last.r.accuracy} %` });
  }
  // Étiquettes de bout de ligne écartées d'au moins 14 px quand les valeurs sont proches.
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) endLabels[i].y = Math.max(endLabels[i].y, endLabels[i - 1].y + 14);
  for (const { y: labelY, text } of endLabels) {
    const tag = svg('text', { x: pad.left + plotW + 10, y: labelY, class: 'end-label' });
    tag.textContent = text;
    chart.append(tag);
  }
  // Survol : ligne verticale qui suit le passage le plus proche.
  const cross = svg('line', { y1: pad.top, y2: pad.top + plotH, class: 'crosshair', visibility: 'hidden' });
  chart.append(cross);
  const hit = svg('rect', { x: pad.left - 10, y: pad.top, width: plotW + 20, height: plotH, class: 'hit' });
  hit.addEventListener('pointermove', (event) => {
    const box = chart.getBoundingClientRect();
    const px = (((event as PointerEvent).clientX - box.left) / box.width) * width;
    const index = n <= 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round(((px - pad.left) / plotW) * (n - 1))));
    const r = results[index];
    cross.setAttribute('x1', String(x(index)));
    cross.setAttribute('x2', String(x(index)));
    cross.setAttribute('visibility', 'visible');
    const time = new Date(r.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
    const onTime = r.onTimePercent === undefined ? '' : ` · ${r.onTimePercent} % à temps`;
    showTip(event as PointerEvent, `<strong>Passage ${index + 1}</strong> · ${time}<br>${MODES.find((m) => m.mode === modeOf(r))!.label} : <strong>${r.accuracy} %</strong>${onTime}`);
  });
  hit.addEventListener('pointerleave', () => {
    cross.setAttribute('visibility', 'hidden');
    hideTip();
  });
  chart.append(hit);
  $('score-chart').replaceChildren(chart);
  $('score-legend').innerHTML =
    present.length > 1 ? present.map(({ label, className }) => `<span class="legend-item"><span class="legend-swatch ${className}"></span>${label}</span>`).join('') : '';
  $('score-table').innerHTML = `<table class="help-table"><thead><tr><th>Passage</th><th>Date</th><th>Exercice</th><th>Justesse</th></tr></thead><tbody>${results
    .map((r, i) => `<tr><td>${i + 1}</td><td>${new Date(r.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</td><td>${MODES.find((m) => m.mode === modeOf(r))!.label}</td><td>${r.accuracy} %</td></tr>`)
    .join('')}</tbody></table>`;
}

async function renderScores(log: PracticeLog): Promise<void> {
  const entries = await listScores();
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
    renderScoreChart(entry);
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
renderDays(log, today);
void renderScores(log);
