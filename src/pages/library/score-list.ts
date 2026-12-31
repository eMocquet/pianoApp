import { CONFORMITY, conformityOf, type ConformityKey } from './conformity';
import { updateScore } from '../../storage/library';
import {
  DIFFICULTY_LABELS,
  GENRES,
  SHELF_LABELS,
  bestAccuracy,
  shelfOf,
  stars,
  type Difficulty,
  type ScoreEntry,
  type Shelf,
} from '../../storage/score-entry';
import { formatDate, plural } from '../../text';
import { $ } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { urlOf } from '../../views';

const SORT_KEY = 'pianoApp.librarySort';
const GROUP_KEY = 'pianoApp.libraryGroup';
/** Groupes ouverts, gardés d'une visite à l'autre (clé « regroupement:nom ») ; les autres sont repliés. */
const OPEN_GROUPS_KEY = 'pianoApp.libraryOpenGroups';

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

function cell(className: string, text: string | undefined, placeholder = ''): HTMLSpanElement {
  const span = document.createElement('span');
  span.className = `score-cell ${className}`;
  span.textContent = text || placeholder;
  if (!text) span.classList.add('muted');
  if (text) span.title = text;
  return span;
}

function showLike(button: HTMLButtonElement, entry: ScoreEntry): void {
  const opinion = opinionOf(entry);
  button.dataset.opinion = opinion;
  button.innerHTML = icon(opinion === 'no' ? 'heartOff' : 'heart');
  button.setAttribute('aria-label', `Avis sur « ${entry.title} » : ${OPINIONS[opinion].label}`);
  button.title = OPINIONS[opinion].title;
}

/** Ce que la liste demande à la page. */
export interface ScoreListHost {
  entries: () => ScoreEntry[];
  shelf: () => Shelf;
  showMessage: (message: string, error?: boolean) => void;
  editEntry: (entry: ScoreEntry) => void;
  editGroup: (label: string, members: ScoreEntry[]) => void;
}

/** Liste des partitions de l'onglet ouvert : recherche, filtres, tri, regroupement et cœurs. */
export function setupScoreList(host: ScoreListHost): { render: () => void; fillSuggestions: () => void } {
  const list = $<HTMLUListElement>('list');
  const empty = $<HTMLElement>('empty');
  const search = $<HTMLInputElement>('search');
  const sort = $<HTMLSelectElement>('sort');
  const level = $<HTMLSelectElement>('level');
  const genreFilter = $<HTMLSelectElement>('genre');
  const grouping = $<HTMLSelectElement>('group');
  const conformityFilter = $<HTMLSelectElement>('conformity');
  const likedFilter = $<HTMLSelectElement>('liked');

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

  function visibleEntries(): ScoreEntry[] {
    const words = fold(search.value).split(/\s+/).filter(Boolean);
    const wanted = level.value;
    const genre = genreFilter.value;
    const shown = host.entries().filter((entry) => {
      if (shelfOf(entry) !== host.shelf()) return false;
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
    const entries = host.entries();
    const shelf = host.shelf();
    list.innerHTML = '';
    const shown = visibleEntries();
    shownGroups = [];
    foldAll.hidden = true;
    empty.hidden = shown.length > 0;
    const onShelf = entries.some((entry) => shelfOf(entry) === shelf);
    $('empty-import').hidden = onShelf;
    $('empty-text').textContent = onShelf
      ? 'Aucune partition ne correspond à la recherche.'
      : entries.length
        ? `Aucune partition dans les ${SHELF_LABELS[shelf].toLowerCase()} : ce qu'on importe dans cet onglet y est rangé, et « Modifier » déplace une partition d'une bibliothèque à l'autre.`
      : 'La bibliothèque est vide. On peut y ajouter des partitions MusicXML (.musicxml, .xml, .mxl) ou MIDI (.mid, converties).';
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
      change.addEventListener('click', () => host.editGroup(groupLabel(key, name), members));
      head.append(toggle, change);
      list.append(head);
      if (!folded) for (const entry of members) list.append(renderEntry(entry));
    }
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
        host.showMessage(`Cœur non enregistré : ${error instanceof Error ? error.message : String(error)}`, true);
        return;
      }
      entry.liked = liked;
      // La même partition peut être affichée dans plusieurs groupes (étiquettes).
      for (const other of list.querySelectorAll<HTMLButtonElement>('.like')) if (other.dataset.like === entry.id) showLike(other, entry);
    });
    return button;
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
    if (entry.corrected) {
      const badge = document.createElement('span');
      badge.className = 'badge corrected';
      badge.textContent = 'Corrigée';
      badge.title = `${plural(entry.corrected.length, 'mesure corrigée', 'mesures corrigées')} dans l’app ; l’original est gardé`;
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
      resume.addEventListener('click', () => location.assign(urlOf('saisie', { id: entry.id })));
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
    edit.addEventListener('click', () => host.editEntry(entry));
    actions.append(pdf, edit);
    item.append(link, difficulty, likeButton(entry), actions);
    return item;
  }

  /** Listes de suggestions des champs (œuvres, genres… déjà utilisés) et choix du filtre par genre. */
  function fillSuggestions(): void {
    const entries = host.entries();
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

  return { render, fillSuggestions };
}
