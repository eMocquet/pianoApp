import {
  isScoreFile,
  updateScores,
  convertMidiEntry,
  correctOldConversions,
  deleteScore,
  setMidiOptions,
  importScore,
  outOfRangeText,
  listScores,
  protectStorage,
  rateOldConversions,
  saveScoreModel,
  createScore,
  storageUsage,
  updateScore,
} from '../../storage/library';
import { TIME_SIGNATURES, sixteenthsName, type MeterSuggestion, type TimeSignature } from '../../midi/midi-to-musicxml';
import { CoursePanel } from './course-panel';
import { setupPupils } from './pupil-dialog';
import { WelcomePanel } from './welcome-panel';
import { listPupils } from '../../storage/pupils';
import { RoutinePanel } from './routine-panel';
import { forgetActiveStep } from '../../learning/routine-session';
import { emptyModel } from '../../score/score-model';
import {
  chooseFolder,
  folderScoreCount,
  folderStatus,
  forgetFolder,
  loadFromFolder,
  reconnectFolder,
  syncNow,
  type FolderStatus,
} from '../../storage/device-folder';
import { $, appRoot, base } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { CONFORMITY, conformityOf, type ConformityKey } from './conformity';
import {
  DIFFICULTY_LABELS,
  GENRES,
  bestAccuracy,
  shelfOf,
  stars,
  type Difficulty,
  type ScoreEntry,
  type Shelf,
} from '../../storage/score-entry';
import { exportLibrary, restoreLibrary } from '../../storage/backup';
import { libraryTemplate } from './library-template';
import { errorText, formatDate, plural } from '../../text';
import { urlOf } from '../../views';


/** Partitions d'exemple, chacune ajoutée une seule fois (supprimée, elle ne revient pas) : clé du navigateur, difficulté. */
const SAMPLES = [
  { file: 'exercice-do-majeur.musicxml', key: 'pianoApp.sampleAdded', difficulty: 1 },
  { file: 'demonstration-notation.musicxml', key: 'pianoApp.sampleAdded.demonstration', difficulty: 3 },
] as const;
const SORT_KEY = 'pianoApp.librarySort';
const SHELF_KEY = 'pianoApp.libraryShelf';
const SHELF_LABELS: Record<Shelf, string> = { morceaux: 'Morceaux', exercices: 'Exercices' };
const GROUP_KEY = 'pianoApp.libraryGroup';

const app = appRoot();



app.innerHTML = libraryTemplate();

const status = $<HTMLParagraphElement>('status');
const list = $<HTMLUListElement>('list');
const empty = $<HTMLParagraphElement>('empty');
const search = $<HTMLInputElement>('search');
const sort = $<HTMLSelectElement>('sort');
const level = $<HTMLSelectElement>('level');
const genreFilter = $<HTMLSelectElement>('genre');
const grouping = $<HTMLSelectElement>('group');
const conformityFilter = $<HTMLSelectElement>('conformity');
const likedFilter = $<HTMLSelectElement>('liked');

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
    render();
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

/** Texte sans accents ni majuscules, pour une recherche tolérante (« debussy » trouve « Débussy »). */
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const byText = (a = '', b = '') => {
  // Champ vide en dernier, quel que soit le tri.
  if (!a !== !b) return a ? -1 : 1;
  return a.localeCompare(b, 'fr', { sensitivity: 'base' });
};



/** Avis sur une partition ; toucher le cœur passe au suivant (`next`) : vide, plein, barré, vide… */
type Opinion = 'yes' | 'none' | 'no';
const OPINIONS: Record<Opinion, { order: number; liked: boolean | undefined; next: Opinion; label: string; title: string }> = {
  yes: { order: 0, liked: true, next: 'no', label: 'aimée', title: 'Partition aimée : toucher pour l’écarter (cœur barré)' },
  none: { order: 1, liked: undefined, next: 'yes', label: 'sans avis', title: 'Sans avis : toucher si tu aimes cette partition' },
  no: { order: 2, liked: false, next: 'none', label: 'écartée', title: 'Partition écartée : toucher pour retirer l’avis' },
};
const opinionOf = ({ liked }: ScoreEntry): Opinion => (liked === undefined ? 'none' : liked ? 'yes' : 'no');

function visibleEntries(): ScoreEntry[] {
  const words = fold(search.value).split(/\s+/).filter(Boolean);
  const wanted = level.value;
  const genre = genreFilter.value;
  const shown = entries.filter((entry) => {
    if (shelfOf(entry) !== shelf) return false;
    const text = fold(
      [entry.title, entry.composer, entry.work, entry.genre, entry.arranger, ...(entry.tags ?? [])].filter(Boolean).join(' '),
    );
    if (!words.every((word) => text.includes(word))) return false;
    if (genre === 'none' ? entry.genre : genre && entry.genre !== genre) return false;
    if (conformityFilter.value && conformityOf(entry).key !== conformityFilter.value) return false;
    if (likedFilter.value && opinionOf(entry) !== likedFilter.value) return false;
    if (wanted === 'none') return !entry.difficulty;
    return !wanted || entry.difficulty === Number(wanted);
  });
  const byTitle = (a: ScoreEntry, b: ScoreEntry) => byText(a.title, b.title);
  const lastUse = (entry: ScoreEntry) => entry.openedAt ?? entry.addedAt;
  const comparators: Record<string, (a: ScoreEntry, b: ScoreEntry) => number> = {
    recent: (a, b) => lastUse(b).localeCompare(lastUse(a)),
    title: byTitle,
    work: (a, b) => byText(a.work, b.work) || byTitle(a, b),
    genre: (a, b) => byText(a.genre, b.genre) || byText(a.work, b.work) || byTitle(a, b),
    composer: (a, b) => byText(a.composer, b.composer) || byTitle(a, b),
    // À relire d'abord, puis les plus mal notées en premier dans chaque état.
    conformity: (a, b) =>
      CONFORMITY[conformityOf(a).key].order - CONFORMITY[conformityOf(b).key].order ||
      (b.quality?.points ?? 0) - (a.quality?.points ?? 0) ||
      byTitle(a, b),
    // Du plus facile au plus difficile, les non notées à la fin.
    difficulty: (a, b) => (a.difficulty ?? 6) - (b.difficulty ?? 6) || byTitle(a, b),
    // Aimées, puis sans avis, puis écartées.
    liked: (a, b) => OPINIONS[opinionOf(a)].order - OPINIONS[opinionOf(b)].order || byTitle(a, b),
  };
  return shown.sort(comparators[sort.value] ?? comparators.recent);
}

type GroupKey = 'work' | 'genre' | 'composer' | 'arranger' | 'difficulty' | 'conformity' | 'tag';
const GROUP_EMPTY: Record<GroupKey, string> = {
  work: 'Sans œuvre',
  genre: 'Sans genre',
  composer: 'Compositeur inconnu',
  arranger: 'Sans arrangeur',
  difficulty: 'Non notées',
  conformity: 'Non évaluées',
  tag: 'Sans étiquette',
};

/** Groupes d'une partition (plusieurs pour les étiquettes) ; '' : la partition va dans le groupe « Sans … ». */
function groupsOf(entry: ScoreEntry, key: GroupKey): string[] {
  switch (key) {
    case 'difficulty':
      return [entry.difficulty ? String(entry.difficulty) : ''];
    case 'tag':
      return entry.tags?.length ? entry.tags : [''];
    case 'conformity': {
      const key = conformityOf(entry).key;
      return [key === 'aucune' ? '' : key];
    }
    default:
      return [entry[key]?.trim() ?? ''];
  }
}

function groupLabel(key: GroupKey, name: string): string {
  if (!name) return GROUP_EMPTY[key];
  if (key === 'conformity') return CONFORMITY[name as ConformityKey].label.replace('✓ ', '');
  if (key === 'difficulty') {
    const level = Number(name) as Difficulty;
    return `${stars(level)} ${DIFFICULTY_LABELS[level]}`;
  }
  return name;
}

/** Groupes ouverts, gardés d'une visite à l'autre (clé « regroupement:nom ») ; les autres sont repliés. */
const OPEN_GROUPS_KEY = 'pianoApp.libraryOpenGroups';
const openGroups = new Set<string>(JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) ?? '[]') as string[]);
/** Pendant une recherche ou un filtre, tout est ouvert pour montrer les résultats, sauf les groupes repliés ici. */
const closedInSearch = new Set<string>();
const filtering = () => !!(search.value.trim() || level.value || genreFilter.value || conformityFilter.value || likedFilter.value);
const isOpen = (id: string) => (filtering() ? !closedInSearch.has(id) : openGroups.has(id));
function setOpen(ids: string[], open: boolean): void {
  for (const id of ids) {
    if (filtering() ? !open : open) (filtering() ? closedInSearch : openGroups).add(id);
    else (filtering() ? closedInSearch : openGroups).delete(id);
  }
  localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify([...openGroups]));
  render();
}
/** Groupes affichés, pour « Tout déplier » et « Tout replier ». */
let shownGroups: string[] = [];
const foldAll = $<HTMLButtonElement>('fold-all');
foldAll.addEventListener('click', () => setOpen(shownGroups, !shownGroups.some(isOpen)));

/** En-tête des colonnes : un clic trie la liste sur la colonne. */
function headerRow(): HTMLLIElement {
  const row = document.createElement('li');
  row.className = 'score-item score-header';
  const columns: [string, string, string][] = [
    ['Titre', 'title', 'col-title'],
    ['Œuvre', 'work', 'col-work'],
    ['Genre', 'genre', 'col-genre'],
    ['Compositeur', 'composer', 'col-composer'],
    ['Conformité', 'conformity', 'col-conformity'],
    ['Difficulté', 'difficulty', 'col-difficulty'],
    ['J’aime', 'liked', 'col-liked'],
  ];
  for (const [label, key, className] of columns) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `column-sort ${className}${sort.value === key ? ' active' : ''}`;
    button.textContent = label;
    button.title = key === 'liked' ? 'Mettre les partitions aimées en premier' : `Trier par ${label.toLowerCase()}`;
    button.addEventListener('click', () => {
      sort.value = key;
      localStorage.setItem(SORT_KEY, key);
      render();
    });
    row.append(button);
  }
  row.append(document.createElement('span'));
  return row;
}

function render(): void {
  list.innerHTML = '';
  showShelfTabs();
  const shown = visibleEntries();
  shownGroups = [];
  foldAll.hidden = true;
  empty.hidden = shown.length > 0;
  const onShelf = entries.some((entry) => shelfOf(entry) === shelf);
  empty.textContent = onShelf
    ? 'Aucune partition ne correspond à la recherche.'
    : entries.length
      ? `Aucune partition dans les ${SHELF_LABELS[shelf].toLowerCase()} : ce qu'on importe ou crée dans cet onglet y est rangé, et « Modifier » déplace une partition d'une bibliothèque à l'autre.`
    : 'La bibliothèque est vide : « Importer… » ou « Dossier… » ajoute des partitions MusicXML (.musicxml, .xml, .mxl) ou MIDI (.mid, converties).';
  if (!shown.length) return;
  list.append(headerRow());
  const key = grouping.value as GroupKey | '';
  if (!key) {
    for (const entry of shown) list.append(renderEntry(entry));
    return;
  }
  const groups = new Map<string, ScoreEntry[]>();
  for (const entry of shown) {
    for (const name of groupsOf(entry, key)) {
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(entry);
    }
  }
  const names = [...groups.keys()].sort((a, b) =>
    key === 'difficulty'
      ? (Number(a) || 6) - (Number(b) || 6)
      : key === 'conformity'
        ? CONFORMITY[(a || 'aucune') as ConformityKey].order - CONFORMITY[(b || 'aucune') as ConformityKey].order
        : byText(a, b),
  );
  shownGroups = names.map((name) => `${key}:${name}`);
  foldAll.hidden = false;
  foldAll.textContent = shownGroups.some(isOpen) ? 'Tout replier' : 'Tout déplier';
  for (const name of names) {
    const members = groups.get(name)!;
    const id = `${key}:${name}`;
    const folded = !isOpen(id);
    const head = document.createElement('li');
    head.className = 'group-head';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'group-toggle';
    toggle.setAttribute('aria-expanded', String(!folded));
    toggle.textContent = `${folded ? '▸' : '▾'} ${groupLabel(key, name)}`;
    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = plural(members.length, 'partition');
    toggle.append(' ', count);
    toggle.addEventListener('click', () => {
      setOpen([id], folded);
      list.querySelector<HTMLButtonElement>(`[data-group="${CSS.escape(id)}"]`)?.focus(); // liste redessinée
    });
    toggle.dataset.group = id;
    const change = document.createElement('button');
    change.type = 'button';
    change.textContent = 'Modifier le groupe…';
    change.title = 'Donner le même genre, la même œuvre, le même compositeur… à toutes les partitions du groupe';
    change.addEventListener('click', () => editGroup(groupLabel(key, name), members));
    head.append(toggle, change);
    list.append(head);
    if (!folded) for (const entry of members) list.append(renderEntry(entry));
  }
}

function cell(className: string, text: string | undefined, placeholder = ''): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `score-cell ${className}`;
  span.textContent = text || placeholder;
  if (!text) span.classList.add('muted');
  if (text) span.title = text;
  return span;
}

/** Cœur d'une partition (vide, plein ou barré) ; le toucher l'enregistre sans déplacer la ligne sous le doigt. */
function likeButton(entry: ScoreEntry): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'like col-liked';
  button.dataset.like = entry.id;
  showLike(button, entry);
  button.addEventListener('click', async () => {
    const { liked } = OPINIONS[OPINIONS[opinionOf(entry)].next];
    try {
      await updateScore(entry.id, (saved) => {
        saved.liked = liked;
      });
    } catch (error) {
      showMessage(`Cœur non enregistré : ${error instanceof Error ? error.message : String(error)}`, true);
      return;
    }
    entry.liked = liked;
    // La même partition peut être affichée dans plusieurs groupes (étiquettes).
    for (const other of list.querySelectorAll<HTMLButtonElement>('.like')) if (other.dataset.like === entry.id) showLike(other, entry);
  });
  return button;
}

function showLike(button: HTMLButtonElement, entry: ScoreEntry): void {
  const opinion = opinionOf(entry);
  button.dataset.opinion = opinion;
  button.innerHTML = icon(opinion === 'no' ? 'heartOff' : 'heart');
  button.setAttribute('aria-label', `Avis sur « ${entry.title} » : ${OPINIONS[opinion].label}`);
  button.title = OPINIONS[opinion].title;
}

function renderEntry(entry: ScoreEntry): HTMLLIElement {
  const item = document.createElement('li');
  item.className = 'score-item';
  const link = document.createElement('a');
  link.className = 'score-open';
  link.href = urlOf('partition', { id: entry.id });
  const main = document.createElement('span');
  main.className = 'score-cell col-title';
  const title = document.createElement('span');
  title.className = 'score-title';
  title.textContent = entry.title;
  title.title = entry.title;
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
  main.append(title, meta);
  if (entry.tags?.length) {
    const tags = document.createElement('span');
    tags.className = 'tags';
    for (const tag of entry.tags) {
      const chip = document.createElement('span');
      chip.className = 'tag';
      chip.textContent = tag;
      tags.append(chip);
    }
    main.append(tags);
  }
  const composer = cell('col-composer', entry.composer, 'inconnu');
  if (entry.arranger) {
    const arranger = document.createElement('span');
    arranger.className = 'score-meta';
    arranger.textContent = `arr. ${entry.arranger}`;
    composer.append(arranger);
    composer.title = `${entry.composer || 'Compositeur inconnu'}, arrangement : ${entry.arranger}`;
  }
  const { key: conformityKey, detail } = conformityOf(entry);
  const conformity = document.createElement('span');
  conformity.className = `score-cell col-conformity conformity ${conformityKey}`;
  conformity.title = detail;
  const dot = document.createElement('span');
  dot.className = 'dot';
  const conformityLabel = document.createElement('span');
  conformityLabel.className = 'label';
  conformityLabel.textContent = CONFORMITY[conformityKey].label;
  conformity.append(dot, conformityLabel);
  link.append(main, cell('col-work', entry.work, '—'), cell('col-genre', entry.genre, '—'), composer, conformity);

  const difficulty = document.createElement('span');
  difficulty.className = 'difficulty col-difficulty';
  if (entry.difficulty) {
    difficulty.textContent = stars(entry.difficulty);
    difficulty.title = `Difficulté : ${DIFFICULTY_LABELS[entry.difficulty]}`;
  } else {
    difficulty.textContent = 'non notée';
    difficulty.classList.add('muted');
  }

  const actions = document.createElement('span');
  actions.className = 'score-actions';
  if (entry.model) {
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.textContent = 'Saisir';
    resume.title = 'Reprendre la saisie au piano';
    resume.addEventListener('click', () => location.assign(editorUrl(entry.id)));
    actions.append(resume);
  }
  const pdf = document.createElement('button');
  pdf.type = 'button';
  pdf.textContent = 'PDF';
  pdf.title = 'Mettre la partition en pages A4, pour l’imprimer ou l’enregistrer en PDF';
  pdf.addEventListener('click', () => location.assign(urlOf('impression', { id: entry.id })));
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Modifier';
  edit.title = 'Titre, œuvre, genre, compositeur, difficulté… ou supprimer';
  edit.addEventListener('click', () => void editEntry(entry));
  actions.append(pdf, edit);
  item.append(link, difficulty, likeButton(entry), actions);
  return item;
}

/** Listes de suggestions des champs (œuvres, genres… déjà utilisés) et choix du filtre par genre. */
function fillSuggestions(): void {
  const values = (pick: (entry: ScoreEntry) => string | undefined, extra: string[] = []) =>
    [...new Set([...extra, ...entries.map(pick).filter((value): value is string => !!value?.trim())])].sort((a, b) =>
      byText(a, b),
    );
  const fill = (id: string, items: string[]) =>
    $(id).replaceChildren(...items.map((value) => new Option(value, value)));
  const genres = values((entry) => entry.genre, GENRES);
  fill('works', values((entry) => entry.work));
  fill('genres', genres);
  fill('composers', values((entry) => entry.composer));
  fill('arrangers', values((entry) => entry.arranger));
  const used = values((entry) => entry.genre);
  const current = genreFilter.value;
  genreFilter.replaceChildren(new Option('tous', ''), ...used.map((genre) => new Option(genre, genre)), new Option('sans genre', 'none'));
  genreFilter.value = [...genreFilter.options].some((option) => option.value === current) ? current : '';
}

async function refresh(): Promise<void> {
  entries = await listScores();
  // Conversions faites avant la note de fiabilité : calculée une fois, depuis le MIDI d'origine.
  if (await rateOldConversions(entries)) entries = await listScores();
  // Conversions d'une version plus ancienne : reprises une fois, et dites.
  const corrected = await correctOldConversions(entries);
  if (corrected.length) showMessage(`Conversion MIDI corrigée : ${corrected.join(', ')}.`);
  entries = await listScores();
  fillSuggestions();
  routinePanel.render(entries);
  showRoutine(!welcomePanel.render(entries));
  showCourse();
  render();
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

const timeText = (time: TimeSignature) => `${time.beats}/${time.beatType}`;
const pickupText = (units: number) =>
  units ? `levée ${/^\d/.test(sixteenthsName(units)) ? 'de' : 'd’une'} ${sixteenthsName(units)}` : 'sans levée';

/**
 * Remarques d'une conversion MIDI, et réglages de la mesure et de la levée (un MIDI ne dit pas toujours la mesure, et
 * jamais si le morceau commence par une mesure incomplète) : chaque choix reconvertit et enregistre tout de suite ;
 * l'aperçu du début montre où tombent les barres, la suggestion dit quelle mesure colle le mieux aux notes fortes.
 */
async function conversionBlock(entry: ScoreEntry): Promise<HTMLElement> {
  const block = document.createElement('div');
  const remarks = document.createElement('div');
  remarks.append(...conversionList(entry));
  block.append(remarks);
  let conversion = await convertMidiEntry(entry);
  if (!conversion) {
    if (entry.source === 'midi') {
      const note = document.createElement('p');
      note.className = 'muted';
      note.textContent = 'Mesure et levée : réimporter le fichier MIDI pour pouvoir les régler (fichier d’origine non gardé à son import).';
      block.append(note);
    }
    return block;
  }

  const timeLabel = document.createElement('label');
  timeLabel.className = 'pickup';
  timeLabel.textContent = 'Mesure ';
  const timeSelect = document.createElement('select');
  timeSelect.add(new Option(conversion.fileTime ? `celle du fichier (${conversion.fileTime})` : 'absente du fichier : 4/4', ''));
  for (const time of TIME_SIGNATURES) timeSelect.add(new Option(timeText(time), timeText(time)));
  timeSelect.value = entry.timeSignature ? timeText(entry.timeSignature) : '';
  timeLabel.append(timeSelect);

  const pickupLabel = document.createElement('label');
  pickupLabel.className = 'pickup';
  pickupLabel.textContent = 'Levée ';
  const pickupSelect = document.createElement('select');
  pickupLabel.append(pickupSelect);
  const fillPickups = (measureUnits: number, value: number) => {
    pickupSelect.replaceChildren(new Option('aucune (commence sur le temps)', '0'));
    for (let units = 1; units < measureUnits; units++) pickupSelect.add(new Option(sixteenthsName(units), String(units)));
    pickupSelect.value = String(value < measureUnits ? value : 0);
  };
  fillPickups(conversion.measureUnits, entry.pickup ?? 0);

  const suggestion = document.createElement('div');
  suggestion.className = 'meter-suggestion';
  const preview = document.createElement('p');
  preview.className = 'pickup-preview';

  const show = (current: NonNullable<typeof conversion>, pickup: number) => {
    preview.textContent = `Début (${timeText(current.time)}, ${pickupText(pickup)}) : ${current.preview}`;
    suggestion.replaceChildren();
    const [best, second] = current.meterSuggestions;
    if (!best) return;
    const text = document.createElement('span');
    const same = (item: MeterSuggestion) => item.beats === current.time.beats && item.beatType === current.time.beatType && item.pickup === pickup;
    const unsure = second && second.score >= 0.95;
    text.textContent =
      `Suggestion d’après les notes fortes : ${timeText(best)}, ${pickupText(best.pickup)}` +
      (unsure ? ` (incertain : ${timeText(second)}, ${pickupText(second.pickup)} presque aussi probable)` : '') +
      (same(best) ? ' : c’est le réglage actuel.' : '.');
    suggestion.append(text);
    if (!same(best)) {
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.textContent = 'Appliquer';
      apply.addEventListener('click', () => void change({ time: { beats: best.beats, beatType: best.beatType }, pickup: best.pickup }));
      suggestion.append(' ', apply);
    }
  };

  const change = async (options: { time?: TimeSignature | null; pickup?: number }) => {
    const updated = await setMidiOptions(entry.id, options);
    const again = updated && (await convertMidiEntry(updated));
    if (!updated || !again) return;
    conversion = again;
    timeSelect.value = updated.timeSignature ? timeText(updated.timeSignature) : '';
    fillPickups(again.measureUnits, updated.pickup ?? 0);
    show(again, updated.pickup ?? 0);
    remarks.replaceChildren(...conversionList(updated));
    if (editing?.id === updated.id) editing = updated;
    void refresh();
  };
  timeSelect.addEventListener('change', () => {
    const [beats, beatType] = timeSelect.value.split('/').map(Number);
    void change({ time: timeSelect.value ? { beats, beatType } : null });
  });
  pickupSelect.addEventListener('change', () => void change({ pickup: Number(pickupSelect.value) }));

  show(conversion, entry.pickup ?? 0);
  block.append(timeLabel, suggestion, pickupLabel, preview);
  return block;
}

/** Fenêtre montrée après l'import de fichiers MIDI : ce qui a été deviné, partition par partition. */
async function showMidiReport(converted: ScoreEntry[]): Promise<void> {
  const details = $('midi-details');
  details.replaceChildren();
  // Gros lot (dossier entier) : une ligne repliée par partition, à déplier pour régler sa levée.
  const folded = converted.length > 3;
  if (folded) {
    const intro = document.createElement('p');
    intro.textContent = `${plural(converted.length, 'partition')} : déplier une ligne pour voir ses remarques et régler sa levée (aussi possible plus tard dans « Modifier »).`;
    details.append(intro);
  }
  for (const entry of converted) {
    const label = `« ${entry.title} » (${entry.fileName}, ${plural(entry.measures, 'mesure')})`;
    if (folded) {
      const block = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = label;
      block.append(summary, await conversionBlock(entry));
      details.append(block);
    } else {
      const heading = document.createElement('h3');
      heading.textContent = label;
      details.append(heading, await conversionBlock(entry));
    }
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
  $<HTMLInputElement>('edit-work').value = entry.work ?? '';
  $<HTMLInputElement>('edit-genre').value = entry.genre ?? '';
  $<HTMLInputElement>('edit-arranger').value = entry.arranger ?? '';
  $<HTMLInputElement>('edit-tags').value = (entry.tags ?? []).join(', ');
  $<HTMLSelectElement>('edit-review').value = entry.review ?? '';
  $<HTMLSelectElement>('edit-shelf').value = shelfOf(entry);
  const quality = $('edit-quality');
  quality.hidden = !entry.quality;
  if (entry.quality) {
    const heading = document.createElement('p');
    heading.textContent = `Fiabilité de la conversion : ${entry.quality.level} (${entry.quality.points} pt${entry.quality.points > 1 ? 's' : ''}).`;
    const items = document.createElement('ul');
    for (const issue of entry.quality.issues.length ? entry.quality.issues : ['aucun défaut relevé']) {
      const item = document.createElement('li');
      item.textContent = issue;
      items.append(item);
    }
    quality.replaceChildren(heading, items);
  }
  $<HTMLSelectElement>('edit-difficulty').value = entry.difficulty ? String(entry.difficulty) : '';
  $('edit-file').textContent = `Fichier : ${entry.fileName}${entry.source === 'midi' ? ', converti en MusicXML' : ''} (${Math.ceil(entry.size / 1000)} Ko), ajouté le ${formatDate(entry.addedAt)}`;
  const conversion = $('edit-conversion');
  conversion.hidden = !entry.conversionNotes?.length;
  conversion.replaceChildren(await conversionBlock(entry));
  editDialog.returnValue = '';
  editDialog.showModal();
}

/** Étiquettes tapées séparées par des virgules, sans doublon ni vide. */
const parseTags = (text: string) => [...new Set(text.split(',').map((tag) => tag.trim()).filter(Boolean))];
const optional = (id: string) => $<HTMLInputElement>(id).value.trim() || undefined;

editDialog.addEventListener('close', async () => {
  if (editDialog.returnValue === 'delete' && editing) {
    confirmDelete(editing);
    return;
  }
  if (editDialog.returnValue !== 'save' || !editing) return;
  const title = $<HTMLInputElement>('edit-title').value.trim() || editing.title;
  const composer = $<HTMLInputElement>('edit-composer').value.trim();
  const chosen = $<HTMLSelectElement>('edit-difficulty').value;
  const tags = parseTags($<HTMLInputElement>('edit-tags').value);
  const review = $<HTMLSelectElement>('edit-review').value;
  const movedTo = $<HTMLSelectElement>('edit-shelf').value as Shelf;
  await updateScore(editing.id, (entry) => {
    entry.shelf = movedTo;
    entry.title = title;
    entry.composer = composer;
    entry.work = optional('edit-work');
    entry.genre = optional('edit-genre');
    entry.arranger = optional('edit-arranger');
    entry.tags = tags.length ? tags : undefined;
    entry.review = (review || undefined) as ScoreEntry['review'];
    entry.difficulty = chosen ? (Number(chosen) as Difficulty) : undefined;
  });
  // Partition saisie : titre et compositeur sont réécrits dans son fichier.
  if (editing.model) await saveScoreModel(editing.id);
  showMessage(
    movedTo === shelfOf(editing)
      ? `« ${title} » modifiée.`
      : `« ${title} » modifiée et rangée dans les ${SHELF_LABELS[movedTo].toLowerCase()}.`,
  );
  await refresh();
});

// Modification de tout un groupe : chaque champ rempli remplace celui de toutes ses partitions, un champ vide n'y
// touche pas ; l'étiquette s'ajoute à celles déjà là.
const groupDialog = $<HTMLDialogElement>('group-edit');
let groupMembers: ScoreEntry[] = [];

function editGroup(label: string, members: ScoreEntry[]): void {
  groupMembers = members;
  $('group-heading').textContent = `Modifier le groupe « ${label} »`;
  $('group-text').textContent =
    `${plural(members.length, 'partition')}. Chaque champ rempli remplace celui de toutes ces partitions ; un champ vide n'y touche pas.`;
  for (const id of ['group-work', 'group-genre', 'group-composer', 'group-arranger', 'group-tag']) $<HTMLInputElement>(id).value = '';
  $<HTMLSelectElement>('group-difficulty').value = '';
  $<HTMLSelectElement>('group-review').value = '';
  $<HTMLSelectElement>('group-shelf').value = '';
  groupDialog.returnValue = '';
  groupDialog.showModal();
}

groupDialog.addEventListener('close', async () => {
  if (groupDialog.returnValue !== 'save' || !groupMembers.length) return;
  const work = optional('group-work');
  const genre = optional('group-genre');
  const composer = optional('group-composer');
  const arranger = optional('group-arranger');
  const tag = optional('group-tag');
  const chosen = $<HTMLSelectElement>('group-difficulty').value;
  const review = $<HTMLSelectElement>('group-review').value;
  const movedTo = $<HTMLSelectElement>('group-shelf').value as Shelf | '';
  if (!work && !genre && !composer && !arranger && !tag && !chosen && !review && !movedTo) return;
  const count = await updateScores(
    groupMembers.map((entry) => entry.id),
    (entry) => {
      if (work) entry.work = work;
      if (genre) entry.genre = genre;
      if (composer) entry.composer = composer;
      if (arranger) entry.arranger = arranger;
      if (tag) entry.tags = parseTags([...(entry.tags ?? []), tag].join(','));
      if (chosen) entry.difficulty = Number(chosen) as Difficulty;
      if (review) entry.review = review === 'auto' ? undefined : (review as ScoreEntry['review']);
      if (movedTo) entry.shelf = movedTo;
    },
  );
  // Partitions saisies : le compositeur est réécrit dans leur fichier.
  if (composer) for (const entry of groupMembers) if (entry.model) await saveScoreModel(entry.id);
  const where = movedTo ? ` et rangée${count > 1 ? 's' : ''} dans les ${SHELF_LABELS[movedTo].toLowerCase()}` : '';
  showMessage(`${plural(count, 'partition')} ${count > 1 ? 'modifiées' : 'modifiée'}${where}.`);
  await refresh();
});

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

// Suppression, après confirmation.
const confirmDialog = $<HTMLDialogElement>('confirm');
let deleting: ScoreEntry | undefined;

function confirmDelete(entry: ScoreEntry): void {
  deleting = entry;
  const results = entry.results.length ? `, ses réglages et ses ${plural(entry.results.length, 'score')}` : ' et ses réglages';
  $('confirm-text').textContent = `« ${entry.title} »${results} seront effacés de la tablette${listPupils().length > 1 ? ', pour tous les élèves' : ''}.`;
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
async function importFiles(files: File[], ignored = 0): Promise<void> {
  if (files.length === 0) {
    if (ignored) showMessage(`Aucune partition dans ce dossier (${plural(ignored, 'fichier')} d'un autre format).`, true);
    return;
  }
  const added: string[] = [];
  const converted: ScoreEntry[] = [];
  const duplicates: string[] = [];
  const errors: string[] = [];
  const outOfRange: string[] = [];
  for (const [index, file] of files.entries()) {
    showMessage(`Import ${index + 1} / ${files.length} : ${file.name}…`);
    const result = await importScore(file, undefined, shelf);
    if (result.status === 'added') {
      added.push(result.entry.title);
      if (result.entry.source === 'midi') converted.push(result.entry);
      if (result.outOfRange) outOfRange.push(`« ${result.entry.title} » : ${outOfRangeText(result.outOfRange)}`);
    }
    else if (result.status === 'duplicate') duplicates.push(`${file.name} (déjà là : « ${result.entry.title} »)`);
    else errors.push(`${file.name} : ${result.message}`);
  }
  const parts = [];
  if (added.length) parts.push(`${plural(added.length, 'partition')} ${added.length > 1 ? 'ajoutées' : 'ajoutée'} : ${added.map((title) => `« ${title} »`).join(', ')}`);
  if (duplicates.length) parts.push(`déjà dans la bibliothèque : ${duplicates.join(', ')}`);
  if (outOfRange.length) parts.push(`à vérifier : ${outOfRange.join(' ; ')}`);
  if (errors.length) parts.push(`illisible${errors.length > 1 ? 's' : ''} : ${errors.join(' ; ')}`);
  if (ignored) parts.push(`${plural(ignored, 'fichier')} d'un autre format ignoré${ignored > 1 ? 's' : ''}`);
  showMessage(`${parts.join(' · ')}.`, errors.length > 0 || outOfRange.length > 0);
  if (added.length) void protectStorage().then(refresh);
  await refresh();
  if (converted.length) await showMidiReport(converted);
}

$<HTMLInputElement>('import').addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  void importFiles([...(input.files ?? [])]);
  input.value = ''; // pour pouvoir réimporter le même fichier
});

// Dossier entier (sous-dossiers compris) : seules les partitions sont importées, les autres fichiers ignorés.
$<HTMLInputElement>('import-folder').addEventListener('change', (event) => {
  const input = event.currentTarget as HTMLInputElement;
  const all = [...(input.files ?? [])];
  const scores = all
    .filter((file) => isScoreFile(file.name))
    .sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath, 'fr'));
  input.value = '';
  void importFiles(scores, all.length - scores.length);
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
    showMessage(`Restauration impossible : ${errorText(error)}`, true);
  }
  await refresh();
});

// Dossier de l'appareil : état, choix, reprise de l'accès, rechargement.
const folderDialog = $<HTMLDialogElement>('folder');
const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'pas encore';

function describeFolder(state: FolderStatus): string {
  switch (state.status) {
    case 'unsupported':
      return 'Ce navigateur ne sait pas écrire dans un dossier de l’appareil : utiliser « Exporter » pour sauvegarder.';
    case 'none':
      return 'Aucun dossier relié : la bibliothèque n’est que dans le navigateur.';
    case 'needs-permission':
      return `Dossier « ${state.name} » relié, mais Chrome redemande l’autorisation d’y écrire depuis son redémarrage.`;
    case 'ready':
      return `Dossier « ${state.name} » relié · dernière copie : ${when(state.lastSync)}.`;
  }
}

async function showFolderState(): Promise<FolderStatus> {
  const state = await folderStatus();
  const visible: Record<string, boolean> = {
    'folder-choose': state.status !== 'unsupported',
    'folder-reconnect': state.status === 'needs-permission',
    'folder-sync': state.status === 'ready',
    'folder-load': state.status === 'ready',
    'folder-forget': state.status === 'ready' || state.status === 'needs-permission',
  };
  for (const [id, shown] of Object.entries(visible)) $(id).hidden = !shown;
  $('folder-choose').textContent = state.status === 'none' ? 'Choisir un dossier…' : 'Changer de dossier…';
  $('folder-state').textContent = describeFolder(state);
  // Ligne du bas : état court, et bouton de reprise quand Chrome redemande l'accès.
  const line = $('folder-line');
  line.replaceChildren();
  if (state.status === 'ready') line.textContent = `· copie dans le dossier « ${state.name} » (${when(state.lastSync)})`;
  if (state.status === 'needs-permission') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link-button';
    button.textContent = `Reprendre l’accès au dossier « ${state.name} »`;
    button.addEventListener('click', () => void reconnect());
    line.append('· ', button);
  }
  return state;
}

const folderError = (error: unknown) => showMessage(`Dossier : ${errorText(error)}`, true);

/** Partitions ajoutées par l'utilisateur (hors exemples). */
const userEntries = () => entries.filter((entry) => !SAMPLES.some((sample) => sample.file === entry.fileName));

/** Recharge le dossier dans la bibliothèque, puis y recopie la bibliothèque (ce qui n'était que dans le navigateur). */
async function loadAndSync(): Promise<void> {
  const { added, skipped, errors } = await loadFromFolder();
  await syncNow();
  await refresh();
  const parts = [`${plural(added, 'partition')} ${added > 1 ? 'rechargées' : 'rechargée'} depuis le dossier`];
  if (skipped) parts.push(`${skipped} déjà là`);
  if (errors) parts.push(`${errors} illisible${errors > 1 ? 's' : ''} (fichier absent du dossier ?)`);
  showMessage(`${parts.join(', ')}.`, errors > 0);
}

async function reconnect(): Promise<void> {
  try {
    if (!(await reconnectFolder())) return void showMessage('Accès au dossier refusé.', true);
    await loadAndSync();
  } catch (error) {
    folderError(error);
  }
  await showFolderState();
}

$('storage-open').addEventListener('click', async () => {
  await showFolderState();
  folderDialog.showModal();
});
$('folder-choose').addEventListener('click', async () => {
  try {
    const name = await chooseFolder();
    if (!name) return;
    // Dossier déjà rempli (autre appareil, données du navigateur effacées) : ses partitions sont ajoutées d'abord.
    await loadAndSync();
    showMessage(`Bibliothèque gardée dans le dossier « ${name} » (${plural(entries.length, 'partition')}).`);
  } catch (error) {
    folderError(error);
  }
  await showFolderState();
});
$('folder-reconnect').addEventListener('click', () => void reconnect());
$('folder-sync').addEventListener('click', async () => {
  try {
    await syncNow();
    showMessage('Bibliothèque recopiée dans le dossier.');
  } catch (error) {
    folderError(error);
  }
  await showFolderState();
});
$('folder-load').addEventListener('click', async () => {
  try {
    await loadAndSync();
  } catch (error) {
    folderError(error);
  }
  await showFolderState();
});
$('folder-forget').addEventListener('click', async () => {
  await forgetFolder();
  showMessage('Le dossier n’est plus utilisé ; ses fichiers restent sur l’appareil.');
  await showFolderState();
});

/**
 * Au démarrage, dossier accessible : bibliothèque du navigateur vide (données effacées, autre appareil) → rechargée
 * depuis le dossier ; sinon le dossier est mis à jour (modifications faites quand il n'était pas accessible).
 */
async function startFolder(): Promise<void> {
  const state = await showFolderState();
  if (state.status !== 'ready') return;
  try {
    if (!userEntries().length && (await folderScoreCount())) await loadAndSync();
    else await syncNow();
  } catch (error) {
    folderError(error);
  }
  await showFolderState();
}

// Aide : touche ? ou F1, hors des champs de saisie.
document.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  if (document.querySelector('dialog[open]')) return;
  if (event.key === '?' || event.key === 'F1') {
    event.preventDefault();
    location.assign(urlOf('aide'));
  }
});

// Recherche, tri (gardé d'une visite à l'autre) et filtre par difficulté.
const showResults = () => {
  closedInSearch.clear();
  render();
};
search.addEventListener('input', showResults);
level.addEventListener('change', showResults);
genreFilter.addEventListener('change', showResults);
conformityFilter.addEventListener('change', showResults);
likedFilter.addEventListener('change', showResults);
grouping.value = localStorage.getItem(GROUP_KEY) ?? '';
if (!grouping.value) grouping.value = '';
grouping.addEventListener('change', () => {
  localStorage.setItem(GROUP_KEY, grouping.value);
  render();
});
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
    await startFolder();
  } catch (error) {
    showMessage(`Bibliothèque inaccessible : ${errorText(error)}`, true);
  }
}
void start();
