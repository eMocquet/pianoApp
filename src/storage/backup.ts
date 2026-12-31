import { MAIN, listPupils, mergePupils, type Pupil } from './pupils';
import { importLog, loadLog, type PracticeLog } from './practice-log';
import type { ScoreEntry } from './score-entry';
import { addScore, findByHash, getFile, getOriginal, getScore, hashOf, listSavedScores } from './library';
import { fromBase64, toBase64 } from './base64';

// Sauvegarde : un fichier JSON avec les fiches et les fichiers (en base64).

const BACKUP_FORMAT = 'pianoApp-bibliotheque';
const BACKUP_VERSION = 1;

interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  /** `original` : fichier d'avant corrections, pour une partition corrigée dans l'app (depuis le 2026-12-31). */
  scores: (ScoreEntry & { file: string; original?: string })[];
  /** Journal de pratique (temps joué par jour), depuis le 2026-12-23 ; absent des sauvegardes plus anciennes. */
  practice?: PracticeLog;
  /** Élèves et journaux de pratique des autres élèves, depuis le 2026-12-29 (`practice` est celui du premier). */
  pupils?: PupilsBackup;
}

export interface PupilsBackup {
  list: Pupil[];
  practice: Record<string, PracticeLog>;
}

/** Élèves et leurs journaux, pour la sauvegarde et le dossier de l'appareil. */
export function backupPupils(): PupilsBackup {
  const list = listPupils();
  return { list, practice: Object.fromEntries(list.filter(({ id }) => id !== MAIN).map(({ id }) => [id, loadLog(id)])) };
}

/** Reprend les élèves et les journaux de pratique d'une sauvegarde (journaux fusionnés : le plus grand temps de chaque jour). */
export function restorePupils(pupils: PupilsBackup | undefined, mainPractice: PracticeLog | undefined): void {
  mergePupils(pupils?.list);
  importLog(mainPractice, MAIN);
  const known = new Set(listPupils().map(({ id }) => id));
  for (const [id, log] of Object.entries(pupils?.practice ?? {})) if (known.has(id)) importLog(log, id);
}

/** Toute la bibliothèque dans un fichier JSON : partitions, difficultés, réglages et scores. */
export async function exportLibrary(): Promise<{ blob: Blob; count: number }> {
  const entries = await listSavedScores();
  const scores: Backup['scores'] = [];
  for (const entry of entries) {
    const data = await getFile(entry.id);
    const original = entry.corrected && (await getOriginal(entry.id));
    if (data) scores.push({ ...entry, file: await toBase64(data), original: original && (await toBase64(original)) });
  }
  const backup: Backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    scores,
    practice: loadLog(MAIN),
    pupils: backupPupils(),
  };
  return { blob: new Blob([JSON.stringify(backup)], { type: 'application/json' }), count: scores.length };
}

/**
 * Fusionne une sauvegarde avec la bibliothèque : chaque partition absente est ajoutée avec ses réglages et ses scores ;
 * une partition déjà présente (même fichier) est laissée telle quelle.
 */
export async function restoreLibrary(file: File): Promise<{ added: number; skipped: number; errors: number }> {
  let backup: Backup;
  try {
    backup = JSON.parse(await file.text());
  } catch {
    throw new Error("ce fichier n'est pas une sauvegarde de pianoApp (JSON illisible)");
  }
  if (backup?.format !== BACKUP_FORMAT || !Array.isArray(backup.scores)) {
    throw new Error("ce fichier n'est pas une sauvegarde de pianoApp");
  }
  if (backup.version > BACKUP_VERSION) throw new Error('sauvegarde faite par une version plus récente de pianoApp');
  const result = { added: 0, skipped: 0, errors: 0 };
  restorePupils(backup.pupils, backup.practice);
  for (const { file: encoded, original, ...saved } of backup.scores) {
    await mergeSaved(saved, async () => fromBase64(encoded), result, async () => (original ? fromBase64(original) : undefined));
  }
  return result;
}

type MergeResult = { added: number; skipped: number; errors: number };

/**
 * Ajoute une fiche sauvegardée (sauvegarde JSON ou dossier de l'appareil) si sa partition n'est pas déjà là (même
 * empreinte) ; elle garde son identifiant s'il est libre, avec ses réglages et ses scores.
 */
async function mergeSaved(
  saved: Partial<ScoreEntry>,
  load: () => Promise<Blob | undefined>,
  result: MergeResult,
  loadOriginal?: () => Promise<Blob | undefined>,
): Promise<void> {
  try {
    const data = await load();
    if (!data) {
      result.errors++;
      return;
    }
    // Empreinte de la sauvegarde d'abord : celle d'une conversion MIDI est celle du MIDI, pas du fichier gardé.
    const hash = saved.hash || (await hashOf(data));
    if (await findByHash(hash)) {
      result.skipped++;
      return;
    }
    const id = saved.id && !(await getScore(saved.id)) ? saved.id : crypto.randomUUID();
    const entry = {
      ...saved,
      id,
      title: saved.title || saved.fileName || 'Sans titre',
      composer: saved.composer ?? '',
      fileName: saved.fileName ?? 'partition.musicxml',
      measures: saved.measures ?? 0,
      addedAt: saved.addedAt ?? new Date().toISOString(),
      hash,
      size: data.size,
      settings: saved.settings ?? {},
      results: saved.results ?? [],
    } as ScoreEntry;
    await addScore(entry, data, await loadOriginal?.());
    result.added++;
  } catch {
    result.errors++;
  }
}

/** Fusionne les fiches lues dans le dossier de l'appareil (chacune avec de quoi lire son fichier). */
export async function mergeFromFolder(
  items: { entry: Partial<ScoreEntry>; load: () => Promise<Blob | undefined>; loadOriginal?: () => Promise<Blob | undefined> }[],
): Promise<MergeResult> {
  const result = { added: 0, skipped: 0, errors: 0 };
  for (const item of items) await mergeSaved(item.entry, item.load, result, item.loadOriginal);
  return result;
}
