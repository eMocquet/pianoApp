import './style.css';
import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  SCORE_EXTENSIONS,
  bestAccuracy,
  deleteScore,
  exportLibrary,
  importScore,
  listScores,
  protectStorage,
  restoreLibrary,
  storageUsage,
  updateScore,
  type Difficulty,
  type ScoreEntry,
} from './library';

const base = import.meta.env.BASE_URL;
const SAMPLE_URL = `${base}samples/exercice-do-majeur.musicxml`;
/** Partition d'exemple ajoutée une seule fois : supprimée, elle ne revient pas. */
const SAMPLE_KEY = 'pianoApp.sampleAdded';
const SORT_KEY = 'pianoApp.librarySort';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

const difficultyOptions = DIFFICULTIES.map(
  (level) => `<option value="${level}">${stars(level)} ${DIFFICULTY_LABELS[level]}</option>`,
).join('');

app.innerHTML = `
  <div class="topbar">
    <header class="toolbar">
      <img class="app-icon" src="${base}icon.svg" alt="" />
      <h1>Bibliothèque</h1>
      <label class="button primary" title="Ajouter des partitions (${SCORE_EXTENSIONS.join(', ')}) ; sur PC, on peut aussi les glisser ici">
        Importer…
        <input id="import" type="file" accept="${SCORE_EXTENSIONS.join(',')}" multiple hidden />
      </label>
      <span class="separator"></span>
      <button id="export" type="button" title="Enregistrer toute la bibliothèque dans un fichier (sauvegarde)">Exporter</button>
      <label class="button" title="Ajouter les partitions d'une sauvegarde (fichier .json exporté)">
        Restaurer…
        <input id="restore" type="file" accept=".json,application/json" hidden />
      </label>
      <span class="separator"></span>
      <a class="button" href="${base}entrainement.html" title="Entraînement aux accords">Accords</a>
      <a class="button" href="${base}midi-test.html" title="Test de la liaison MIDI">MIDI</a>
    </header>
    <div class="subbar">
      <input id="search" type="search" placeholder="Rechercher un titre, un compositeur" aria-label="Rechercher" />
      <label>Tri :
        <select id="sort">
          <option value="recent">dernières ouvertes</option>
          <option value="title">titre</option>
          <option value="difficulty">difficulté</option>
        </select>
      </label>
      <label>Difficulté :
        <select id="level">
          <option value="">toutes</option>
          ${difficultyOptions}
          <option value="none">non notées</option>
        </select>
      </label>
    </div>
  </div>
  <p id="status" class="status" role="status"></p>
  <main class="library">
    <ul id="list" class="score-list"></ul>
    <p id="empty" class="library-empty" hidden></p>
  </main>
  <p id="storage" class="status storage"></p>
  <dialog id="edit" class="edit-dialog" aria-labelledby="edit-heading">
    <form method="dialog">
      <h2 id="edit-heading">Modifier la partition</h2>
      <label>Titre <input id="edit-title" required /></label>
      <label>Compositeur <input id="edit-composer" /></label>
      <label>Difficulté
        <select id="edit-difficulty">
          <option value="">non notée</option>
          ${difficultyOptions}
        </select>
      </label>
      <p class="muted" id="edit-file"></p>
      <div id="edit-conversion" class="conversion" hidden></div>
      <div class="dialog-actions">
        <button value="cancel" type="submit" formnovalidate>Annuler</button>
        <button value="save" type="submit" class="primary">Enregistrer</button>
      </div>
    </form>
  </dialog>
  <dialog id="midi-report" class="edit-dialog wide" aria-labelledby="midi-heading">
    <form method="dialog">
      <h2 id="midi-heading">Partition convertie depuis un fichier MIDI</h2>
      <p>
        Un fichier MIDI dit quelles touches sont jouées et quand, pas comment c'est écrit : la partition a été devinée.
        Elle est jouable, mais à vérifier. Pour une partition propre : ouvrir le fichier MIDI dans MuseScore sur PC,
        corriger, exporter en MusicXML, puis importer ce fichier.
      </p>
      <div id="midi-details"></div>
      <div class="dialog-actions">
        <button value="ok" type="submit" class="primary">Compris</button>
      </div>
    </form>
  </dialog>
  <dialog id="confirm" class="edit-dialog" aria-labelledby="confirm-heading">
    <form method="dialog">
      <h2 id="confirm-heading">Supprimer la partition ?</h2>
      <p id="confirm-text"></p>
      <div class="dialog-actions">
        <button value="cancel" type="submit">Annuler</button>
        <button value="delete" type="submit" class="danger">Supprimer</button>
      </div>
    </form>
  </dialog>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const list = $<HTMLUListElement>('list');
const empty = $<HTMLParagraphElement>('empty');
const search = $<HTMLInputElement>('search');
const sort = $<HTMLSelectElement>('sort');
const level = $<HTMLSelectElement>('level');

let entries: ScoreEntry[] = [];

function stars(difficulty: Difficulty): string {
  return '★'.repeat(difficulty) + '☆'.repeat(5 - difficulty);
}

const formatDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR');
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;

function showMessage(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle('error', error);
}

/** Texte sans accents ni majuscules, pour une recherche tolérante (« debussy » trouve « Débussy »). */
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function visibleEntries(): ScoreEntry[] {
  const words = fold(search.value).split(/\s+/).filter(Boolean);
  const wanted = level.value;
  const shown = entries.filter((entry) => {
    const text = fold(`${entry.title} ${entry.composer}`);
    if (!words.every((word) => text.includes(word))) return false;
    if (wanted === 'none') return !entry.difficulty;
    return !wanted || entry.difficulty === Number(wanted);
  });
  const byTitle = (a: ScoreEntry, b: ScoreEntry) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' });
  const lastUse = (entry: ScoreEntry) => entry.openedAt ?? entry.addedAt;
  const comparators: Record<string, (a: ScoreEntry, b: ScoreEntry) => number> = {
    recent: (a, b) => lastUse(b).localeCompare(lastUse(a)),
    title: byTitle,
    // Du plus facile au plus difficile, les non notées à la fin.
    difficulty: (a, b) => (a.difficulty ?? 6) - (b.difficulty ?? 6) || byTitle(a, b),
  };
  return shown.sort(comparators[sort.value] ?? comparators.recent);
}

function render(): void {
  list.innerHTML = '';
  const shown = visibleEntries();
  for (const entry of shown) list.append(renderEntry(entry));
  empty.hidden = shown.length > 0;
  empty.textContent = entries.length
    ? 'Aucune partition ne correspond à la recherche.'
    : 'La bibliothèque est vide : « Importer… » ajoute des partitions MusicXML (.musicxml, .xml, .mxl) ou MIDI (.mid, converties).';
}

function renderEntry(entry: ScoreEntry): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'score-item';
  const link = document.createElement('a');
  link.className = 'score-open';
  link.href = `${base}partition.html?id=${encodeURIComponent(entry.id)}`;
  const title = document.createElement('span');
  title.className = 'score-title';
  title.textContent = entry.title;
  if (entry.source === 'midi') {
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = 'MIDI';
    badge.title = 'Converti depuis un fichier MIDI : partition devinée, à vérifier';
    title.append(' ', badge);
  }
  const composer = document.createElement('span');
  composer.className = 'score-composer';
  composer.textContent = entry.composer || 'Compositeur inconnu';
  const meta = document.createElement('span');
  meta.className = 'score-meta';
  const best = bestAccuracy(entry);
  meta.textContent = [
    plural(entry.measures, 'mesure'),
    entry.openedAt ? `ouverte le ${formatDate(entry.openedAt)}` : `ajoutée le ${formatDate(entry.addedAt)}, jamais ouverte`,
    best === undefined ? '' : `meilleur score ${best} % (${plural(entry.results.length, 'passage')})`,
  ]
    .filter(Boolean)
    .join(' · ');
  link.append(title, composer, meta);

  const difficulty = document.createElement('span');
  difficulty.className = 'difficulty';
  if (entry.difficulty) {
    difficulty.textContent = stars(entry.difficulty);
    difficulty.title = `Difficulté : ${DIFFICULTY_LABELS[entry.difficulty]}`;
  } else {
    difficulty.textContent = 'non notée';
    difficulty.classList.add('muted');
  }

  const edit = document.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Modifier';
  edit.addEventListener('click', () => editEntry(entry));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Supprimer';
  remove.addEventListener('click', () => confirmDelete(entry));
  item.append(link, difficulty, edit, remove);
  return item;
}

async function refresh(): Promise<void> {
  entries = await listScores();
  render();
  const usage = await storageUsage();
  if (usage) {
    const megabytes = (usage.used / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
    $('storage').textContent =
      `${plural(entries.length, 'partition')} · ${megabytes} Mo utilisés · ` +
      (usage.persisted
        ? 'stockage protégé (Chrome ne l’effacera pas pour faire de la place)'
        : 'stockage non protégé : Chrome peut l’effacer si la place manque ; installer l’app et exporter régulièrement');
  }
}

/** Remarques d'une conversion MIDI, en liste. */
function conversionList(entry: ScoreEntry): HTMLElement[] {
  if (!entry.conversionNotes?.length) return [];
  const list = document.createElement('ul');
  for (const remark of entry.conversionNotes) {
    const item = document.createElement('li');
    item.textContent = remark;
    list.append(item);
  }
  return [list];
}

/** Fenêtre montrée après l'import de fichiers MIDI : ce qui a été deviné, partition par partition. */
function showMidiReport(converted: ScoreEntry[]): void {
  const details = $('midi-details');
  details.replaceChildren();
  for (const entry of converted) {
    const heading = document.createElement('h3');
    heading.textContent = `« ${entry.title} » (${entry.fileName}, ${plural(entry.measures, 'mesure')})`;
    details.append(heading, ...conversionList(entry));
  }
  $<HTMLDialogElement>('midi-report').showModal();
}

// Modification d'une fiche : titre, compositeur, difficulté.
const editDialog = $<HTMLDialogElement>('edit');
let editing: ScoreEntry | undefined;

function editEntry(entry: ScoreEntry): void {
  editing = entry;
  $<HTMLInputElement>('edit-title').value = entry.title;
  $<HTMLInputElement>('edit-composer').value = entry.composer;
  $<HTMLSelectElement>('edit-difficulty').value = entry.difficulty ? String(entry.difficulty) : '';
  $('edit-file').textContent = `Fichier : ${entry.fileName}${entry.source === 'midi' ? ', converti en MusicXML' : ''} (${Math.ceil(entry.size / 1000)} Ko), ajouté le ${formatDate(entry.addedAt)}`;
  const conversion = $('edit-conversion');
  conversion.hidden = !entry.conversionNotes?.length;
  conversion.replaceChildren(...conversionList(entry));
  editDialog.returnValue = '';
  editDialog.showModal();
}

editDialog.addEventListener('close', async () => {
  if (editDialog.returnValue !== 'save' || !editing) return;
  const title = $<HTMLInputElement>('edit-title').value.trim() || editing.title;
  const composer = $<HTMLInputElement>('edit-composer').value.trim();
  const chosen = $<HTMLSelectElement>('edit-difficulty').value;
  await updateScore(editing.id, (entry) => {
    entry.title = title;
    entry.composer = composer;
    entry.difficulty = chosen ? (Number(chosen) as Difficulty) : undefined;
  });
  showMessage(`« ${title} » modifiée.`);
  await refresh();
});

// Suppression, après confirmation.
const confirmDialog = $<HTMLDialogElement>('confirm');
let deleting: ScoreEntry | undefined;

function confirmDelete(entry: ScoreEntry): void {
  deleting = entry;
  const results = entry.results.length ? `, ses réglages et ses ${plural(entry.results.length, 'score')}` : ' et ses réglages';
  $('confirm-text').textContent = `« ${entry.title} »${results} seront effacés de la tablette.`;
  confirmDialog.returnValue = '';
  confirmDialog.showModal();
}

confirmDialog.addEventListener('close', async () => {
  if (confirmDialog.returnValue !== 'delete' || !deleting) return;
  await deleteScore(deleting.id);
  showMessage(`« ${deleting.title} » supprimée.`);
  await refresh();
});

// Import de partitions : bouton ou glisser-déposer.
async function importFiles(files: File[]): Promise<void> {
  if (files.length === 0) return;
  showMessage(`Import de ${plural(files.length, 'fichier')}…`);
  const added: string[] = [];
  const converted: ScoreEntry[] = [];
  const duplicates: string[] = [];
  const errors: string[] = [];
  for (const file of files) {
    const result = await importScore(file);
    if (result.status === 'added') {
      added.push(result.entry.title);
      if (result.entry.source === 'midi') converted.push(result.entry);
    }
    else if (result.status === 'duplicate') duplicates.push(`${file.name} (déjà là : « ${result.entry.title} »)`);
    else errors.push(`${file.name} : ${result.message}`);
  }
  const parts = [];
  if (added.length) parts.push(`${plural(added.length, 'partition')} ${added.length > 1 ? 'ajoutées' : 'ajoutée'} : ${added.map((title) => `« ${title} »`).join(', ')}`);
  if (duplicates.length) parts.push(`déjà dans la bibliothèque : ${duplicates.join(', ')}`);
  if (errors.length) parts.push(`illisible${errors.length > 1 ? 's' : ''} : ${errors.join(' ; ')}`);
  showMessage(`${parts.join(' · ')}.`, errors.length > 0);
  if (added.length) void protectStorage().then(refresh);
  await refresh();
  if (converted.length) showMidiReport(converted);
}

$<HTMLInputElement>('import').addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  void importFiles([...(input.files ?? [])]);
  input.value = ''; // pour pouvoir réimporter le même fichier
});

document.addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dropping');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dropping');
});
document.addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dropping');
  // Les fichiers d'un autre format sont signalés comme illisibles par l'import.
  void importFiles([...(event.dataTransfer?.files ?? [])]);
});

// Sauvegarde : export de toute la bibliothèque, restauration par fusion.
$('export').addEventListener('click', async () => {
  const { blob, count } = await exportLibrary();
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `pianoapp-bibliotheque-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  showMessage(`Sauvegarde de ${plural(count, 'partition')} enregistrée : ${link.download} (dossier Téléchargements).`);
});

$<HTMLInputElement>('restore').addEventListener('change', async (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    const { added, skipped, errors } = await restoreLibrary(file);
    const parts = [`${plural(added, 'partition')} ${added > 1 ? 'ajoutées' : 'ajoutée'}`];
    if (skipped) parts.push(`${skipped} déjà présente${skipped > 1 ? 's' : ''}, laissée${skipped > 1 ? 's' : ''} telle${skipped > 1 ? 's' : ''} quelle${skipped > 1 ? 's' : ''}`);
    if (errors) parts.push(`${errors} illisible${errors > 1 ? 's' : ''}`);
    showMessage(`Sauvegarde restaurée : ${parts.join(', ')}.`, errors > 0);
    if (added) void protectStorage();
  } catch (error) {
    showMessage(`Restauration impossible : ${error instanceof Error ? error.message : String(error)}`, true);
  }
  await refresh();
});

// Recherche, tri (gardé d'une visite à l'autre) et filtre par difficulté.
search.addEventListener('input', render);
level.addEventListener('change', render);
sort.value = localStorage.getItem(SORT_KEY) ?? 'recent';
if (!sort.value) sort.value = 'recent';
sort.addEventListener('change', () => {
  localStorage.setItem(SORT_KEY, sort.value);
  render();
});

/** Premier lancement : la partition d'exemple est ajoutée, pour avoir de quoi essayer tout de suite. */
async function addSampleOnce(): Promise<void> {
  if (localStorage.getItem(SAMPLE_KEY)) return;
  try {
    const response = await fetch(SAMPLE_URL);
    if (!response.ok) return;
    const file = new File([await response.blob()], 'exercice-do-majeur.musicxml');
    const result = await importScore(file, 1);
    if (result.status !== 'error') localStorage.setItem(SAMPLE_KEY, 'yes');
  } catch {
    // Sans réseau au premier lancement : l'exemple sera ajouté à la visite suivante.
  }
}

async function start(): Promise<void> {
  try {
    await addSampleOnce();
    await refresh();
  } catch (error) {
    showMessage(`Bibliothèque inaccessible : ${error instanceof Error ? error.message : String(error)}`, true);
  }
}
void start();
