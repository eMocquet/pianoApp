import { homeLink } from '../ui/icons';
import { getFile, getScore } from '../storage/library';
import { $, appRoot } from '../ui/dom';
import { errorText } from '../text';
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';

/**
 * Mise en pages d'une partition de la bibliothèque (?vue=impression&id=…) pour l'imprimer ou l'enregistrer en PDF
 * avec la boîte d'impression du navigateur (« Enregistrer au format PDF »). OSMD dessine chaque page à part ; titre,
 * sous-titre (œuvre) et compositeur (arrangeur compris) sont ceux de la fiche de la bibliothèque.
 */

const FORMAT_KEY = 'pianoApp.printFormat';
// Clé changée le 2026-12-30 : les tailles gardées avant dépendaient de la largeur de la fenêtre.
const SCALE_KEY = 'pianoApp.printSize';

/** Feuilles : règle @page et largeur en millimètres. */
const SHEETS: Record<string, { size: string; width: number }> = {
  A4_P: { size: 'A4 portrait', width: 210 },
  A4_L: { size: 'A4 landscape', width: 297 },
  Letter_P: { size: 'letter portrait', width: 215.9 },
};
/** Hauteur d'une portée imprimée à 100 % (réglage d'origine de MuseScore), et hauteur dessinée par OSMD. */
const STAFF_MM = 7;
const STAFF_PIXELS = 40;

const app = appRoot();
document.body.classList.add('print-page');

app.innerHTML = `
  <header class="toolbar print-toolbar">
    ${homeLink()}
    <h1 id="title">Impression</h1>
    <label>Format
      <select id="format">
        <option value="A4_P">A4 portrait</option>
        <option value="A4_L">A4 paysage</option>
        <option value="Letter_P">Lettre US portrait</option>
      </select>
    </label>
    <label>Taille
      <select id="scale">
        <option value="0.7">petite (70 %)</option>
        <option value="0.85">moyenne (85 %)</option>
        <option value="1">normale (100 %)</option>
        <option value="1.15">grande (115 %)</option>
        <option value="1.3">très grande (130 %)</option>
      </select>
    </label>
    <button id="print" type="button" class="primary" disabled>Imprimer / PDF…</button>
  </header>
  <p id="status" class="status print-status" role="status">Mise en pages…</p>
  <main id="pages" class="print-pages"></main>
`;

const status = $<HTMLParagraphElement>('status');
const format = $<HTMLSelectElement>('format');
const scale = $<HTMLSelectElement>('scale');
const printButton = $<HTMLButtonElement>('print');
const pages = $<HTMLElement>('pages');
format.value = localStorage.getItem(FORMAT_KEY) ?? 'A4_P';
if (!format.value) format.value = 'A4_P';
scale.value = localStorage.getItem(SCALE_KEY) ?? '1';
if (!scale.value) scale.value = '1';

/** Taille de la feuille pour la règle @page, d'après le format choisi. */
function applyPageSize(): void {
  let style = document.getElementById('page-size') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'page-size';
    document.head.append(style);
  }
  style.textContent = `@page { size: ${SHEETS[format.value].size}; margin: 0; }`;
  pages.dataset.format = format.value;
}

let osmd: OpenSheetMusicDisplay | undefined;

function draw(): void {
  if (!osmd) return;
  const started = performance.now();
  printButton.disabled = true;
  applyPageSize();
  osmd.setOptions({ pageFormat: format.value });
  osmd.Zoom = Number(scale.value);
  // OSMD dessine à la largeur de son cadre : fixée le temps du dessin, sinon la taille imprimée suivrait la fenêtre.
  pages.style.width = `${Math.round((SHEETS[format.value].width * STAFF_PIXELS) / STAFF_MM)}px`;
  try {
    osmd.render();
  } finally {
    pages.style.width = '';
  }
  const count = pages.querySelectorAll('svg').length;
  status.textContent = `${count} page${count > 1 ? 's' : ''} (${Math.round(performance.now() - started)} ms). « Imprimer / PDF… » puis, comme imprimante, « Enregistrer au format PDF ».`;
  printButton.disabled = false;
}

async function start(): Promise<void> {
  const id = new URLSearchParams(location.search).get('id');
  const entry = id ? await getScore(id) : undefined;
  const file = entry && (await getFile(entry.id));
  if (!entry || !file) {
    status.textContent = 'Partition introuvable dans la bibliothèque.';
    status.classList.add('error');
    return;
  }
  document.title = `${entry.title} — pianoApp`;
  $('title').textContent = entry.title;
  osmd = new OpenSheetMusicDisplay(pages, {
    autoResize: false,
    backend: 'svg',
    drawTitle: true,
    drawSubtitle: true,
    drawComposer: true,
    drawPartNames: false,
    pageFormat: format.value,
    pageBackgroundColor: '#FFFFFF',
    followCursor: false,
  });
  await osmd.load(file, entry.title);
  const sheet = osmd.Sheet;
  sheet.TitleString = entry.title;
  sheet.SubtitleString = entry.work && entry.work !== entry.title ? entry.work : '';
  const composer = entry.composer || sheet.ComposerString;
  sheet.ComposerString = [composer, entry.arranger ? `arr. ${entry.arranger}` : ''].filter(Boolean).join(', ');
  draw();
}

format.addEventListener('change', () => {
  localStorage.setItem(FORMAT_KEY, format.value);
  draw();
});
scale.addEventListener('change', () => {
  localStorage.setItem(SCALE_KEY, scale.value);
  draw();
});
printButton.addEventListener('click', () => window.print());

start().catch((error: unknown) => {
  status.textContent = `Mise en pages impossible : ${errorText(error)}`;
  status.classList.add('error');
});
