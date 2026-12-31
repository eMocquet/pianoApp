import type { PracticeDay, PracticeLog } from './practice-log';
import type { PupilProgress, ScoreEntry, ScoreResult, ScoreSettings } from './score-entry';
import { MAIN } from './pupils';

/**
 * Règles de fusion entre appareils (dossier partagé, `device-folder.ts`), sans aucun stockage. Chaque appareil publie
 * ses fiches (`ScoreRecord`) avec l'heure des derniers changements ; elles sont trouvées en comparant à ce qu'il avait
 * publié la fois d'avant, donc sans rien coûter au moment où l'on joue.
 */

/** Ce qu'un appareil publie d'une partition. */
export interface ScoreRecord {
  entry: ScoreEntry;
  /** Heure ISO du dernier changement connu : par champ de la fiche, `file` (partition), `settings:<élève>`, `back`. */
  at: Record<string, string>;
  /** Versions du fichier que celle-ci remplace (`fileStamp`) : dit laquelle de deux versions descend de l'autre. */
  history: string[];
}

export interface Tombstone {
  at: string;
  hash: string;
}

/** Champs de la fiche fusionnés un par un, le plus récent gagne. */
const META = ['title', 'composer', 'difficulty', 'liked', 'genre', 'work', 'arranger', 'tags', 'review', 'shelf'] as const;
/** Champs qui suivent la version du fichier. */
const WITH_FILE = [
  'fileStamp', 'size', 'measures', 'corrected', 'source', 'model', 'midiData', 'pickup', 'timeSignature', 'conversionNotes', 'converter', 'quality',
] as const;
const SAMPLES = ['exercice-do-majeur.musicxml', 'demonstration-notation.musicxml'];
const HISTORY_MAX = 60;

export const stampOf = (entry: ScoreEntry) => entry.fileStamp ?? 'initial';
export const isSample = (entry: ScoreEntry) => SAMPLES.includes(entry.fileName);

/** Texte comparable d'une valeur, quel que soit l'ordre de ses champs. */
function textOf(value: unknown): string {
  return (
    JSON.stringify(value, (_, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
    ) ?? ''
  );
}

/** Réglages communs : le zoom reste propre à chaque écran. */
const sharedSettings = ({ zoom: _, ...settings }: ScoreSettings = {}) => settings;

/** Progression de chaque élève d'une fiche, le premier compris. */
function progressOf(entry: ScoreEntry): Record<string, PupilProgress> {
  const { settings, results, openedAt } = entry;
  return { ...entry.pupils, [MAIN]: { settings, results, openedAt } };
}

/** Fiche d'un appareil comparée à celle qu'il avait publiée : heures des changements et versions du fichier. */
export function stampRecord(entry: ScoreEntry, before: ScoreRecord | undefined, now: string): ScoreRecord {
  if (!before) return { entry, at: {}, history: [] };
  const at = { ...before.at };
  let history = before.history;
  for (const key of META) if (textOf(entry[key]) !== textOf(before.entry[key])) at[key] = now;
  const old = progressOf(before.entry);
  for (const [pupil, { settings }] of Object.entries(progressOf(entry))) {
    if (textOf(sharedSettings(settings)) !== textOf(sharedSettings(old[pupil]?.settings))) at[`settings:${pupil}`] = now;
  }
  if (stampOf(entry) !== stampOf(before.entry)) {
    at.file = now;
    history = lineage(stampOf(entry), [stampOf(before.entry)], history);
  }
  return { entry, at, history };
}

function lineage(current: string, ...older: string[][]): string[] {
  return [...new Set(older.flat())].filter((stamp) => stamp !== current).slice(0, HISTORY_MAX);
}

/** Dernière activité d'une partition (changement, ouverture ou passage joué) : elle survit à une suppression plus ancienne. */
export function lastChange({ entry, at }: ScoreRecord): string {
  const times = Object.values(at);
  for (const { openedAt, results } of Object.values(progressOf(entry))) times.push(openedAt ?? '', ...(results ?? []).map(({ date }) => date));
  return times.reduce((a, b) => (b > a ? b : a), '');
}

export type FileChoice = 'same' | 'mine' | 'theirs' | 'ask';

/** Quelle version du fichier garder ; `ask` : corrigée à la main des deux côtés, l'utilisateur choisit. */
export function chooseFile(mine: ScoreRecord, theirs: ScoreRecord): FileChoice {
  const a = stampOf(mine.entry);
  const b = stampOf(theirs.entry);
  if (a === b) return 'same';
  const mineIsNewer = mine.history.includes(b);
  const theirsIsNewer = theirs.history.includes(a);
  if (mineIsNewer !== theirsIsNewer) return mineIsNewer ? 'mine' : 'theirs';
  if (!mineIsNewer) {
    const [x, y] = [!!mine.entry.corrected, !!theirs.entry.corrected];
    if (x && y) return 'ask';
    if (x !== y) return x ? 'mine' : 'theirs';
  }
  // Même réponse des deux côtés : la plus récente, sinon celle dont la mesure ou la levée a été réglée, sinon l'ordre des noms.
  const rank = ({ entry, at }: ScoreRecord) =>
    [at.file ?? '', entry.pickup || entry.timeSignature ? '1' : '0', String(entry.converter ?? 0).padStart(4, '0'), stampOf(entry)].join('|');
  return rank(mine) > rank(theirs) ? 'mine' : 'theirs';
}

const resultKey = (result: ScoreResult) => `${result.date}|${result.mode ?? 'attente'}`;

function mergeResults(mine: ScoreResult[] = [], theirs: ScoreResult[] = []): ScoreResult[] {
  const known = new Set(mine.map(resultKey));
  const added = theirs.filter((result) => !known.has(resultKey(result)));
  return added.length ? [...mine, ...added].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)) : mine;
}

/** Sans date pour trancher : la valeur la plus remplie, puis l'ordre des textes (même réponse sur les deux appareils). */
const fuller = (a: string, b: string) => (a.length !== b.length ? a.length > b.length : a > b);

/** Vrai si la valeur de l'autre appareil l'emporte : la plus récente ; sans heure, la plus remplie. */
function theirsWins(mineAt = '', theirsAt = '', mine: unknown, theirs: unknown): boolean {
  if (mineAt !== theirsAt) return theirsAt > mineAt;
  const [a, b] = [textOf(mine), textOf(theirs)];
  return fuller(b, a);
}

/**
 * Fusionne la fiche d'un autre appareil dans celle d'ici : `apply` modifie la fiche enregistrée, relue au moment
 * d'écrire. Le fichier n'est repris que si `takeFile`. Renvoie aussi les heures et versions qui en résultent.
 */
export function mergeRecords(
  mine: ScoreRecord,
  theirs: ScoreRecord,
  file: FileChoice,
  keepPupil: (id: string) => boolean,
): { at: Record<string, string>; history: string[]; apply: (entry: ScoreEntry) => ScoreEntry; changed: boolean } {
  const at = { ...mine.at };
  let history = mine.history;
  const patch: Partial<Record<string, unknown>> = {};
  const other = theirs.entry;
  for (const key of META) {
    if (theirsWins(mine.at[key], theirs.at[key], mine.entry[key], other[key]) && textOf(mine.entry[key]) !== textOf(other[key])) patch[key] = other[key];
    if ((theirs.at[key] ?? '') > (at[key] ?? '')) at[key] = theirs.at[key];
  }
  if (other.addedAt < mine.entry.addedAt) patch.addedAt = other.addedAt;
  if (theirs.at.back > (at.back ?? '')) at.back = theirs.at.back;
  if (file === 'theirs') {
    for (const key of WITH_FILE) patch[key] = other[key];
    history = lineage(stampOf(other), theirs.history, [stampOf(mine.entry)], mine.history);
    if (theirs.at.file) at.file = theirs.at.file;
    else delete at.file;
  } else if (file === 'mine') {
    history = lineage(stampOf(mine.entry), mine.history, [stampOf(other)], theirs.history);
  }
  // Progression : réglages les plus récents, passages réunis.
  const ours = progressOf(mine.entry);
  const settings: Record<string, ScoreSettings> = {};
  const others = Object.entries(progressOf(other)).filter(([pupil]) => keepPupil(pupil));
  for (const [pupil, progress] of others) {
    const key = `settings:${pupil}`;
    const [a, b] = [sharedSettings(ours[pupil]?.settings), sharedSettings(progress.settings)];
    if (textOf(a) !== textOf(b)) {
      const [ta, tb] = [mine.at[key] ?? '', theirs.at[key] ?? ''];
      const [oa, ob] = [ours[pupil]?.openedAt ?? '', progress.openedAt ?? ''];
      if (ta !== tb ? tb > ta : oa !== ob ? ob > oa : fuller(textOf(b), textOf(a))) settings[pupil] = b;
    }
    if ((theirs.at[key] ?? '') > (at[key] ?? '')) at[key] = theirs.at[key];
  }
  const apply = (entry: ScoreEntry): ScoreEntry => {
    const next = { ...entry, ...patch } as ScoreEntry;
    const progress = { ...progressOf(entry) };
    for (const [pupil, theirProgress] of others) {
      const before = progress[pupil] ?? { settings: {}, results: [] };
      const opened = [before.openedAt ?? '', theirProgress.openedAt ?? ''].sort()[1];
      progress[pupil] = {
        settings: settings[pupil] ? { ...settings[pupil], ...(before.settings?.zoom ? { zoom: before.settings.zoom } : {}) } : (before.settings ?? {}),
        results: mergeResults(before.results, theirProgress.results),
        openedAt: opened || undefined,
      };
    }
    const { [MAIN]: main, ...pupils } = progress;
    Object.assign(next, main);
    if (Object.keys(pupils).length) next.pupils = pupils;
    return next;
  };
  return { at, history, apply, changed: textOf(apply(mine.entry)) !== textOf(mine.entry) };
}

/** Fiche venue d'un autre appareil, telle qu'ajoutée ici : sans le zoom de son écran ni les élèves supprimés. */
export function incomingEntry(entry: ScoreEntry, keepPupil: (id: string) => boolean): ScoreEntry {
  const pupils = Object.entries(entry.pupils ?? {})
    .filter(([id]) => keepPupil(id))
    .map(([id, progress]) => [id, { ...progress, settings: sharedSettings(progress.settings) }]);
  return { ...entry, settings: sharedSettings(entry.settings), results: entry.results ?? [], pupils: pupils.length ? Object.fromEntries(pupils) : undefined };
}

// Temps de pratique. Le plus grand des deux compterait mal un jour joué sur les deux appareils : chacun publie donc
// son journal d'avant la mise en commun (`base`, réuni par le plus grand) et ce qu'il a compté depuis (`own`, additionné).

/** Journaux par élève. */
export type Logs = Record<string, PracticeLog>;
export interface SharedPractice {
  base: Logs;
  own: Logs;
}
/** Ce que l'appareil retient des autres : la part de chacun dans le journal affiché. */
export interface PracticeState {
  base: Logs;
  others: Record<string, Logs>;
}

const COUNTERS = ['reading', 'chords', 'ear'] as const;

/** Combine deux journaux compteur par compteur ; les zéros sont omis. */
export function combineLogs(a: PracticeLog = {}, b: PracticeLog = {}, how: (x: number, y: number) => number): PracticeLog {
  const result: PracticeLog = {};
  for (const day of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const [x, y] = [a[day], b[day]];
    const next: PracticeDay = { ms: how(x?.ms ?? 0, y?.ms ?? 0), scores: {} };
    for (const id of new Set([...Object.keys(x?.scores ?? {}), ...Object.keys(y?.scores ?? {})])) {
      const ms = how(x?.scores?.[id] ?? 0, y?.scores?.[id] ?? 0);
      if (ms > 0) next.scores[id] = ms;
    }
    for (const key of COUNTERS) {
      const ms = how(x?.[key] ?? 0, y?.[key] ?? 0);
      if (ms > 0) next[key] = ms;
    }
    if (next.ms > 0 || Object.keys(next.scores).length || COUNTERS.some((key) => next[key])) result[day] = next;
  }
  return result;
}

const plus = (a: number, b: number) => a + b;
const minus = (a: number, b: number) => Math.max(0, a - b);

/** Part de cet appareil dans le journal affiché d'un élève. */
export function ownLog(shown: PracticeLog, state: PracticeState, pupil: string): PracticeLog {
  return Object.values(state.others).reduce((log, logs) => combineLogs(log, logs[pupil], minus), combineLogs(shown, state.base[pupil], minus));
}

/**
 * Reprend le temps publié par les autres ; renvoie l'état et le journal à afficher de chaque élève. Sans état (première
 * mise en commun), le journal d'ici devient la base, ou n'ajoute que ce qui dépasse celui des autres.
 */
export function mergePractice(shown: Logs, state: PracticeState | undefined, peers: Record<string, SharedPractice>): { state: PracticeState; shown: Logs } {
  const next: PracticeState = { base: { ...state?.base }, others: { ...state?.others } };
  for (const [device, { own }] of Object.entries(peers)) next.others[device] = own ?? {};
  const first = !state && !Object.values(peers).some(({ own }) => Object.values(own ?? {}).some((log) => Object.keys(log).length));
  const result: Logs = {};
  for (const pupil of Object.keys(shown)) {
    let base = state?.base[pupil] ?? (first ? shown[pupil] : {});
    for (const peer of Object.values(peers)) base = combineLogs(base, peer.base?.[pupil], Math.max);
    next.base[pupil] = base;
    const own = ownLog(shown[pupil], state ?? next, pupil);
    result[pupil] = Object.values(next.others).reduce((log, logs) => combineLogs(log, logs[pupil], plus), combineLogs(base, own, plus));
  }
  return { state: next, shown: result };
}
