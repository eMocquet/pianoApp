import { prepareCourseStep, scoreUrl } from './course-open';
import { listScores } from '../storage/library';
import { formatPractice, loadLog, localDay } from '../storage/practice-log';
import { buildRoutine, type Routine, type RoutineKind, type RoutineSettings, type RoutineStep } from './routine';
import { pupilStorage } from '../storage/pupils';
import { base } from '../ui/dom';
import type { ScoreEntry } from '../storage/score-entry';
import { errorText } from '../text';
import { urlOf } from '../views';

/** Réglages de la routine, étape ouverte, et bandeau qui la rappelle sur la page de l'étape. */

const SETTINGS_KEY = 'pianoApp.routine';
/** Étape ouverte depuis la routine, le temps de la visite (oubliée au retour à l'accueil). */
const ACTIVE_KEY = 'pianoApp.routineStep';

export function loadRoutineSettings(): RoutineSettings {
  try {
    return { minutes: 20, ...(JSON.parse(pupilStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<RoutineSettings>) };
  } catch {
    return { minutes: 20 };
  }
}
export const saveRoutineSettings = (settings: RoutineSettings) => pupilStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

export const todayRoutine = (entries: ScoreEntry[]): Routine =>
  buildRoutine(entries, loadLog(), loadRoutineSettings(), localDay(new Date()));

/** Passe une étape pour aujourd'hui, ou la remet. */
export function toggleSkipped(kind: RoutineKind): void {
  const settings = loadRoutineSettings();
  const day = localDay(new Date());
  const kinds = settings.skipped?.day === day ? settings.skipped.kinds : [];
  saveRoutineSettings({
    ...settings,
    skipped: { day, kinds: kinds.includes(kind) ? kinds.filter((other) => other !== kind) : [...kinds, kind] },
  });
}

/** « 2 min sur 5 », ou « 5 min » pour l'étape sans compte de temps. */
export function stepTime({ playedMs, minutes }: RoutineStep): string {
  if (playedMs === undefined) return `environ ${minutes} min`;
  return playedMs ? `${formatPractice(playedMs)} sur ${minutes} min` : `${minutes} min`;
}

interface ActiveStep {
  kind: RoutineKind;
  /** Partition ouverte pour l'étape. */
  scoreId?: string;
}

export const forgetActiveStep = () => sessionStorage.removeItem(ACTIVE_KEY);

/** Étape de la routine ouverte sur cette page (`scoreId` : partition affichée), s'il y en a une. */
export function activeStep(scoreId?: string): RoutineKind | undefined {
  try {
    const active = JSON.parse(sessionStorage.getItem(ACTIVE_KEY) ?? 'null') as ActiveStep | null;
    return active && active.scoreId === scoreId ? active.kind : undefined;
  } catch {
    return undefined;
  }
}

/** Ouvre la page d'une étape. */
export async function openStep(routine: Routine, kind: RoutineKind): Promise<void> {
  let scoreId: string | undefined;
  let url = urlOf('lecture');
  if (kind === 'exercise') {
    const { exercise } = routine;
    scoreId = exercise && (await prepareCourseStep(exercise.progress, exercise.level)).id;
    url = scoreId ? scoreUrl(scoreId) : urlOf('gammes');
  } else if (kind !== 'reading') {
    if (!routine.piece) throw new Error('aucun morceau dans la bibliothèque');
    scoreId = routine.piece.id;
    url = scoreUrl(scoreId);
  }
  sessionStorage.setItem(ACTIVE_KEY, JSON.stringify({ kind, scoreId } satisfies ActiveStep));
  location.assign(url);
}

/**
 * Bandeau de la routine, rempli dans `container` si la page a été ouverte par elle : étape, temps joué, étape suivante.
 * `refresh` relit les scores (après un passage complet) ; le temps joué, lui, est relu tout seul.
 */
export async function showRoutineBar(container: HTMLElement, scoreId?: string): Promise<{ refresh: () => Promise<void> } | undefined> {
  const kind = activeStep(scoreId);
  if (!kind) return undefined;
  let entries = await listScores();
  const text = document.createElement('span');
  text.setAttribute('role', 'status');
  const nextButton = document.createElement('button');
  nextButton.type = 'button';
  const quit = document.createElement('button');
  quit.type = 'button';
  quit.textContent = 'Quitter la routine';
  container.className = 'routine-bar';
  container.replaceChildren(text, nextButton, quit);

  /** Étape à ouvrir après celle-ci : la suivante encore à faire, sinon une laissée avant. */
  const after = (routine: Routine): RoutineStep | undefined => {
    const index = routine.steps.findIndex((step) => step.kind === kind);
    const open = (step: RoutineStep) => step.state === 'a-faire' && step.kind !== kind;
    return routine.steps.slice(index + 1).find(open) ?? routine.steps.find(open);
  };
  const render = () => {
    const routine = todayRoutine(entries);
    const step = routine.steps.find((candidate) => candidate.kind === kind);
    if (!step) return;
    const done = step.state === 'faite';
    const following = after(routine);
    const label = `Routine, étape ${routine.steps.indexOf(step) + 1} sur ${routine.steps.length} · ${step.title} · ${
      done ? 'faite ✓' : step.playedMs === undefined ? step.detail : stepTime(step)
    }`;
    // Texte inchangé non réécrit : annoncé par les lecteurs d'écran à chaque changement.
    if (text.textContent !== label) text.textContent = label;
    container.classList.toggle('done', done);
    nextButton.classList.toggle('primary', done);
    nextButton.textContent = following ? `Étape suivante : ${following.title}` : 'Terminer : retour à l’accueil';
  };
  nextButton.addEventListener('click', () => {
    const routine = todayRoutine(entries);
    const following = after(routine);
    if (!following) return location.assign(base);
    nextButton.disabled = true;
    openStep(routine, following.kind).catch((error) => {
      nextButton.disabled = false;
      text.textContent = `Étape impossible à ouvrir : ${errorText(error)}`;
    });
  });
  const timer = window.setInterval(render, 5_000);
  quit.addEventListener('click', () => {
    clearInterval(timer);
    forgetActiveStep();
    container.hidden = true;
  });
  render();
  container.hidden = false;
  return {
    refresh: async () => {
      entries = await listScores();
      render();
    },
  };
}
