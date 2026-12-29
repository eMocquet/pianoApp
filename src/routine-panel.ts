import type { ScoreEntry } from './library';
import { ROUTINE_MINUTES, routinePieces, type Routine, type RoutineMinutes, type RoutineStep } from './routine';
import { loadRoutineSettings, openStep, saveRoutineSettings, stepTime, todayRoutine, toggleSkipped } from './routine-session';
import { pupilStorage } from './pupils';

/** Routine du jour, en haut de la Bibliothèque : une ligne repliée (avancement et bouton), dépliée avec ses étapes. */

const OPEN_KEY = 'pianoApp.routineOpen';
const STATE_MARK: Record<RoutineStep['state'], [mark: string, label: string]> = {
  'a-faire': ['○', 'à faire'],
  faite: ['✓', 'faite'],
  passee: ['–', 'passée aujourd’hui'],
};

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export class RoutinePanel {
  private entries: ScoreEntry[] = [];

  constructor(
    private readonly container: HTMLElement,
    private readonly onError: (message: string) => void,
  ) {}

  render(entries = this.entries): void {
    this.entries = entries;
    const routine = todayRoutine(entries);
    const open = pupilStorage.getItem(OPEN_KEY) === 'on';
    const done = routine.steps.filter(({ state }) => state === 'faite').length;
    const panel = element('div', 'course routine');
    const head = element('div', 'routine-head');
    const toggle = button(
      `${open ? '▾' : '▸'} Routine du jour`,
      () => {
        pupilStorage.setItem(OPEN_KEY, open ? 'off' : 'on');
        this.render();
        this.container.querySelector<HTMLButtonElement>('.routine-toggle')?.focus();
      },
      'routine-toggle',
    );
    toggle.setAttribute('aria-expanded', String(open));
    const count = element('span', 'course-count');
    const bar = element('progress');
    bar.max = routine.steps.length;
    bar.value = done;
    bar.setAttribute('aria-label', 'Étapes faites');
    count.append(bar, `${done} / ${routine.steps.length} étapes`);
    head.append(toggle, count, this.nextAction(routine, done));
    panel.append(head);
    if (open) panel.append(this.options(routine), this.steps(routine));
    this.container.replaceChildren(panel);
  }

  private nextAction(routine: Routine, done: number): HTMLElement {
    const { next } = routine;
    if (!next) return element('strong', 'routine-finished', done === routine.steps.length ? 'Routine terminée, bravo !' : 'Terminée pour aujourd’hui');
    const started = routine.steps.some(({ state, playedMs }) => state !== 'a-faire' || playedMs);
    return button(`${started ? 'Continuer' : 'Commencer'} : ${next.title}`, () => this.open(routine, next), 'primary');
  }

  private options(routine: Routine): HTMLElement {
    const settings = loadRoutineSettings();
    const options = element('div', 'routine-options');
    const minutes = element('select');
    for (const value of ROUTINE_MINUTES) minutes.append(new Option(`${value} min`, String(value), false, value === settings.minutes));
    minutes.addEventListener('change', () => {
      saveRoutineSettings({ ...loadRoutineSettings(), minutes: Number(minutes.value) as RoutineMinutes });
      this.render();
    });
    const minutesLabel = element('label', '', 'Durée : ');
    minutesLabel.append(minutes);
    options.append(minutesLabel);
    const pieces = routinePieces(this.entries);
    if (!pieces.length) {
      options.append(element('span', 'muted', 'Importe un morceau pour ajouter ses points faibles et son passage en entier.'));
      return options;
    }
    const piece = element('select');
    const chosen = pieces.some(({ id }) => id === settings.pieceId);
    piece.append(new Option(`dernier ouvert (${pieces[0].title})`, '', false, !chosen));
    for (const { id, title } of [...pieces].sort((a, b) => a.title.localeCompare(b.title, 'fr'))) {
      piece.append(new Option(title, id, false, chosen && id === routine.piece?.id));
    }
    piece.addEventListener('change', () => {
      saveRoutineSettings({ ...loadRoutineSettings(), pieceId: piece.value || undefined });
      this.render();
    });
    const pieceLabel = element('label', '', 'Morceau : ');
    pieceLabel.append(piece);
    options.append(pieceLabel);
    return options;
  }

  private steps(routine: Routine): HTMLElement {
    const list = element('ol', 'course-steps');
    for (const step of routine.steps) {
      const item = element('li', `course-step routine-step ${step.state === 'faite' ? 'acquis' : step.state}${step === routine.next ? ' advised' : ''}`);
      const [markText, label] = STATE_MARK[step.state];
      const mark = element('span', 'course-mark', markText);
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', label);
      const text = element('span', 'course-text');
      text.append(element('span', 'course-title', step.title), element('span', 'muted', step.detail));
      const actions = element('span', 'routine-actions');
      if (step.state !== 'faite') {
        const skip = button(step.state === 'passee' ? 'Remettre' : 'Passer', () => {
          toggleSkipped(step.kind);
          this.render();
        });
        skip.setAttribute('aria-label', `${skip.textContent} : ${step.title}`);
        actions.append(skip);
      }
      const open = button('Ouvrir', () => this.open(routine, step));
      open.setAttribute('aria-label', `Ouvrir : ${step.title}`);
      actions.append(open);
      item.append(mark, text, element('span', 'course-state', step.state === 'a-faire' ? stepTime(step) : label), actions);
      list.append(item);
    }
    return list;
  }

  private open(routine: Routine, step: RoutineStep): void {
    openStep(routine, step.kind).catch((error) =>
      this.onError(`Étape impossible à ouvrir : ${error instanceof Error ? error.message : String(error)}`),
    );
  }
}
