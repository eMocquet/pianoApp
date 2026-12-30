import { DEFAULT_LADDER } from '../../exercise/tempo-ladder';
import { STUDY_STEPS, REQUIRED_STREAK, skipStep, startStudy, stepTempo, studyPass, type StudyState } from '../../exercise/study-path';
import type { MyHands } from '../../score/player';
import type { ScoreView } from '../../score/score-view';
import { $ } from '../../ui/dom';
import { showToast } from './toast';

interface Range {
  from: number;
  to: number;
}

/** Ce que le parcours demande à l'écran Partition. */
export interface StudyHost {
  view: ScoreView;
  /** Tempo réglé et tempo visé, en % du tempo de la partition. */
  tempo: () => number;
  target: () => number;
  hands: () => MyHands;
  applyMyHands: (hands: MyHands) => void;
  applyTempo: (percent: number) => void;
  changeLoop: (range: Range) => void;
  pianoReady: () => boolean;
  /** Exercice en mesure en cours. */
  measuring: () => boolean;
  start: () => Promise<void>;
  stop: () => void;
  /** Bandeau du parcours redessiné. */
  shown: () => void;
  /** État du parcours changé : à enregistrer. */
  changed: () => void;
}

/** Déroulé d'un parcours d'étude (étapes : src/exercise/study-path.ts) et son bandeau. */
export class StudyFlow {
  private study: StudyState | undefined;
  /** Boucle réglée par le parcours lui-même, pas par l'utilisateur. */
  private settingLoop = false;
  private timer: number | undefined;

  constructor(private readonly page: StudyHost) {
    $('study-resume').addEventListener('click', () => void this.runStep(false));
    $('study-skip').addEventListener('click', () => this.skip());
    $('study-quit').addEventListener('click', () => {
      this.page.stop();
      this.finish();
      showToast('Parcours d’étude quitté');
    });
  }

  get active(): boolean {
    return this.study !== undefined;
  }

  get state(): StudyState | undefined {
    return this.study;
  }

  /** Parcours en cours à la dernière visite : repris en pause, sur son passage. */
  restore(saved: StudyState | undefined): void {
    const { view } = this.page;
    if (saved && saved.to <= view.measureRange.last && STUDY_STEPS[saved.step]) {
      this.study = saved;
      if (!this.loopIsMine(view.loop)) view.setLoop({ from: saved.from, to: saved.to });
    }
    this.show();
  }

  show(): void {
    const { study } = this;
    $('study-bar').hidden = !study;
    this.page.shown();
    if (!study) return;
    const current = study.step;
    $('study-steps').innerHTML = STUDY_STEPS.map(
      (step, index) =>
        `<li class="${index < current ? 'done' : index === current ? 'current' : ''}">${index < current ? '✓' : index + 1} ${step.short}</li>`,
    ).join('');
    const progress =
      STUDY_STEPS[current].tempo === 'climb'
        ? `tempo ${this.page.tempo()} % → ${study.target} %`
        : `réussis ${study.streak}/${REQUIRED_STREAK}`;
    $('study-text').textContent = `${study.from === study.to ? `m. ${study.from}` : `m. ${study.from}–${study.to}`} · ${progress}`;
    $('study-resume').hidden = this.page.measuring();
  }

  /** Commence un parcours (passage choisi, sinon la boucle, sinon 4 mesures), ou reprend celui en cours. */
  async start(chosen?: Range): Promise<void> {
    if (this.study) return this.runStep(false);
    const { view } = this.page;
    const { last } = view.measureRange;
    const range = chosen ?? view.loop ?? { from: view.currentMeasure, to: Math.min(view.currentMeasure + 3, last) };
    this.study = startStudy(range.from, range.to, this.page.target(), this.page.hands());
    showToast(`Parcours d'étude, mesures ${range.from}–${range.to} : étape 1, ${STUDY_STEPS[0].label}`, 3500);
    await this.runStep(true);
  }

  /** Boucle changée à la main pendant un parcours : il ne vaut plus pour ce passage. */
  loopChanged(range: Range | undefined): void {
    if (!this.study || this.settingLoop || this.loopIsMine(range)) return;
    this.finish();
    showToast('Boucle changée : parcours d’étude arrêté', 2500);
  }

  /** Bilan d'un passage de boucle pendant le parcours. */
  loopPass(accuracy: number): void {
    if (!this.study) return;
    const current = this.page.tempo();
    const { state, action } = studyPass(this.study, accuracy, current);
    this.study = state;
    if (action.kind === 'tempo') {
      this.page.applyTempo(action.tempo);
      showToast(`Passage à ${accuracy} % : tempo ${current} → ${action.tempo} %`);
    } else if (action.kind === 'next') {
      this.page.stop();
      showToast(`Étape validée ! Étape ${state.step + 1} : ${STUDY_STEPS[state.step].label}`, 3500);
      this.timer = window.setTimeout(() => void this.runStep(true), 2500);
    } else if (action.kind === 'done') {
      this.page.stop();
      this.finish();
      showToast(`Passage maîtrisé ! Mesures ${state.from}–${state.to} au tempo de ${current} %`, 5000);
    } else {
      showToast(`Passage à ${accuracy} %${accuracy >= DEFAULT_LADDER.success ? ' ✓' : ''}`);
    }
    this.show();
    this.page.changed();
  }

  /** Règle et lance l'étape en cours ; `entering` : début de l'étape (tempo de départ), sinon reprise au tempo atteint. */
  private async runStep(entering: boolean): Promise<void> {
    const { study, page } = this;
    if (!study) return;
    clearTimeout(this.timer);
    const step = STUDY_STEPS[study.step];
    if (!this.loopIsMine(page.view.loop)) {
      this.settingLoop = true;
      page.changeLoop({ from: study.from, to: study.to });
      this.settingLoop = false;
    }
    page.applyMyHands(step.hands);
    if (entering || step.tempo !== 'climb') page.applyTempo(stepTempo(step));
    this.show();
    page.changed();
    if (!page.pianoReady()) {
      showToast('Connecte le piano (menu ☰) puis « Reprendre »', 3000);
      return;
    }
    await page.start();
    this.show();
  }

  private skip(): void {
    if (!this.study) return;
    this.page.stop();
    const next = skipStep(this.study);
    if (!next) {
      this.finish();
      showToast('Parcours d’étude terminé');
      return;
    }
    this.study = next;
    showToast(`Étape ${next.step + 1} : ${STUDY_STEPS[next.step].label}`, 3000);
    void this.runStep(true);
  }

  /** Fin du parcours (réussi ou abandonné) : la main jouée d'avant revient. */
  private finish(): void {
    clearTimeout(this.timer);
    const before = this.study?.handsBefore;
    this.study = undefined;
    if (before) this.page.applyMyHands(before);
    this.show();
    this.page.changed();
  }

  private loopIsMine(loop: Range | undefined): boolean {
    return loop?.from === this.study?.from && loop?.to === this.study?.to;
  }
}
