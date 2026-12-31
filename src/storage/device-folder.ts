import { loadLog, mergeLogs, type PracticeLog } from './practice-log';
import { getFile, getOriginal, listSavedScores } from './library';
import { MAIN } from './pupils';
import { request } from './idb';
import { backupPupils, mergeFromFolder, restorePupils, type PupilsBackup } from './backup';
import type { ScoreEntry } from './score-entry';

/**
 * Dossier de la bibliothèque sur l'appareil (API File System Access de Chrome) : copie de référence, lisible hors de
 * l'app. Chaque partition y est un fichier (`partitions/<titre>-<id>.musicxml`, ou `.mxl` pour un MusicXML compressé
 * importé tel quel), et toutes les fiches (titre, œuvre, réglages, scores, MIDI d'origine…) sont dans
 * `bibliotheque.json`. La base du navigateur (IndexedDB) reste la copie de travail ; chaque modification y est
 * recopiée ici peu après. Si le navigateur l'efface, relier de nouveau le dossier recharge tout.
 */

const DB_NAME = 'pianoApp-dossier';
const STORE = 'handles';
const KEY = 'library';
const MANIFEST = 'bibliotheque.json';
const SCORES_DIR = 'partitions';
const FORMAT = 'pianoApp-dossier';
const VERSION = 1;
const LAST_SYNC_KEY = 'pianoApp.folderLastSync';

// Parties de l'API non décrites par les types du DOM de TypeScript.
type PermissionMode = { mode: 'readwrite' };
interface DirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission(options: PermissionMode): Promise<PermissionState>;
  requestPermission(options: PermissionMode): Promise<PermissionState>;
}
type DirectoryPicker = (options: { id?: string; mode?: 'readwrite'; startIn?: string }) => Promise<DirectoryHandle>;

/** Vrai si le navigateur sait écrire dans un dossier choisi (Chrome sur PC ; sur Android selon la version). */
export const folderSupported = typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export type FolderStatus =
  | { status: 'unsupported' }
  | { status: 'none' }
  | { status: 'needs-permission'; name: string }
  | { status: 'ready'; name: string; lastSync?: string };

interface FolderScore extends ScoreEntry {
  /** Nom du fichier de la partition dans `partitions/`. */
  folderFile: string;
  /** Partition corrigée dans l'app : nom de son fichier d'avant corrections. */
  folderOriginal?: string;
}

interface Manifest {
  format: typeof FORMAT;
  version: number;
  savedAt: string;
  scores: FolderScore[];
  /** Journal de pratique (temps joué par jour) du premier élève. */
  practice?: PracticeLog;
  /** Élèves et journaux de pratique des autres. */
  pupils?: PupilsBackup;
}

let database: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return database;
}

async function savedHandle(): Promise<DirectoryHandle | undefined> {
  const tx = (await db()).transaction(STORE);
  return request(tx.objectStore(STORE).get(KEY) as IDBRequest<DirectoryHandle | undefined>);
}

async function storeHandle(handle: DirectoryHandle | undefined): Promise<void> {
  const tx = (await db()).transaction(STORE, 'readwrite');
  if (handle) tx.objectStore(STORE).put(handle, KEY);
  else tx.objectStore(STORE).delete(KEY);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Dossier relié et accessible sans demander (sinon undefined). */
async function readyHandle(): Promise<DirectoryHandle | undefined> {
  if (!folderSupported) return undefined;
  const handle = await savedHandle();
  return handle && (await handle.queryPermission({ mode: 'readwrite' })) === 'granted' ? handle : undefined;
}

export async function folderStatus(): Promise<FolderStatus> {
  if (!folderSupported) return { status: 'unsupported' };
  const handle = await savedHandle();
  if (!handle) return { status: 'none' };
  if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') return { status: 'needs-permission', name: handle.name };
  return { status: 'ready', name: handle.name, lastSync: localStorage.getItem(LAST_SYNC_KEY) ?? undefined };
}

/** Fait choisir le dossier (à appeler depuis un clic) ; renvoie son nom, undefined si l'utilisateur annule. */
export async function chooseFolder(): Promise<string | undefined> {
  const picker = (window as unknown as { showDirectoryPicker: DirectoryPicker }).showDirectoryPicker;
  let handle: DirectoryHandle;
  try {
    handle = await picker({ id: 'pianoApp', mode: 'readwrite', startIn: 'documents' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    throw error;
  }
  if ((await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('écriture refusée dans ce dossier');
  }
  await storeHandle(handle);
  localStorage.removeItem(LAST_SYNC_KEY);
  return handle.name;
}

/** Redemande l'accès au dossier relié (à appeler depuis un clic : Chrome l'exige après un redémarrage). */
export async function reconnectFolder(): Promise<boolean> {
  const handle = await savedHandle();
  return !!handle && (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Ne plus recopier dans le dossier (ses fichiers restent où ils sont). */
export async function forgetFolder(): Promise<void> {
  await storeHandle(undefined);
  localStorage.removeItem(LAST_SYNC_KEY);
}

async function readManifest(handle: FileSystemDirectoryHandle): Promise<Manifest | undefined> {
  try {
    const file = await (await handle.getFileHandle(MANIFEST)).getFile();
    const manifest = JSON.parse(await file.text()) as Manifest;
    return manifest?.format === FORMAT && Array.isArray(manifest.scores) ? manifest : undefined;
  } catch {
    return undefined;
  }
}

async function writeFile(directory: FileSystemDirectoryHandle, name: string, data: Blob | string): Promise<void> {
  const writable = await (await directory.getFileHandle(name, { create: true })).createWritable();
  await writable.write(data);
  await writable.close();
}

async function exists(directory: FileSystemDirectoryHandle, name: string): Promise<boolean> {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

/** Nom de fichier lisible et sans caractère interdit : « aeris-theme-1a2b3c4d.musicxml ». */
function fileNameOf(entry: ScoreEntry): string {
  const slug =
    entry.title
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'partition';
  // Un MusicXML compressé importé tel quel garde son extension ; tout le reste est du MusicXML en clair.
  const extension = !entry.corrected && entry.source !== 'midi' && entry.fileName.toLowerCase().endsWith('.mxl') ? '.mxl' : '.musicxml';
  return `${slug}-${entry.id.slice(0, 8)}${extension}`;
}

/** Extension d'un fichier de partition d'après son contenu : compressé (ZIP, « PK ») ou en clair. */
async function extensionOf(data: Blob): Promise<'.mxl' | '.musicxml'> {
  const [first, second] = new Uint8Array(await data.slice(0, 2).arrayBuffer());
  return first === 0x50 && second === 0x4b ? '.mxl' : '.musicxml';
}

let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | undefined;
let again = false;

/** Recopie différée (les modifications rapprochées sont regroupées). */
export function scheduleSync(delay = 1200): void {
  if (!folderSupported) return;
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

/** Recopie la bibliothèque dans le dossier : fichiers nouveaux ou modifiés, fiches, fichiers des partitions supprimées. */
export async function syncNow(): Promise<boolean> {
  if (running) {
    again = true;
    await running;
    return true;
  }
  const handle = await readyHandle();
  if (!handle) return false;
  running = (async () => {
    const old = await readManifest(handle);
    const previous = new Map(old?.scores.map((score) => [score.id, score]) ?? []);
    const directory = await handle.getDirectoryHandle(SCORES_DIR, { create: true });
    const scores: FolderScore[] = [];
    for (const entry of await listSavedScores()) {
      const before = previous.get(entry.id);
      // Un .mxl corrigé devient du MusicXML en clair (et l'inverse en revenant à l'original) : son fichier change de nom.
      const wanted = fileNameOf(entry);
      const sameKind = before?.folderFile.endsWith('.mxl') === wanted.endsWith('.mxl');
      const folderFile = before && sameKind ? before.folderFile : wanted;
      const stamp = entry.fileStamp ?? 'initial';
      if (!before || before.fileStamp !== stamp || !(await exists(directory, folderFile))) {
        const data = await getFile(entry.id);
        if (data) await writeFile(directory, folderFile, data);
      }
      if (before && before.folderFile !== folderFile) await directory.removeEntry(before.folderFile).catch(() => undefined);
      let folderOriginal: string | undefined;
      const original = entry.corrected && (before?.folderOriginal ? undefined : await getOriginal(entry.id));
      if (entry.corrected) {
        folderOriginal = before?.folderOriginal ?? (original ? folderFile.replace(/\.musicxml$/, `.original${await extensionOf(original)}`) : undefined);
        if (original && folderOriginal) await writeFile(directory, folderOriginal, original);
      } else if (before?.folderOriginal) {
        await directory.removeEntry(before.folderOriginal).catch(() => undefined);
      }
      scores.push({ ...entry, fileStamp: stamp, folderFile, folderOriginal });
      previous.delete(entry.id);
    }
    // Partitions supprimées de la bibliothèque : leur fichier quitte le dossier.
    for (const gone of previous.values()) {
      for (const name of [gone.folderFile, gone.folderOriginal]) if (name) await directory.removeEntry(name).catch(() => undefined);
    }
    const pupils = backupPupils();
    for (const [id, log] of Object.entries(pupils.practice)) pupils.practice[id] = mergeLogs(old?.pupils?.practice?.[id] ?? {}, log);
    const manifest: Manifest = { format: FORMAT, version: VERSION, savedAt: new Date().toISOString(), scores,
      // Fusionné avec celui du dossier : un autre appareil relié au même dossier a pu y écrire sa pratique.
      practice: mergeLogs(old?.practice ?? {}, loadLog(MAIN)),
      pupils,
    };
    await writeFile(handle, MANIFEST, JSON.stringify(manifest, null, 1));
    localStorage.setItem(LAST_SYNC_KEY, manifest.savedAt);
  })();
  try {
    await running;
  } finally {
    running = undefined;
  }
  if (again) {
    again = false;
    await syncNow();
  }
  return true;
}

/** Nombre de partitions décrites dans le dossier relié (undefined s'il n'est pas accessible). */
export async function folderScoreCount(): Promise<number | undefined> {
  const handle = await readyHandle();
  return handle ? ((await readManifest(handle))?.scores.length ?? 0) : undefined;
}

/**
 * Ajoute à la bibliothèque les partitions du dossier qui n'y sont pas (même fichier) : après un effacement des
 * données du navigateur, ou sur un autre appareil. Rien n'est écrasé.
 */
export async function loadFromFolder(): Promise<{ added: number; skipped: number; errors: number }> {
  const handle = await readyHandle();
  if (!handle) throw new Error('dossier non accessible');
  const manifest = await readManifest(handle);
  if (!manifest) return { added: 0, skipped: 0, errors: 0 };
  if (manifest.version > VERSION) throw new Error('dossier écrit par une version plus récente de pianoApp');
  restorePupils(manifest.pupils, manifest.practice);
  const directory = await handle.getDirectoryHandle(SCORES_DIR, { create: true });
  const read = async (name: string | undefined) => {
    try {
      return name ? await (await directory.getFileHandle(name)).getFile() : undefined;
    } catch {
      return undefined;
    }
  };
  const result = await mergeFromFolder(
    manifest.scores.map(({ folderFile, folderOriginal, ...entry }) => ({
      entry,
      load: () => read(folderFile),
      loadOriginal: () => read(folderOriginal),
    })),
  );
  return result;
}
