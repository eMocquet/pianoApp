import './style.css';
import { icon, labelled } from './icons';
import { OpenSheetMusicDisplay } from 'opensheetmusicdisplay';
import { getFile, getScore } from './library';

/**
 * Mise en pages d'une partition de la bibliothèque (impression.html?id=…) pour l'imprimer ou l'enregistrer en PDF
 * avec la boîte d'impression du navigateur (« Enregistrer au format PDF »). OSMD dessine chaque page à part ; titre,
 * sous-titre (œuvre) et compositeur (arrangeur compris) sont ceux de la fiche de la bibliothèque.
 */

const base = import.meta.env.BASE_URL;
const FORMAT_KEY = 'pianoApp.printFormat';
const SCALE_KEY = 'pianoApp.printScale';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');
document.body.classList.add('print-page');

app.innerHTML = `
  <header class="toolbar print-toolbar">
    <a class="button icon-button" href="${base}" ${labelled('Bibliothèque')}>${icon('library')}</a>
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

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const format = $<HTMLSelectElement>('format');
const scale = $<HTMLSelectElement>('scale');
const printButton = $<HTMLButtonElement>('print');
const pages = $<HTMLElement>('pages');
format.value = localStorage.getItem(FORMAT_KEY) ?? 'A4_P';
if (!format.value) format.value = 'A4_P';
scale.value = localStorage.getItem(SCALE_KEY) ?? '0.85';
if (!scale.value) scale.value = '0.85';

/** Taille de la feuille pour la règle @page, d'après le format choisi. */
function applyPageSize(): void {
  const sizes: Record<string, string> = { A4_P: 'A4 portrait', A4_L: 'A4 landscape', Letter_P: 'letter portrait' };
  let style = document.getElementById('page-size') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'page-size';
    document.head.append(style);
  }
  style.textContent = `@page { size: ${sizes[format.value] ?? 'A4 portrait'}; margin: 0; }`;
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
  osmd.render();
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
  status.textContent = `Mise en pages impossible : ${error instanceof Error ? error.message : String(error)}`;
  status.classList.add('error');
});
