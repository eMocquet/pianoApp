/**
 * Montée de tempo : méthode classique pour travailler un passage, joué lentement puis accéléré par paliers. Après
 * chaque passage de boucle en mesure, le tempo monte d'un palier si le passage est réussi, redescend s'il est raté, et
 * reste sinon ; il ne dépasse jamais l'objectif ni le tempo le plus lent du réglage.
 */

export interface LadderOptions {
  /** Tempo visé, en % du tempo de la partition. */
  target: number;
  /** Palier, en points de pourcentage. */
  step: number;
  /** Justesse du passage (en %) à partir de laquelle le tempo monte. */
  success: number;
  /** Justesse sous laquelle le tempo redescend d'un palier. */
  failure: number;
  /** Tempo le plus lent possible (en %). */
  min: number;
}

export const DEFAULT_LADDER: LadderOptions = { target: 100, step: 5, success: 90, failure: 70, min: 50 };

export type LadderChange = 'up' | 'down' | 'same' | 'goal';

/**
 * Tempo du passage suivant d'après la justesse du passage terminé. `goal` : passage réussi à l'objectif (le tempo y
 * reste).
 */
export function nextTempo(current: number, accuracy: number, options: LadderOptions = DEFAULT_LADDER): { tempo: number; change: LadderChange } {
  if (accuracy >= options.success) {
    if (current >= options.target) return { tempo: current, change: 'goal' };
    return { tempo: Math.min(options.target, current + options.step), change: 'up' };
  }
  if (accuracy < options.failure && current > options.min) {
    return { tempo: Math.max(options.min, current - options.step), change: 'down' };
  }
  return { tempo: current, change: 'same' };
}
