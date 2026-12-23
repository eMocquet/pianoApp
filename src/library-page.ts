import './style.css';
import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  SCORE_EXTENSIONS,
  bestAccuracy,
  convertMidiEntry,
  deleteScore,
  setMidiPickup,
  exportLibrary,
  importScore,
  listScores,
  protectStorage,
  restoreLibrary,
  saveScoreModel,
  createScore,
  storageUsage,
  updateScore,
  type Difficulty,
  type ScoreEntry,
} from './library';

import { sixteenthsName } from './midi-to-musicxml';
import { emptyModel } from './score-model';

const base = import.meta.env.BASE_URL;
/** Partitions d'exemple, chacune ajoutée une seule fois (supprimée, elle ne revient pas) : clé du navigateur, difficulté. */
const SAMPLES = [
  { file: 'exercice-do-majeur.musicxml', key: 'pianoApp.sampleAdded', difficulty: 1 },
  { file: 'demonstration-notation.musicxml', key: 'pianoApp.sampleAdded.demonstration', difficulty: 3 },
] as const;
const SORT_KEY = 'pianoApp.librarySort';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

/** Armures de 7 bémols à 7 dièses, nommées en majeur et en mineur relatif. */
function keyOptions(): string {
  const major = ['do♭', 'sol♭', 'ré♭', 'la♭', 'mi♭', 'si♭', 'fa', 'do', 'sol', 'ré', 'la', 'mi', 'si', 'fa♯', 'do♯'];
  const minor = ['la♭', 'mi♭', 'si♭', 'fa', 'do', 'sol', 'ré', 'la', 'mi', 'si', 'fa♯', 'do♯', 'sol♯', 'ré♯', 'la♯'];
  return major
    .map((name, index) => {
      const fifths = index - 7;
      const signs = fifths === 0 ? 'sans altération' : `${Math.abs(fifths)} ${fifths > 0 ? '♯' : '♭'}`;
      return `<option value="${fifths}"${fifths === 0 ? ' selected' : ''}>${name} majeur / ${minor[index]} mineur (${signs})</option>`;
    })
    .join('');
}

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
      <button id="new" type="button" title="Créer une partition en la jouant au piano, note par note">Nouvelle partition</button>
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
  <dialog id="new-score" class="edit-dialog" aria-labelledby="new-heading">
    <form method="dialog">
      <h2 id="new-heading">Nouvelle partition</h2>
      <label>Titre <input id="new-title" required /></label>
      <label>Compositeur <input id="new-composer" /></label>
      <label>Mesure
        <select id="new-time">
          ${['2/4', '3/4', '4/4', '2/2', '3/8', '6/8', '9/8', '12/8'].map((time) => `<option${time === '4/4' ? ' selected' : ''}>${time}</option>`).join('')}
        </select>
      </label>
      <label>Armure
        <select id="new-key">${keyOptions()}</select>
      </label>
      <label>Tempo (noires par minute) <input id="new-tempo" type="number" inputmode="numeric" min="30" max="240" value="80" /></label>
      <div class="dialog-actions">
        <button value="cancel" type="submit" formnovalidate>Annuler</button>
        <button value="create" type="submit" class="primary">Créer et saisir</button>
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
  const badges: Partial<Record<NonNullable<ScoreEntry['source']>, [string, string]>> = {
    midi: ['MIDI', 'Converti depuis un fichier MIDI : partition devinée, à vérifier'],
    saisie: ['Saisie', 'Saisie au piano dans l’app : modifiable avec « Saisir »'],
  };
  const badgeInfo = entry.source && badges[entry.source];
  if (badgeInfo) {
    const badge = document.createElement('span');
    badge.className = `badge ${entry.source}`;
    [badge.textContent, badge.title] = badgeInfo;
    title.append(' ', badge);
  }
  const composer = document.createElement('span');
  composer.className = 'score-composer';
  composer.textContent = entry.composer || 'Compositeur inconnu';
  const meta = document.createElement('span');
  meta.className = 'score-meta';
  const best = bestAccuracy(entry);
  const bestTempo = bestAccuracy(entry, 'mesure');
  const scores = [best === undefined ? '' : `${best} % en attente`, bestTempo === undefined ? '' : `${bestTempo} % en mesure`]
    .filter(Boolean)
    .join(', ');
  meta.textContent = [
    plural(entry.measures, 'mesure'),
    entry.openedAt ? `ouverte le ${formatDate(entry.openedAt)}` : `ajoutée le ${formatDate(entry.addedAt)}, jamais ouverte`,
    scores ? `meilleurs scores : ${scores} (${plural(entry.results.length, 'passage')})` : '',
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
  edit.addEventListener('click', () => void editEntry(entry));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Supprimer';
  remove.addEventListener('click', () => confirmDelete(entry));
  item.append(link, difficulty);
  if (entry.model) {
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.textContent = 'Saisir';
    resume.title = 'Reprendre la saisie au piano';
    resume.addEventListener('click', () => location.assign(editorUrl(entry.id)));
    item.append(resume);
  }
  item.append(edit, remove);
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

/**
 * Remarques d'une conversion MIDI et réglage de la levée (le MIDI ne dit pas si le morceau commence par une mesure
 * incomplète) : chaque choix reconvertit et enregistre tout de suite, l'aperçu du début montre où tombent les barres.
 */
async function conversionBlock(entry: ScoreEntry): Promise<HTMLElement> {
  const block = document.createElement('div');
  const remarks = document.createElement('div');
  remarks.append(...conversionList(entry));
  block.append(remarks);
  const conversion = await convertMidiEntry(entry);
  if (!conversion) {
    if (entry.source === 'midi') {
      const note = document.createElement('p');
      note.className = 'muted';
      note.textContent = 'Levée : réimporter le fichier MIDI pour pouvoir la régler (fichier d’origine non gardé à son import).';
      block.append(note);
    }
    return block;
  }
  const label = document.createElement('label');
  label.className = 'pickup';
  label.textContent = 'Levée ';
  const select = document.createElement('select');
  select.add(new Option('aucune (commence sur le temps)', '0'));
  for (let units = 1; units < conversion.measureUnits; units++) select.add(new Option(sixteenthsName(units), String(units)));
  select.value = String(entry.pickup ?? 0);
  label.append(select);
  const preview = document.createElement('p');
  preview.className = 'pickup-preview';
  const showPreview = (text: string) => (preview.textContent = `Début : ${text}`);
  showPreview(conversion.preview);
  select.addEventListener('change', async () => {
    const updated = await setMidiPickup(entry.id, Number(select.value));
    const again = updated && (await convertMidiEntry(updated));
    if (!updated || !again) return;
    showPreview(again.preview);
    remarks.replaceChildren(...conversionList(updated));
    if (editing?.id === updated.id) editing = updated;
    void refresh();
  });
  block.append(label, preview);
  return block;
}

/** Fenêtre montrée après l'import de fichiers MIDI : ce qui a été deviné, partition par partition. */
async function showMidiReport(converted: ScoreEntry[]): Promise<void> {
  const details = $('midi-details');
  details.replaceChildren();
  for (const entry of converted) {
    const heading = document.createElement('h3');
    heading.textContent = `« ${entry.title} » (${entry.fileName}, ${plural(entry.measures, 'mesure')})`;
    details.append(heading, await conversionBlock(entry));
  }
  $<HTMLDialogElement>('midi-report').showModal();
}

// Modification d'une fiche : titre, compositeur, difficulté.
const editDialog = $<HTMLDialogElement>('edit');
let editing: ScoreEntry | undefined;

async function editEntry(entry: ScoreEntry): Promise<void> {
  editing = entry;
  $<HTMLInputElement>('edit-title').value = entry.title;
  $<HTMLInputElement>('edit-composer').value = entry.composer;
  $<HTMLSelectElement>('edit-difficulty').value = entry.difficulty ? String(entry.difficulty) : '';
  $('edit-file').textContent = `Fichier : ${entry.fileName}${entry.source === 'midi' ? ', converti en MusicXML' : ''} (${Math.ceil(entry.size / 1000)} Ko), ajouté le ${formatDate(entry.addedAt)}`;
  const conversion = $('edit-conversion');
  conversion.hidden = !entry.conversionNotes?.length;
  conversion.replaceChildren(await conversionBlock(entry));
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
  // Partition saisie : titre et compositeur sont réécrits dans son fichier.
  if (editing.model) await saveScoreModel(editing.id);
  showMessage(`« ${title} » modifiée.`);
  await refresh();
});

// Nouvelle partition à saisir au piano.
const editorUrl = (id: string) => `${base}saisie.html?id=${encodeURIComponent(id)}`;
const newDialog = $<HTMLDialogElement>('new-score');
$('new').addEventListener('click', () => {
  newDialog.returnValue = '';
  $<HTMLInputElement>('new-title').value = '';
  newDialog.showModal();
});
newDialog.addEventListener('close', async () => {
  if (newDialog.returnValue !== 'create') return;
  const title = $<HTMLInputElement>('new-title').value.trim() || 'Sans titre';
  const [beats, beatType] = $<HTMLSelectElement>('new-time').value.split('/').map(Number);
  const tempo = Math.min(240, Math.max(30, Number($<HTMLInputElement>('new-tempo').value) || 80));
  const model = emptyModel({ beats, beatType, fifths: Number($<HTMLSelectElement>('new-key').value), tempo });
  const entry = await createScore({ title, composer: $<HTMLInputElement>('new-composer').value.trim() }, model);
  void protectStorage();
  location.assign(editorUrl(entry.id));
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
  if (converted.length) await showMidiReport(converted);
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

/** Partitions d'exemple ajoutées une fois chacune (premier lancement, ou après l'arrivée d'un nouvel exemple). */
async function addSamplesOnce(): Promise<void> {
  for (const sample of SAMPLES) {
    if (localStorage.getItem(sample.key)) continue;
    try {
      const response = await fetch(`${base}samples/${sample.file}`);
      if (!response.ok) continue;
      const result = await importScore(new File([await response.blob()], sample.file), sample.difficulty);
      if (result.status !== 'error') localStorage.setItem(sample.key, 'yes');
    } catch {
      // Sans réseau : l'exemple sera ajouté à la visite suivante.
    }
  }
}

async function start(): Promise<void> {
  try {
    await addSamplesOnce();
    await refresh();
  } catch (error) {
    showMessage(`Bibliothèque inaccessible : ${error instanceof Error ? error.message : String(error)}`, true);
  }
}
void start();
