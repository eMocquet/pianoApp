import {
  correctOldConversions,
  createScore,
  importScore,
  listScores,
  protectStorage,
  rateOldConversions,
  storageUsage,
} from '../../storage/library';
import { setupBackup } from './backup-panel';
import { CoursePanel } from './course-panel';
import { setupEditDialogs } from './edit-dialogs';
import { setupImport } from './import-files';
import { libraryTemplate } from './library-template';
import { setupPupils } from './pupil-dialog';
import { RoutinePanel } from './routine-panel';
import { setupScoreList } from './score-list';
import { WelcomePanel } from './welcome-panel';
import { forgetActiveStep } from '../../learning/routine-session';
import { emptyModel } from '../../score/score-model';
import { shelfOf, type ScoreEntry, type Shelf } from '../../storage/score-entry';
import { errorText, plural } from '../../text';
import { $, appRoot, base } from '../../ui/dom';
import { urlOf } from '../../views';

/** Partitions d'exemple, chacune ajoutée une seule fois (supprimée, elle ne revient pas) : clé du navigateur, difficulté. */
const SAMPLES = [
  { file: 'exercice-do-majeur.musicxml', key: 'pianoApp.sampleAdded', difficulty: 1 },
  { file: 'demonstration-notation.musicxml', key: 'pianoApp.sampleAdded.demonstration', difficulty: 3 },
] as const;
const SHELF_KEY = 'pianoApp.libraryShelf';

const app = appRoot();

app.innerHTML = libraryTemplate();

const status = $<HTMLParagraphElement>('status');

// Deux bibliothèques, en onglets : morceaux et exercices. L'onglet ouvert est gardé, et ce qu'on importe ou crée y va.
let shelf: Shelf = localStorage.getItem(SHELF_KEY) === 'exercices' ? 'exercices' : 'morceaux';
const shelfTabs = [...document.querySelectorAll<HTMLButtonElement>('.shelf-tabs [role="tab"]')];
function showShelfTabs(): void {
  for (const tab of shelfTabs) {
    const mine = tab.dataset.shelf === shelf;
    tab.setAttribute('aria-selected', String(mine));
    tab.classList.toggle('active', mine);
    const count = entries.filter((entry) => shelfOf(entry) === tab.dataset.shelf).length;
    tab.querySelector('.shelf-count')!.textContent = `(${count})`;
  }
}
for (const tab of shelfTabs) {
  tab.addEventListener('click', () => {
    shelf = tab.dataset.shelf as Shelf;
    localStorage.setItem(SHELF_KEY, shelf);
    showCourse();
    showShelfTabs();
    scoreList.render();
  });
}

let entries: ScoreEntry[] = [];
setupPupils($<HTMLButtonElement>('pupil'));

// Routine du jour, dans les deux onglets ; revenir à l'accueil quitte l'étape ouverte.
forgetActiveStep();
const routinePanel = new RoutinePanel($<HTMLElement>('routine'), (message) => showMessage(message, true));

// Accueil d'un nouvel élève, à la place de la routine tant qu'il n'a rien joué.
const showRoutine = (shown: boolean) => ($('routine').hidden = !shown);
const welcomePanel = new WelcomePanel($<HTMLElement>('welcome'), (message) => showMessage(message, true), () => showRoutine(true));

// Parcours par niveaux : seulement dans l'onglet Exercices, indépendant de la recherche et des filtres de la liste.
const courseSection = $<HTMLElement>('course');
const coursePanel = new CoursePanel(courseSection, (message) => showMessage(message, true));
function showCourse(): void {
  courseSection.hidden = shelf !== 'exercices';
  if (shelf === 'exercices') coursePanel.render(entries);
}

function showMessage(message: string, error = false): void {
  status.textContent = message;
  status.classList.toggle('error', error);
}

const dialogs = setupEditDialogs(showMessage, refresh);
const scoreList = setupScoreList({
  entries: () => entries,
  shelf: () => shelf,
  showMessage,
  editEntry: (entry) => void dialogs.editEntry(entry),
  editGroup: dialogs.editGroup,
});
setupImport({ shelf: () => shelf, showMessage, refresh, conversionChanged: dialogs.conversionChanged });
const backup = setupBackup({
  showMessage,
  refresh,
  count: () => entries.length,
  hasUserScores: () => entries.some((entry) => !SAMPLES.some((sample) => sample.file === entry.fileName)),
});

async function refresh(): Promise<void> {
  entries = await listScores();
  // Conversions faites avant la note de fiabilité : calculée une fois, depuis le MIDI d'origine.
  if (await rateOldConversions(entries)) entries = await listScores();
  // Conversions d'une version plus ancienne : reprises une fois, et dites.
  const corrected = await correctOldConversions(entries);
  if (corrected.length) showMessage(`Conversion MIDI corrigée : ${corrected.join(', ')}.`);
  entries = await listScores();
  scoreList.fillSuggestions();
  routinePanel.render(entries);
  showRoutine(!welcomePanel.render(entries));
  showCourse();
  showShelfTabs();
  scoreList.render();
  const usage = await storageUsage();
  if (usage) {
    const megabytes = (usage.used / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
    $('storage').textContent =
      `${plural(entries.length, 'partition')} · ${megabytes} Mo utilisés · ` +
      (usage.persisted
        ? 'stockage protégé (Chrome ne l’effacera pas pour faire de la place)'
        : 'stockage du navigateur non protégé : Chrome peut l’effacer si la place manque ; relier un dossier de l’appareil (« Stockage… ») ou exporter régulièrement');
  }
}

// Nouvelle partition à saisir au piano.
const editorUrl = (id: string) => urlOf('saisie', { id });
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
  const entry = await createScore({ title, composer: $<HTMLInputElement>('new-composer').value.trim() }, model, shelf);
  void protectStorage();
  location.assign(editorUrl(entry.id));
});

// Aide : touche ? ou F1, hors des champs de saisie.
document.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (document.querySelector('dialog[open]')) return;
  if (event.key === '?' || event.key === 'F1') {
    event.preventDefault();
    location.assign(urlOf('aide'));
  }
});

/** Partitions d'exemple ajoutées une fois chacune (premier lancement, ou après l'arrivée d'un nouvel exemple). */
async function addSamplesOnce(): Promise<void> {
  for (const sample of SAMPLES) {
    if (localStorage.getItem(sample.key)) continue;
    try {
      const response = await fetch(`${base}samples/${sample.file}`);
      if (!response.ok) continue;
      const result = await importScore(new File([await response.blob()], sample.file), sample.difficulty, 'exercices');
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
    // Stockage protégé demandé à chaque démarrage tant qu'il n'est pas acquis (Chrome l'accorde plus volontiers
    // à l'app installée) ; la ligne du bas est réécrite s'il vient d'être accordé.
    void storageUsage()
      .then(async (usage) => {
        if (usage && !usage.persisted && (await protectStorage())) await refresh();
      })
      .catch(() => undefined);
    await backup.startFolder();
  } catch (error) {
    showMessage(`Bibliothèque inaccessible : ${errorText(error)}`, true);
  }
}
void start();
