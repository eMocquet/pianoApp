/**
 * Préparation d'une séance, question par question : but, passage, main, tempo. Seules les questions utiles au but sont
 * posées ; les réponses données restent, d'un but à l'autre et d'une visite à l'autre. Sans affichage.
 */
import type { MyHands } from '../score/player';

/** Découvrir (mode attente), apprendre un passage (parcours d'étude), jouer en mesure, écouter (lecture). */
export type SessionGoal = 'decouvrir' | 'apprendre' | 'mesure' | 'ecouter';

/** Tout le morceau, depuis la mesure du curseur, un passage choisi, ou les mesures les plus ratées. */
export type SessionPassage = { kind: 'tout' } | { kind: 'ici' } | { kind: 'passage'; from: number; to: number } | { kind: 'faibles' };

export interface SessionPlan {
  goal?: SessionGoal;
  passage?: SessionPassage;
  hands?: MyHands;
  /** En % du tempo de la partition. */
  tempo?: number;
}

export type SessionQuestion = 'goal' | 'passage' | 'hands' | 'tempo';

/** Questions posées pour chaque but : le parcours d'étude règle lui-même mains et tempo, l'écoute fait tout sonner. */
const QUESTIONS: Record<SessionGoal, SessionQuestion[]> = {
  decouvrir: ['goal', 'passage', 'hands'],
  apprendre: ['goal', 'passage'],
  mesure: ['goal', 'passage', 'hands', 'tempo'],
  ecouter: ['goal', 'passage', 'tempo'],
};

export const questionsOf = (plan: SessionPlan): SessionQuestion[] => (plan.goal ? QUESTIONS[plan.goal] : ['goal']);

/** Passages proposés pour un but ; les points faibles seulement s'il y en a (`weak`). */
export function passagesOf(goal: SessionGoal, weak: boolean): SessionPassage['kind'][] {
  if (goal === 'apprendre') return weak ? ['passage', 'faibles'] : ['passage'];
  if (goal === 'ecouter' || !weak) return ['tout', 'ici', 'passage'];
  return ['tout', 'ici', 'passage', 'faibles'];
}

/** Première question sans réponse valable pour ce but ; aucune : la séance est prête. */
export function nextQuestion(plan: SessionPlan, weak: boolean): SessionQuestion | undefined {
  return questionsOf(plan).find((question) => {
    if (question !== 'passage') return plan[question] === undefined;
    return !plan.passage || !passagesOf(plan.goal!, weak).includes(plan.passage.kind);
  });
}
