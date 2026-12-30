import type { MyHands } from '../../score/player';
import {
  nextQuestion,
  passagesOf,
  questionsOf,
  type SessionGoal,
  type SessionPassage,
  type SessionPlan,
  type SessionQuestion,
} from '../../exercise/session-plan';
import { icon } from '../../ui/icons';

interface Measures {
  from: number;
  to: number;
}

/** Ce que le panneau demande à l'écran Partition. */
export interface SessionHost {
  /** Mesure du curseur. */
  measure(): number;
  /** Tempo de la partition au curseur, en noires par minute. */
  bpm(): number;
  /** Mesures les plus ratées, s'il y en a. */
  weakSpot(): Promise<Measures | undefined>;
  pianoReady(): boolean;
  connectPiano(): Promise<void>;
  /** Montre un passage sur la partition, avant de le choisir pour de bon. */
  preview(range: Measures | undefined): void;
  /** Le panneau s'ouvre ou se ferme. */
  toggled(): void;
  /** Lance la séance ; `range` : les mesures à mettre en boucle. */
  launch(plan: SessionPlan, range: Measures | undefined): void;
}

const GOALS: Record<SessionGoal, { icon: Parameters<typeof icon>[0]; label: string; hint: string; summary: string }> = {
  decouvrir: { icon: 'target', label: 'Découvrir', hint: 'la partition attend tes notes', summary: 'Découvrir' },
  apprendre: { icon: 'study', label: 'Apprendre un passage', hint: 'une main, puis l’autre, puis les deux, de plus en plus vite', summary: 'Apprendre' },
  mesure: { icon: 'metronome', label: 'Jouer en mesure', hint: 'avec le métronome, ton rythme est jugé', summary: 'En mesure' },
  ecouter: { icon: 'play', label: 'Écouter', hint: 'l’app joue', summary: 'Écouter' },
};
const HANDS: Record<MyHands, { label: string; hint: string }> = {
  both: { label: 'Les deux mains', hint: '' },
  right: { label: 'Main droite', hint: 'l’app joue la gauche' },
  left: { label: 'Main gauche', hint: 'l’app joue la droite' },
};
const TEMPOS: [number, string][] = [[60, 'Lent'], [80, 'Moyen'], [100, 'Normal']];
const TITLES: Record<SessionQuestion, string> = {
  goal: 'Que veux-tu faire ?',
  passage: 'Quel passage ?',
  hands: 'Quelle main joues-tu ?',
  tempo: 'À quel tempo ?',
};

const measuresText = ({ from, to }: Measures) => (from === to ? `mesure ${from}` : `mesures ${from} à ${to}`);
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

type Step = SessionQuestion | 'first' | 'last' | 'summary';

/**
 * Panneau « Préparer » : une question à la fois, puis un résumé dont chaque élément se rouvre. Rien ne change dans la
 * partition ni dans les réglages avant « C'est parti ».
 */
export class SessionPanel {
  private plan: SessionPlan = {};
  private step: Step = 'goal';
  /** Étapes d'avant, pour « Retour ». */
  private trail: { step: Step; plan: SessionPlan }[] = [];
  private weak?: Measures;
  private first?: number;

  constructor(
    private readonly element: HTMLElement,
    private readonly host: SessionHost,
  ) {
    element.addEventListener('click', (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>('button[data-action]');
      if (button) this.act(button.dataset.action!, button.dataset.value ?? '');
    });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  /** Ouvre sur le résumé de la dernière séance (`plan`), ou sur la première question sans réponse. */
  async open(plan: SessionPlan | undefined): Promise<void> {
    this.weak = await this.host.weakSpot();
    this.plan = { ...plan };
    this.trail = [];
    this.first = undefined;
    this.step = nextQuestion(this.plan, !!this.weak) ?? 'summary';
    this.element.hidden = false;
    this.host.toggled();
    this.render(true);
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.hidden = true;
    this.host.preview(undefined);
    this.host.toggled();
  }

  /** Mesure touchée sur la partition : prise pour borne du passage si le panneau en attend une (sinon : faux). */
  pick(measure: number): boolean {
    if (!this.isOpen || (this.step !== 'first' && this.step !== 'last')) return false;
    if (this.step === 'first') {
      this.go('last');
      this.first = measure;
      this.render(true);
    } else {
      const [from, to] = [this.first!, measure].sort((a, b) => a - b);
      this.answer({ passage: { kind: 'passage', from, to } });
    }
    return true;
  }

  /** Le curseur ou le piano ont changé : textes à jour. */
  refresh(): void {
    if (this.isOpen) this.render(false);
  }

  private go(step: Step): void {
    this.trail.push({ step: this.step, plan: this.plan });
    this.step = step;
  }

  private answer(change: SessionPlan): void {
    const plan = { ...this.plan, ...change };
    this.go(nextQuestion(plan, !!this.weak) ?? 'summary');
    this.plan = plan;
    this.render(true);
  }

  private act(action: string, value: string): void {
    switch (action) {
      case 'goal':
        return this.answer({ goal: value as SessionGoal });
      case 'passage':
        return this.answer({ passage: { kind: value } as SessionPassage });
      case 'same-passage':
        return this.answer({});
      case 'pick':
        this.go('first');
        return this.render(true);
      case 'hands':
        return this.answer({ hands: value as MyHands });
      case 'tempo':
        return this.answer({ tempo: Number(value) });
      case 'edit':
        this.go(value as SessionQuestion);
        return this.render(true);
      case 'back': {
        const before = this.trail.pop();
        if (before) ({ step: this.step, plan: this.plan } = before);
        return this.render(true);
      }
      case 'close':
        return this.close();
      case 'connect':
        void this.host.connectPiano().then(() => this.refresh());
        return;
      case 'launch': {
        const { plan } = this;
        const range = this.range;
        this.close();
        return this.host.launch(plan, range);
      }
    }
  }

  /** Mesures du passage choisi ; rien pour tout le morceau ou depuis le curseur. */
  private get range(): Measures | undefined {
    const { passage } = this.plan;
    if (passage?.kind === 'faibles') return this.weak;
    return passage?.kind === 'passage' ? { from: passage.from, to: passage.to } : undefined;
  }

  private passageText(kind: SessionPassage['kind']): string {
    if (kind === 'tout') return 'tout le morceau';
    if (kind === 'ici') return `à partir de la mesure ${this.host.measure()}`;
    if (kind === 'faibles') return `points faibles (${this.weak ? measuresText(this.weak) : ''})`;
    return this.range ? measuresText(this.range) : '';
  }

  private tempoText(percent: number): string {
    return `♩ = ${Math.round((this.host.bpm() * percent) / 100)}`;
  }

  private choices(question: SessionQuestion): string {
    const choice = (action: string, value: string | number, label: string, hint: string, chosen: boolean, picture = '') =>
      `<button type="button" class="session-choice" data-action="${action}" data-value="${value}" aria-pressed="${chosen}">` +
      `${picture}<span><strong>${label}</strong>${hint ? `<small>${hint}</small>` : ''}</span></button>`;
    const { plan } = this;
    if (question === 'goal') {
      return (Object.keys(GOALS) as SessionGoal[])
        .map((goal) => choice('goal', goal, GOALS[goal].label, GOALS[goal].hint, plan.goal === goal, icon(GOALS[goal].icon)))
        .join('');
    }
    if (question === 'hands') {
      return (Object.keys(HANDS) as MyHands[])
        .map((hands) => choice('hands', hands, HANDS[hands].label, HANDS[hands].hint, plan.hands === hands))
        .join('');
    }
    if (question === 'tempo') {
      return TEMPOS.map(([percent, label]) =>
        choice('tempo', percent, label, `${percent} % · ${this.tempoText(percent)}`, plan.tempo === percent),
      ).join('');
    }
    return passagesOf(plan.goal!, !!this.weak)
      .map((kind) => {
        const chosen = plan.passage?.kind === kind;
        if (kind === 'faibles') return choice('passage', kind, 'Mes points faibles', this.weak ? measuresText(this.weak) : '', chosen);
        if (kind !== 'passage') return choice('passage', kind, capital(this.passageText(kind)), kind === 'ici' ? 'touche la partition pour en changer' : '', chosen);
        const known = chosen ? choice('same-passage', '', capital(this.passageText(kind)), 'comme la dernière fois', true) : '';
        return known + choice('pick', '', chosen ? 'Un autre passage' : 'Un passage', 'à choisir sur la partition', false);
      })
      .join('');
  }

  private summary(): string {
    const { plan } = this;
    const texts: Record<SessionQuestion, () => string> = {
      goal: () => GOALS[plan.goal!].summary,
      passage: () => this.passageText(plan.passage!.kind),
      hands: () => HANDS[plan.hands!].label.toLowerCase(),
      tempo: () => `${TEMPOS.find(([percent]) => percent === plan.tempo)?.[1].toLowerCase() ?? `${plan.tempo} %`} (${this.tempoText(plan.tempo!)})`,
    };
    const parts = questionsOf(plan)
      .map((question) => `<button type="button" class="session-part" data-action="edit" data-value="${question}" title="Changer">${texts[question]()}</button>`)
      .join('');
    const ready = plan.goal === 'ecouter' || this.host.pianoReady();
    const main = ready
      ? `<button type="button" class="session-main" data-action="launch">${icon('play')}C’est parti</button>`
      : `<button type="button" class="session-main" data-action="connect">${icon('plug')}Connecter le piano</button>`;
    return `<div class="session-choices">${parts}${main}</div>`;
  }

  private render(moveFocus: boolean): void {
    const { step } = this;
    this.host.preview(step === 'last' ? { from: this.first!, to: this.first! } : step === 'summary' ? this.range : undefined);
    const title =
      step === 'summary'
        ? 'Ta séance'
        : step === 'first'
          ? 'Touche la première mesure du passage'
          : step === 'last'
            ? `De la mesure ${this.first} à… : touche la dernière mesure`
            : TITLES[step];
    const body = step === 'summary' ? this.summary() : step === 'first' || step === 'last' ? '' : `<div class="session-choices">${this.choices(step)}</div>`;
    const focused = (document.activeElement as HTMLElement | null)?.dataset;
    this.element.innerHTML =
      `<div class="session-head">${this.trail.length ? '<button type="button" data-action="back">‹ Retour</button>' : ''}` +
      `<strong id="session-title" role="status">${title}</strong>` +
      `<button type="button" class="session-close" data-action="close">Fermer</button></div>${body}`;
    const find = (selector: string) => this.element.querySelector<HTMLElement>(selector);
    // Le contenu est remplacé : le focus du clavier suit (réponse déjà choisie, sinon première), ou reste où il était.
    const target = moveFocus
      ? (find('.session-main') ?? find('.session-choice[aria-pressed="true"]') ?? find('.session-choice') ?? find('button'))
      : focused?.action && find(`[data-action="${focused.action}"]${focused.value ? `[data-value="${focused.value}"]` : ''}`);
    if (target) target.focus({ preventScroll: true });
  }
}
