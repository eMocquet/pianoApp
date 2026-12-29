import type { MidiInput } from '../midi/midi';
import { currentPupil, pupilKey } from './pupils';

/**
 * Suivi de pratique : temps passé à jouer, jour par jour. Le temps est compté à partir des notes jouées au piano, sur
 * toutes les pages d'exercice : entre deux notes à moins de 10 s d'écart, tout le temps écoulé compte ; après une pause
 * plus longue, la note reprend le compte (1 s). Ouvrir l'app sans jouer ne compte donc rien.
 * Gardé dans le navigateur (localStorage), et recopié dans la sauvegarde et le dossier de l'appareil avec la bibliothèque.
 */

/** Ce qui a été pratiqué : une partition (son identifiant), la lecture de notes ou les accords. */
export type PracticeWhere = { kind: 'score'; id: string } | { kind: 'reading' } | { kind: 'chords' } | { kind: 'ear' };

export interface PracticeDay {
  /** Temps total du jour, en ms. */
  ms: number;
  /** Temps par partition (identifiant → ms). */
  scores: Record<string, number>;
  reading?: number;
  chords?: number;
  /** Écoute et répète (oreille). */
  ear?: number;
}

/** Jour (date locale, « 2026-12-23 ») → pratique du jour. */
export type PracticeLog = Record<string, PracticeDay>;

const STORAGE_KEY = 'pianoApp.practice';
/** Écart maximal entre deux notes pour que le temps entre elles compte. */
export const GAP_MS = 10_000;
/** Temps compté pour une note jouée après une pause. */
const RESUME_CREDIT_MS = 1_000;
/** Un jour compte pour la série de jours d'affilée à partir de ce temps de pratique. */
export const STREAK_DAY_MS = 5 * 60_000;

/** Date locale d'un instant, au format AAAA-MM-JJ. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Jour d'avant ou d'après (`offset` jours). */
export function shiftDay(day: string, offset: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d + offset));
}

/** Ajoute `ms` de pratique au jour `day`, pour `where`. */
export function addPractice(log: PracticeLog, day: string, ms: number, where: PracticeWhere): void {
  const entry = (log[day] ??= { ms: 0, scores: {} });
  entry.ms += ms;
  if (where.kind === 'score') entry.scores[where.id] = (entry.scores[where.id] ?? 0) + ms;
  else entry[where.kind] = (entry[where.kind] ?? 0) + ms;
}

/**
 * Fusionne deux journaux (restauration d'une sauvegarde, rechargement depuis le dossier) : pour chaque jour et chaque
 * compteur, le plus grand des deux. Fusionner deux fois le même journal ne compte donc rien en double.
 */
export function mergeLogs(base: PracticeLog, other: PracticeLog): PracticeLog {
  const merged: PracticeLog = structuredClone(base);
  for (const [day, theirs] of Object.entries(other ?? {})) {
    const mine = (merged[day] ??= { ms: 0, scores: {} });
    mine.ms = Math.max(mine.ms, theirs.ms ?? 0);
    for (const [id, ms] of Object.entries(theirs.scores ?? {})) mine.scores[id] = Math.max(mine.scores[id] ?? 0, ms);
    for (const key of ['reading', 'chords', 'ear'] as const) {
      if (theirs[key]) mine[key] = Math.max(mine[key] ?? 0, theirs[key]!);
    }
  }
  return merged;
}

/**
 * Jours d'affilée avec au moins STREAK_DAY_MS de pratique : série en cours (qui finit aujourd'hui, ou hier si
 * aujourd'hui n'a pas encore son compte : elle n'est pas perdue avant la fin de la journée) et meilleure série.
 */
export function streaks(log: PracticeLog, today: string): { current: number; best: number } {
  const done = (day: string) => (log[day]?.ms ?? 0) >= STREAK_DAY_MS;
  let current = 0;
  let day = done(today) ? today : shiftDay(today, -1);
  while (done(day)) {
    current++;
    day = shiftDay(day, -1);
  }
  let best = 0;
  let run = 0;
  let previous: string | undefined;
  for (const d of Object.keys(log).filter(done).sort()) {
    run = previous && shiftDay(previous, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    previous = d;
  }
  return { current, best: Math.max(best, current) };
}

/** Les `count` derniers jours jusqu'à `today` compris, du plus ancien au plus récent, avec leur temps. */
export function lastDays(log: PracticeLog, today: string, count: number): { day: string; ms: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const day = shiftDay(today, i - count + 1);
    return { day, ms: log[day]?.ms ?? 0 };
  });
}

/** Temps total par partition, tous jours confondus. */
export function totalsByScore(log: PracticeLog): Map<string, number> {
  const totals = new Map<string, number>();
  for (const day of Object.values(log)) {
    for (const [id, ms] of Object.entries(day.scores ?? {})) totals.set(id, (totals.get(id) ?? 0) + ms);
  }
  return totals;
}

/** Journal d'un élève (celui de la page par défaut). */
export function loadLog(pupil = currentPupil): PracticeLog {
  try {
    return JSON.parse(localStorage.getItem(pupilKey(STORAGE_KEY, pupil)) ?? '{}') as PracticeLog;
  } catch {
    return {};
  }
}

export function saveLog(log: PracticeLog, pupil = currentPupil): void {
  localStorage.setItem(pupilKey(STORAGE_KEY, pupil), JSON.stringify(log));
}

/** Ajoute un journal venu d'une sauvegarde ou du dossier de l'appareil à celui du navigateur. */
export function importLog(other: PracticeLog | undefined, pupil: string): void {
  if (other && typeof other === 'object') saveLog(mergeLogs(loadLog(pupil), other), pupil);
}

/** « 1 h 05 », « 12 min », « 40 s ». */
export function formatPractice(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (ms < 60_000) return `${Math.round(ms / 1000)} s`;
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Compte le temps de pratique d'une page : chaque note jouée (note-on) ajoute le temps depuis la précédente (moins de
 * GAP_MS) ou RESUME_CREDIT_MS. Écrit dans le navigateur au plus toutes les 15 s et en quittant la page ; recopie dans le
 * dossier de l'appareil au plus toutes les 2 minutes.
 */
export function trackPractice(midi: MidiInput, where: () => PracticeWhere | undefined): void {
  let lastNote = 0;
  let pending: { day: string; ms: number; where: PracticeWhere }[] = [];
  let flushTimer: number | undefined;
  let lastSync = 0;

  const flush = (final = false) => {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (pending.length === 0) return;
    const log = loadLog(); // relu : une autre page de l'app a pu écrire entre-temps
    for (const { day, ms, where: w } of pending) addPractice(log, day, ms, w);
    pending = [];
    saveLog(log);
    if (final || Date.now() - lastSync > 120_000) {
      lastSync = Date.now();
      void import('./device-folder').then(({ scheduleSync }) => scheduleSync()).catch(() => undefined);
    }
  };

  midi.onEvent((event) => {
    if (event.kind !== 'note-on') return;
    const w = where();
    if (!w) return;
    const now = Date.now();
    const ms = lastNote && now - lastNote < GAP_MS ? now - lastNote : RESUME_CREDIT_MS;
    lastNote = now;
    pending.push({ day: localDay(new Date(now)), ms, where: w });
    flushTimer ??= window.setTimeout(() => flush(), 15_000);
  });
  window.addEventListener('pagehide', () => flush(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(true);
  });
}
