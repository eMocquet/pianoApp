import { DEFAULT_LADDER, nextTempo } from './tempo-ladder';

/**
 * Parcours d'étude d'un passage : la méthode classique pour apprendre un passage difficile, mains séparées puis
 * ensemble, lentement puis au tempo. Toutes les étapes se jouent en mesure, le passage en boucle ; une étape est
 * validée par des passages réussis d'affilée, et la dernière monte le tempo jusqu'au tempo visé.
 */

export type StudyHands = 'right' | 'left' | 'both';

export interface StudyStep {
  hands: StudyHands;
  /** Tempo fixe en %, ou montée de tempo (`climb`) depuis le tempo lent jusqu'au tempo visé. */
  tempo: number | 'climb';
  /** Nom court (bandeau). */
  short: string;
  /** Consigne (message au début de l'étape). */
  label: string;
}

/** Tempo des étapes lentes, en % du tempo de la partition. */
export const SLOW_TEMPO = 60;

export const STUDY_STEPS: StudyStep[] = [
  { hands: 'right', tempo: SLOW_TEMPO, short: 'main droite lente', label: 'main droite seule, lentement' },
  { hands: 'left', tempo: SLOW_TEMPO, short: 'main gauche lente', label: 'main gauche seule, lentement' },
  { hands: 'both', tempo: SLOW_TEMPO, short: 'deux mains lentes', label: 'les deux mains, lentement' },
  { hands: 'both', tempo: 'climb', short: 'jusqu’au tempo', label: 'les deux mains, en accélérant jusqu’au tempo visé' },
];

/** Passages réussis d'affilée pour valider une étape lente. */
export const REQUIRED_STREAK = 2;
/** Justesse d'un passage réussi, en %. */
export const SUCCESS = DEFAULT_LADDER.success;

/** Où en est le parcours d'une partition (gardé dans ses réglages). */
export interface StudyState {
  from: number;
  to: number;
  /** Étape en cours (indice dans STUDY_STEPS). */
  step: number;
  /** Passages réussis d'affilée dans l'étape. */
  streak: number;
  /** Tempo visé à la dernière étape, en %. */
  target: number;
  /** Main jouée avant le parcours, rendue à la fin. */
  handsBefore?: StudyHands;
}

export function startStudy(from: number, to: number, target: number, handsBefore?: StudyHands): StudyState {
  return { from, to, step: 0, streak: 0, target, handsBefore };
}

/** Tempo auquel une étape démarre. */
export function stepTempo(step: StudyStep): number {
  return step.tempo === 'climb' ? SLOW_TEMPO : step.tempo;
}

export type StudyAction =
  /** Rien ne change d'étape (le compte des passages réussis peut avoir bougé). */
  | { kind: 'stay' }
  /** Dernière étape : le tempo change (monte ou redescend). */
  | { kind: 'tempo'; tempo: number }
  /** Étape validée : la suivante commence. */
  | { kind: 'next' }
  /** Parcours terminé : passage réussi au tempo visé. */
  | { kind: 'done' };

/** Bilan d'un passage de boucle : nouvel état du parcours et ce qu'il faut faire. */
export function studyPass(state: StudyState, accuracy: number, currentTempo: number): { state: StudyState; action: StudyAction } {
  const step = STUDY_STEPS[state.step];
  if (step.tempo === 'climb') {
    const { tempo, change } = nextTempo(currentTempo, accuracy, { ...DEFAULT_LADDER, target: state.target });
    if (change === 'goal') return { state, action: { kind: 'done' } };
    return { state, action: tempo === currentTempo ? { kind: 'stay' } : { kind: 'tempo', tempo } };
  }
  const streak = accuracy >= SUCCESS ? state.streak + 1 : 0;
  if (streak >= REQUIRED_STREAK) return { state: { ...state, step: state.step + 1, streak: 0 }, action: { kind: 'next' } };
  return { state: { ...state, streak }, action: { kind: 'stay' } };
}

/** Passe à l'étape suivante sans l'avoir validée (bouton « Étape suivante »), ou undefined après la dernière. */
export function skipStep(state: StudyState): StudyState | undefined {
  return state.step + 1 < STUDY_STEPS.length ? { ...state, step: state.step + 1, streak: 0 } : undefined;
}
