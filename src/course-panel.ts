import { COURSE_SUCCESS, courseProgress, openingTempo, type LevelProgress, type StepProgress } from './course';
import { DIFFICULTY_LABELS, importScore, saveExerciseScore, updateScore, type ScoreEntry } from './library';

/** Parcours par niveaux, au-dessus de la liste de l'onglet Exercices : progression, prochain exercice, niveaux dépliables. */

const base = import.meta.env.BASE_URL;
const OPEN_KEY = 'pianoApp.courseOpen';

const STATE_TEXT: Record<StepProgress['state'], string> = { nouveau: 'à découvrir', 'en-cours': 'en cours', acquis: 'acquis' };
const STATE_MARK: Record<StepProgress['state'], string> = { nouveau: '○', 'en-cours': '◐', acquis: '✓' };

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Fiche de l'exercice : celle de la bibliothèque, réécrite au tempo visé pour un exercice généré, ou créée. */
async function entryOf({ step, entry }: StepProgress, difficulty: LevelProgress['level']['difficulty']): Promise<ScoreEntry> {
  if (step.source.kind === 'generated') {
    const { key, build, work, composer } = step.source;
    const { xml, title, measures } = build();
    return saveExerciseScore(key, title, xml, measures, { difficulty, work, composer });
  }
  if (entry) return entry;
  // Pas (ou plus) dans la bibliothèque : prise parmi les fichiers fournis avec l'app.
  const response = await fetch(`${base}samples/${step.source.file}`);
  if (!response.ok) throw new Error(`fichier ${step.source.file} introuvable`);
  const result = await importScore(new File([await response.blob()], step.source.file), difficulty, 'exercices');
  if (result.status === 'error') throw new Error(result.message);
  // Fiche déjà là sous un autre nom de fichier : ses réglages sont ceux de l'utilisateur.
  if (result.status === 'duplicate') return result.entry;
  const { work, writtenBpm } = step.source;
  const saved = await updateScore(result.entry.id, (added) => {
    added.work = work;
    if (writtenBpm) added.settings.tempo = openingTempo(step.bpm, writtenBpm);
  });
  return saved ?? result.entry;
}

function progressText({ step, state, acquiredAt, last }: StepProgress): string {
  if (acquiredAt) return `acquis le ${new Date(acquiredAt).toLocaleDateString('fr-FR')}`;
  if (!last) return STATE_TEXT[state];
  const played = last.bpm === undefined ? '' : ` à ♩ = ${last.bpm}`;
  const hands = step.hands === 'both' && last.hands && last.hands !== 'both' ? ', une seule main' : '';
  return `dernier passage : ${last.accuracy} %${played}${hands}`;
}

export class CoursePanel {
  /** Niveaux dépliés ou repliés à la main ; les autres suivent le prochain exercice conseillé. */
  private readonly toggled = new Map<number, boolean>();

  constructor(
    private readonly container: HTMLElement,
    private readonly onError: (message: string) => void,
  ) {}

  render(entries: ScoreEntry[]): void {
    const { levels, acquired, total, next } = courseProgress(entries);
    const panel = element('details', 'course');
    panel.open = localStorage.getItem(OPEN_KEY) !== 'off';
    panel.addEventListener('toggle', () => localStorage.setItem(OPEN_KEY, panel.open ? 'on' : 'off'));
    const summary = element('summary', 'course-summary');
    summary.append(element('strong', '', 'Parcours par niveaux'), this.bar(acquired, total));
    panel.append(summary);

    const nextLevel = next && levels.find(({ steps }) => steps.includes(next));
    const advice = element('p', 'course-next');
    if (next && nextLevel) {
      advice.append(`Prochain exercice conseillé : ${next.step.title}, ${next.step.detail} `);
      advice.append(this.openButton(next, nextLevel, 'Travailler', 'primary'));
    } else {
      advice.append('Tous les exercices du parcours sont acquis, bravo !');
    }
    panel.append(advice);
    panel.append(
      element(
        'p',
        'muted course-rule',
        `Acquis : ${COURSE_SUCCESS} % de notes justes, en mesure, du début à la fin, au tempo indiqué. L'ordre est un conseil : tout est ouvert.`,
      ),
    );
    for (const level of levels) panel.append(this.level(level, level === nextLevel, next));
    this.container.replaceChildren(panel);
  }

  private bar(value: number, max: number): HTMLElement {
    const group = element('span', 'course-count');
    const bar = element('progress');
    bar.max = max;
    bar.value = value;
    bar.setAttribute('aria-label', 'Exercices acquis');
    group.append(bar, `${value} / ${max} acquis`);
    return group;
  }

  private level(progress: LevelProgress, current: boolean, next?: StepProgress): HTMLElement {
    const { difficulty, goal } = progress.level;
    const details = element('details', 'course-level');
    details.open = this.toggled.get(difficulty) ?? current;
    const summary = element('summary');
    // Clic et non `toggle` : ce dernier se déclenche aussi quand le panneau est construit déplié.
    summary.addEventListener('click', () => this.toggled.set(difficulty, !details.open));
    const name = element('span', 'course-level-name');
    name.append(element('strong', '', `Niveau ${difficulty}, ${DIFFICULTY_LABELS[difficulty]}`), element('span', 'muted', ` ${goal}`));
    summary.append(name, this.bar(progress.acquired, progress.steps.length));
    const list = element('ol', 'course-steps');
    for (const step of progress.steps) list.append(this.step(step, progress, step === next));
    details.append(summary, list);
    return details;
  }

  private step(progress: StepProgress, level: LevelProgress, advised: boolean): HTMLElement {
    const { step, state } = progress;
    const item = element('li', `course-step ${state}${advised ? ' advised' : ''}`);
    const mark = element('span', 'course-mark', STATE_MARK[state]);
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', STATE_TEXT[state]);
    const text = element('span', 'course-text');
    text.append(element('span', 'course-title', step.title), element('span', 'muted', `${step.detail} · ♩ = ${step.bpm}`));
    item.append(mark, text, element('span', 'course-state', progressText(progress)), this.openButton(progress, level, 'Ouvrir'));
    return item;
  }

  private openButton(progress: StepProgress, level: LevelProgress, label: string, className = ''): HTMLButtonElement {
    const button = element('button', className, label);
    button.type = 'button';
    button.setAttribute('aria-label', `${label} : ${progress.step.title}, ${progress.step.detail}`);
    button.addEventListener('click', () => void this.open(progress, level, button));
    return button;
  }

  private async open(progress: StepProgress, level: LevelProgress, button: HTMLButtonElement): Promise<void> {
    button.disabled = true;
    try {
      const entry = await entryOf(progress, level.level.difficulty);
      localStorage.setItem('pianoApp.exercise', 'mesure'); // le mode qui compte pour le parcours
      location.assign(`${base}partition.html?id=${encodeURIComponent(entry.id)}`);
    } catch (error) {
      button.disabled = false;
      this.onError(`Exercice impossible à ouvrir : ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
