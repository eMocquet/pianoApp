import { courseProgress, type LevelProgress, type StepProgress } from './course';
import { localDay, type PracticeLog } from '../storage/practice-log';
import { shelfOf, weakSpot, type ScoreEntry, type WeakSpot } from '../storage/score-entry';

/**
 * Routine du jour : quatre étapes à enchaîner (lecture de notes, exercice du parcours, points faibles d'un morceau,
 * morceau en entier). Rien n'est compté à part : une étape est faite d'après le suivi de pratique et les scores du
 * jour, même jouée sans passer par la routine. Sans affichage.
 */

export type RoutineKind = 'reading' | 'exercise' | 'weak' | 'piece';
export const ROUTINE_MINUTES = [10, 20, 30] as const;
export type RoutineMinutes = (typeof ROUTINE_MINUTES)[number];

/** Minutes de chaque étape selon la durée choisie. */
const SHARES: Record<RoutineMinutes, Record<RoutineKind, number>> = {
  10: { reading: 2, exercise: 3, weak: 3, piece: 2 },
  20: { reading: 3, exercise: 6, weak: 6, piece: 5 },
  30: { reading: 5, exercise: 9, weak: 9, piece: 7 },
};

export interface RoutineStep {
  kind: RoutineKind;
  title: string;
  detail: string;
  minutes: number;
  /** Temps joué aujourd'hui pour cette étape, en ms (morceau entier : compté par un passage complet, pas au temps). */
  playedMs?: number;
  state: 'a-faire' | 'faite' | 'passee';
}

export interface Routine {
  steps: RoutineStep[];
  /** Morceau travaillé (aucun : la bibliothèque n'a pas de morceau, ses deux étapes manquent). */
  piece?: ScoreEntry;
  weakSpot?: WeakSpot;
  exercise?: { progress: StepProgress; level: LevelProgress };
  /** Première étape ni faite ni passée. */
  next?: RoutineStep;
}

export interface RoutineSettings {
  minutes: RoutineMinutes;
  /** Morceau choisi (absent : le dernier ouvert). */
  pieceId?: string;
  /** Étapes passées, valables le jour dit seulement. */
  skipped?: { day: string; kinds: RoutineKind[] };
}

/** Morceaux proposés, le dernier ouvert en premier. */
export function routinePieces(entries: ScoreEntry[]): ScoreEntry[] {
  const lastUse = (entry: ScoreEntry) => entry.openedAt ?? '';
  return entries
    .filter((entry) => shelfOf(entry) === 'morceaux')
    .sort((a, b) => lastUse(b).localeCompare(lastUse(a)) || b.addedAt.localeCompare(a.addedAt));
}

export function buildRoutine(entries: ScoreEntry[], log: PracticeLog, settings: RoutineSettings, today: string): Routine {
  const share = SHARES[settings.minutes] ?? SHARES[20];
  const day = log[today];
  const skipped = settings.skipped?.day === today ? settings.skipped.kinds : [];
  const step = (kind: RoutineKind, title: string, detail: string, done: boolean, playedMs?: number): RoutineStep => ({
    kind,
    title,
    detail,
    minutes: share[kind],
    playedMs,
    state: done ? 'faite' : skipped.includes(kind) ? 'passee' : 'a-faire',
  });
  const timed = (kind: RoutineKind, title: string, detail: string, ms: number) =>
    step(kind, title, detail, ms >= share[kind] * 60_000, ms);

  const { levels, next: progress } = courseProgress(entries);
  const level = progress && levels.find(({ steps }) => steps.includes(progress));
  // Tout exercice joué compte, pas seulement celui conseillé : il change dès qu'il est acquis.
  const exerciseMs = entries
    .filter((entry) => shelfOf(entry) === 'exercices')
    .reduce((sum, { id }) => sum + (day?.scores[id] ?? 0), 0);
  const steps = [
    timed('reading', 'Lecture de notes', 'pour s’échauffer', day?.reading ?? 0),
    timed(
      'exercise',
      progress ? progress.step.title : 'Gammes et arpèges',
      progress ? `prochain exercice du parcours : ${progress.step.detail}, ♩ = ${progress.step.bpm}` : 'parcours terminé : exercice au choix',
      exerciseMs,
    ),
  ];

  const pieces = routinePieces(entries);
  const piece = pieces.find(({ id }) => id === settings.pieceId) ?? pieces[0];
  const spot = piece && weakSpot(piece.results);
  if (piece) {
    const where = spot && (spot.from === spot.to ? `mesure ${spot.from}` : `mesures ${spot.from} à ${spot.to}`);
    steps.push(
      timed(
        'weak',
        spot ? `Points faibles : ${piece.title}` : `Travailler : ${piece.title}`,
        where ? `${where}, en boucle` : 'pas de points faibles connus : un passage à ton choix',
        day?.scores[piece.id] ?? 0,
      ),
      step(
        'piece',
        `En entier : ${piece.title}`,
        'un passage complet, mode attente ou en mesure',
        piece.results.some(({ date }) => localDay(new Date(date)) === today),
      ),
    );
  }
  return {
    steps,
    piece,
    weakSpot: spot,
    exercise: progress && level ? { progress, level } : undefined,
    next: steps.find(({ state }) => state === 'a-faire'),
  };
}
