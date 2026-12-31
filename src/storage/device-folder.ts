import { loadLog, saveLog } from './practice-log';
import { getFile, getOriginal, forgetPupilScores, hashOf, listSavedScores, writeSynced } from './library';
import { DEFAULT_NAME, MAIN, currentPupil, listPupils, removePupil, savePupils, type Pupil } from './pupils';
import { request } from './idb';
import type { ScoreEntry } from './score-entry';
import {
  chooseFile,
  incomingEntry,
  isSample,
  lastChange,
  mergePractice,
  mergeRecords,
  ownLog,
  stampOf,
  stampRecord,
  type FileChoice,
  type Logs,
  type PracticeState,
  type ScoreRecord,
  type SharedPractice,
  type Tombstone,
} from './sync-merge';

/**
 * Dossier de la bibliothèque sur l'appareil (API File System Access de Chrome) : copie lisible hors de l'app, et point
 * de rencontre de plusieurs appareils quand un outil comme Syncthing garde leurs dossiers identiques.
 *
 * - `appareils/<appareil>.json` : fiches, élèves, temps de pratique et suppressions publiés par un appareil. Chacun
 *   n'écrit que le sien et lit ceux des autres : deux appareils ne modifient jamais le même fichier.
 * - `partitions/<titre>-<id>-<version>.musicxml` : un fichier par version, jamais récrit avec un autre contenu.
 *
 * La base du navigateur (IndexedDB) reste la copie de travail. Chaque modification est publiée peu après ; les autres
 * appareils ne sont lus que par la Bibliothèque (`sync({ pull: true })`), jamais pendant qu'on joue. Règles de fusion :
 * `sync-merge.ts`. Les dossiers d'avant le partage (`bibliotheque.json`) sont repris puis mis au nouveau format.
 */

const DB_NAME = 'pianoApp-dossier';
const STORE = 'handles';
const KEY = 'library';
const LEGACY = 'bibliotheque.json';
const SCORES_DIR = 'partitions';
const DEVICES_DIR = 'appareils';
const FORMAT = 'pianoApp-dossier';
const VERSION = 2;
const LAST_SYNC_KEY = 'pianoApp.folderLastSync';
const DEVICE_KEY = 'pianoApp.device';
const PRACTICE_KEY = 'pianoApp.practiceShared';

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

interface FolderScore extends ScoreRecord {
  /** Nom du fichier de la partition dans `partitions/`. */
  file?: string;
  /** Partition corrigée dans l'app : nom de son fichier d'avant corrections. */
  original?: string;
}

interface SharedPupil extends Pupil {
  /** Heure du dernier changement de nom. */
  at?: string;
}

interface DeviceFile {
  format: typeof FORMAT;
  version: number;
  /** « PC » ou « tablette ». */
  device: string;
  savedAt: string;
  scores: FolderScore[];
  /** Partitions supprimées, par identifiant. */
  deleted: Record<string, Tombstone>;
  pupils: SharedPupil[];
  /** Élèves supprimés : heure, par identifiant. */
  deletedPupils: Record<string, string>;
  practice: SharedPractice;
}

/** Fichier unique d'avant le partage entre appareils (version 1). */
interface LegacyFile {
  savedAt: string;
  scores: (ScoreEntry & { folderFile: string; folderOriginal?: string })[];
  practice?: Logs[string];
  pupils?: { list: Pupil[]; practice: Logs };
}

/** Partition corrigée à la main sur deux appareils : à l'utilisateur de choisir. */
export interface SyncConflict {
  id: string;
  title: string;
  device: string;
  /** Mesures corrigées ici et là-bas. */
  mine: number[];
  theirs: number[];
  mineAt?: string;
  theirsAt?: string;
}

export interface SyncReport {
  added: number;
  updated: number;
  deleted: number;
  /** Partitions annoncées par un autre appareil, dont le fichier n'est pas encore arrivé. */
  pending: number;
  conflicts: SyncConflict[];
  /** Autres appareils vus dans le dossier, avec l'heure de leur dernière copie. */
  devices: { name: string; savedAt: string }[];
  /** L'élève affiché a été supprimé sur un autre appareil : page à recharger. */
  pupilGone: boolean;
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

/** Lit un fichier JSON du dossier : undefined s'il n'existe pas, une erreur s'il est illisible. */
async function readJson<T>(directory: FileSystemDirectoryHandle, name: string): Promise<T | undefined> {
  let file: File;
  try {
    file = await (await directory.getFileHandle(name)).getFile();
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;
    throw error;
  }
  return JSON.parse(await file.text()) as T;
}

async function writeFile(directory: FileSystemDirectoryHandle, name: string, data: Blob | string): Promise<void> {
  const writable = await (await directory.getFileHandle(name, { create: true })).createWritable();
  await writable.write(data);
  await writable.close();
}

async function namesIn(directory: FileSystemDirectoryHandle): Promise<Set<string>> {
  const names = new Set<string>();
  for await (const name of (directory as unknown as { keys(): AsyncIterable<string> }).keys()) names.add(name);
  return names;
}

/** Extension d'un fichier de partition d'après son contenu : compressé (ZIP, « PK ») ou en clair. */
async function extensionOf(data: Blob): Promise<'.mxl' | '.musicxml'> {
  const [first, second] = new Uint8Array(await data.slice(0, 2).arrayBuffer());
  return first === 0x50 && second === 0x4b ? '.mxl' : '.musicxml';
}

/** « aeris-theme-1a2b3c4d » : titre lisible, sans caractère interdit, et début de l'identifiant. */
function baseNameOf(entry: ScoreEntry): string {
  const slug =
    entry.title
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'partition';
  return `${slug}-${entry.id.slice(0, 8)}`;
}

/** Identifiant de cet appareil dans le dossier, tiré une fois. */
function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) localStorage.setItem(DEVICE_KEY, (id = `${deviceName().toLowerCase()}-${crypto.randomUUID().slice(0, 8)}`));
  return id;
}
const deviceName = () => (/Android/i.test(navigator.userAgent) ? 'tablette' : 'PC');

let timer: ReturnType<typeof setTimeout> | undefined;
let waiting = false;

/** Écran Bibliothèque (adresse sans `vue`) : ailleurs on joue, et préparer les fiches bloquerait l'affichage un instant. */
const inLibrary = () => !new URLSearchParams(location.search).get('vue');

/**
 * Publication différée (les modifications rapprochées sont regroupées) ; les autres appareils ne sont pas lus. Hors de
 * la Bibliothèque, elle attend que l'app passe en arrière-plan ; un retour à la Bibliothèque publie aussi.
 */
export function scheduleSync(delay = 1200): void {
  if (!folderSupported) return;
  if (!inLibrary() && document.visibilityState === 'visible') {
    waiting = true;
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(() => void sync().catch(() => undefined), document.visibilityState === 'hidden' ? 0 : delay);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !waiting) return;
  waiting = false;
  scheduleSync();
});

export interface SyncOptions {
  /** Reprendre aussi ce que les autres appareils ont publié. */
  pull?: boolean;
  /** Réponses aux conflits de corrections : identifiant → version gardée. */
  choices?: Map<string, 'mine' | 'theirs'>;
}

/** Met la bibliothèque et le dossier d'accord ; undefined si le dossier n'est pas accessible. Une seule page à la fois. */
export async function sync(options: SyncOptions = {}): Promise<SyncReport | undefined> {
  const handle = await readyHandle();
  if (!handle) return undefined;
  return navigator.locks.request('pianoApp-dossier', () => syncFolder(handle, options));
}

/** Fiches d'un autre appareil, avec la façon de lire ses partitions. */
type Peer = Omit<DeviceFile, 'format' | 'version'> & { id: string };

async function readPeers(root: FileSystemDirectoryHandle, devices: FileSystemDirectoryHandle, me: string) {
  const peers: Peer[] = [];
  let unreadable = 0;
  // Les copies de conflit de Syncthing (« ….sync-conflict-… ») ne sont pas des appareils.
  const names = [...(await namesIn(devices))].filter((name) => /^[\w-]+\.json$/.test(name) && name !== `${me}.json`).sort();
  for (const name of names) {
    let file: DeviceFile | undefined;
    try {
      file = await readJson<DeviceFile>(devices, name);
    } catch {
      unreadable++; // en cours d'arrivée : repris la fois suivante
      continue;
    }
    if (file?.format !== FORMAT || !Array.isArray(file.scores)) unreadable++;
    else if (file.version > VERSION) throw new Error('un autre appareil a une version plus récente de pianoApp : mettre celle-ci à jour');
    else peers.push({ ...file, id: name.replace(/\.json$/, '') });
  }
  const legacy = await readJson<LegacyFile>(root, LEGACY).catch(() => undefined);
  if (Array.isArray(legacy?.scores)) {
    peers.push({
      id: LEGACY,
      device: 'ancienne copie',
      savedAt: legacy.savedAt,
      scores: legacy.scores.map(({ folderFile, folderOriginal, ...entry }) => ({ entry, at: {}, history: [], file: folderFile, original: folderOriginal })),
      deleted: {},
      pupils: legacy.pupils?.list ?? [],
      deletedPupils: {},
      practice: { base: { ...legacy.pupils?.practice, [MAIN]: legacy.practice ?? {} }, own: {} },
    });
  }
  return { peers, unreadable };
}

async function syncFolder(root: FileSystemDirectoryHandle, { pull = false, choices }: SyncOptions): Promise<SyncReport | undefined> {
  const now = new Date().toISOString();
  const me = deviceId();
  const devices = await root.getDirectoryHandle(DEVICES_DIR, { create: true });
  const files = await root.getDirectoryHandle(SCORES_DIR, { create: true });
  const saved = await readJson<DeviceFile>(devices, `${me}.json`);
  const local = await listSavedScores();
  // Bibliothèque vide alors qu'elle avait été publiée : données perdues, pas des suppressions. Tout est repris du dossier.
  const lost = !local.length && !!saved?.scores.length;
  if (lost && !pull) return undefined;
  const own = lost ? undefined : saved;
  const report: SyncReport = { added: 0, updated: 0, deleted: 0, pending: 0, conflicts: [], devices: [], pupilGone: false };

  // 1. Ce qui a changé ici depuis la dernière publication.
  const published = new Map(own?.scores.map((record) => [record.entry.id, record]) ?? []);
  const records = new Map<string, ScoreRecord>();
  const deleted: Record<string, Tombstone> = { ...own?.deleted };
  for (const entry of local) {
    const record = stampRecord(entry, published.get(entry.id), now);
    if (deleted[entry.id]) {
      delete deleted[entry.id]; // supprimée puis restaurée
      record.at.back = now;
    }
    records.set(entry.id, record);
  }
  for (const [id, { entry }] of published) if (!records.has(id)) deleted[id] = { at: now, hash: entry.hash };
  const pupilsBefore = new Map(own?.pupils.map((pupil) => [pupil.id, pupil]) ?? []);
  const deletedPupils: Record<string, string> = { ...own?.deletedPupils };
  let pupils: SharedPupil[] = listPupils().map((pupil) => {
    const before = pupilsBefore.get(pupil.id);
    return { ...pupil, at: before && before.name !== pupil.name ? now : before?.at };
  });
  for (const id of pupilsBefore.keys()) if (id !== MAIN && !pupils.some((pupil) => pupil.id === id)) deletedPupils[id] = now;

  // 2. Ce que les autres ont publié.
  let peers: Peer[] = [];
  let unreadable = 0;
  const legacyPending = new Set<string>();
  if (pull) {
    ({ peers, unreadable } = await readPeers(root, devices, me));
    if (lost && saved) peers.push({ ...saved, id: me });
    report.devices = peers.filter(({ id }) => id !== LEGACY && id !== me).map(({ device, savedAt }) => ({ name: device, savedAt }));
    pupils = mergePupils(peers, pupils, deletedPupils);
    for (const { id } of listPupils()) {
      if (!deletedPupils[id]) continue;
      await forgetPupilScores(id);
      for (const { entry } of records.values()) delete entry.pupils?.[id];
      if (currentPupil === id) report.pupilGone = true;
      removePupil(id);
    }
    savePupils(pupils.map(({ id, name }) => ({ id, name })));
    const keepPupil = (id: string) => !deletedPupils[id];
    const renamed = new Map<string, string>();
    for (const peer of peers) await mergeScores(peer, records, deleted, keepPupil, { files, report, choices, renamed, legacyPending });
    sharePractice(peers.filter(({ id }) => id !== me), pupils, renamed);
  }

  // 3. Publication : partitions d'abord, fiches ensuite (un autre appareil peut les lire à tout moment).
  const present = await namesIn(files);
  const scores: FolderScore[] = [];
  for (const { entry, at, history } of records.values()) {
    const before = published.get(entry.id);
    const same = before && stampOf(before.entry) === stampOf(entry) ? before : undefined;
    let { file, original } = same ?? {};
    if (!file || !present.has(file)) {
      const data = await getFile(entry.id);
      if (data) {
        file = `${baseNameOf(entry)}-${stampOf(entry)}${await extensionOf(data)}`;
        if (!present.has(file)) await writeFile(files, file, data);
      }
    }
    if (!entry.corrected) original = undefined;
    else if (!original || !present.has(original)) {
      const data = await getOriginal(entry.id);
      if (data) {
        original = `${baseNameOf(entry)}-${(await hashOf(data)).slice(0, 8)}.original${await extensionOf(data)}`;
        if (!present.has(original)) await writeFile(files, original, data);
      }
    }
    scores.push({ entry, at, history, file, original });
  }
  const state = readPracticeState();
  const mine: DeviceFile = {
    format: FORMAT,
    version: VERSION,
    device: deviceName(),
    savedAt: now,
    scores,
    deleted,
    pupils,
    deletedPupils,
    practice: state
      ? { base: state.base, own: Object.fromEntries(pupils.map(({ id }) => [id, ownLog(loadLog(id), state, id)])) }
      : { base: Object.fromEntries(pupils.map(({ id }) => [id, loadLog(id)])), own: {} },
  };
  const textWithoutDate = (file: DeviceFile) => JSON.stringify({ ...file, savedAt: '' });
  if (!saved || textWithoutDate(saved) !== textWithoutDate(mine)) await writeFile(devices, `${me}.json`, JSON.stringify(mine));
  localStorage.setItem(LAST_SYNC_KEY, now);

  // 4. Ménage : versions publiées ici, remplacées, et dont aucun appareil ne parle plus.
  if (pull && !unreadable) {
    const legacy = peers.find(({ id }) => id === LEGACY);
    const legacyDone = legacy && !legacyPending.size;
    const namesOf = (list: FolderScore[]) => list.flatMap(({ file, original }) => [file, original]).filter((name) => name !== undefined);
    const used = new Set([...namesOf(scores), ...peers.filter((peer) => peer.id !== me && (peer !== legacy || !legacyDone)).flatMap((peer) => namesOf(peer.scores))]);
    if (legacyDone) await root.removeEntry(LEGACY).catch(() => undefined);
    for (const name of new Set([...namesOf(saved?.scores ?? []), ...(legacyDone ? namesOf(legacy.scores) : [])])) {
      if (!used.has(name)) await files.removeEntry(name).catch(() => undefined);
    }
  }
  return report;
}

interface MergeContext {
  files: FileSystemDirectoryHandle;
  report: SyncReport;
  choices?: Map<string, 'mine' | 'theirs'>;
  /** Identifiants remplacés : la même partition importée séparément sur deux appareils n'en garde qu'un. */
  renamed: Map<string, string>;
  legacyPending: Set<string>;
}

/** Reprend les partitions d'un autre appareil dans la bibliothèque ; `records` et `deleted` sont tenus à jour. */
async function mergeScores(
  peer: Peer,
  records: Map<string, ScoreRecord>,
  deleted: Record<string, Tombstone>,
  keepPupil: (id: string) => boolean,
  { files, report, choices, renamed, legacyPending }: MergeContext,
): Promise<void> {
  /** Partition et original lus dans le dossier ; undefined s'ils ne sont pas (entièrement) arrivés. */
  const load = async ({ entry, file, original }: FolderScore) => {
    try {
      const read = async (name: string) => {
        const source = await (await files.getFileHandle(name)).getFile();
        return new Blob([await source.arrayBuffer()], { type: 'application/vnd.recordare.musicxml+xml' });
      };
      if (!file) return undefined;
      const data = await read(file);
      if (!data.size || (entry.size && data.size !== entry.size)) return undefined;
      return { data, original: entry.corrected && original ? await read(original) : undefined };
    } catch {
      return undefined;
    }
  };
  const missing = (id: string) => {
    report.pending++;
    if (peer.id === LEGACY) legacyPending.add(id);
  };
  const remove = async (id: string) => {
    await writeSynced(id, () => undefined);
    records.delete(id);
    report.deleted++;
  };

  // Suppressions : sauf si la partition a servi ou changé ici depuis.
  for (const [id, tomb] of Object.entries(peer.deleted ?? {})) {
    const mine = records.get(id);
    if (mine && lastChange(mine) > tomb.at) continue;
    if (mine) await remove(id);
    if (!deleted[id] || deleted[id].at < tomb.at) deleted[id] = tomb;
    // Un exemple supprimé est rajouté à neuf par chaque appareil : reconnu à son contenu.
    for (const [other, record] of [...records]) {
      if (isSample(record.entry) && record.entry.hash === tomb.hash && lastChange(record) <= tomb.at) await remove(other);
    }
  }

  for (const theirs of peer.scores) {
    const { entry } = theirs;
    const tomb = deleted[entry.id] ?? (isSample(entry) ? Object.values(deleted).find(({ hash }) => hash === entry.hash) : undefined);
    if (tomb && !records.has(entry.id) && lastChange(theirs) <= tomb.at) continue;
    let mine = records.get(entry.id);
    if (!mine && entry.hash) {
      mine = [...records.values()].find((record) => record.entry.hash === entry.hash);
      if (mine) {
        const [kept, gone] = [mine.entry.id, entry.id].sort();
        renamed.set(gone, kept);
        if (gone === mine.entry.id) {
          const moved = await writeSynced(gone, (saved) => saved && { ...saved, id: kept });
          if (!moved) continue;
          renameInStorage(gone, kept);
          records.delete(gone);
          mine = { ...mine, entry: moved };
          records.set(kept, mine);
        }
      }
    }
    if (!mine) {
      const content = await load(theirs);
      if (!content) {
        missing(entry.id);
        continue;
      }
      const added = await writeSynced(entry.id, () => incomingEntry(entry, keepPupil), content);
      records.set(entry.id, { entry: added!, at: { ...theirs.at }, history: [...theirs.history] });
      delete deleted[entry.id];
      report.added++;
      continue;
    }
    const id = mine.entry.id;
    let choice: FileChoice = chooseFile(mine, theirs);
    if (choice === 'ask') choice = choices?.get(id) ?? 'ask';
    if (choice === 'ask') {
      report.conflicts.push({
        id,
        title: mine.entry.title,
        device: peer.device,
        mine: mine.entry.corrected ?? [],
        theirs: entry.corrected ?? [],
        mineAt: mine.at.file,
        theirsAt: theirs.at.file,
      });
    }
    const content = choice === 'theirs' ? await load(theirs) : undefined;
    if (choice === 'theirs' && !content) {
      missing(id);
      choice = 'ask'; // le reste de la fiche est repris, la partition attendra
    }
    const { at, history, apply, changed } = mergeRecords(mine, theirs, choice, keepPupil);
    let result = mine.entry;
    if (changed || content) {
      const written = await writeSynced(id, (saved) => saved && apply(saved), content);
      if (!written) continue;
      result = written;
      report.updated++;
    }
    records.set(id, { entry: result, at, history });
  }
}

/** Remplace un identifiant de partition dans ce que le navigateur garde à part (pratique, prises, routine…). */
function renameInStorage(from: string, to: string): void {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith('pianoApp.')) continue;
    const text = localStorage.getItem(key)!;
    if (text.includes(from)) localStorage.setItem(key, text.replaceAll(from, to));
  }
}

function mergePupils(peers: Peer[], mine: SharedPupil[], gone: Record<string, string>): SharedPupil[] {
  const pupils = new Map(mine.map((pupil) => [pupil.id, pupil]));
  for (const peer of peers) {
    for (const [id, at] of Object.entries(peer.deletedPupils ?? {})) if (id !== MAIN && at > (gone[id] ?? '')) gone[id] = at;
  }
  for (const peer of peers) {
    for (const pupil of peer.pupils ?? []) {
      const known = pupils.get(pupil.id);
      if (!known || (pupil.at ?? '') > (known.at ?? '') || (!known.at && known.name === DEFAULT_NAME)) pupils.set(pupil.id, pupil);
    }
  }
  for (const id of Object.keys(gone)) pupils.delete(id);
  return [...pupils.values()];
}

function readPracticeState(): PracticeState | undefined {
  try {
    return JSON.parse(localStorage.getItem(PRACTICE_KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

/** Additionne le temps de pratique des appareils, dans le journal de chaque élève. */
function sharePractice(peers: Peer[], pupils: Pupil[], renamed: Map<string, string>): void {
  const rename = (practice: SharedPractice): SharedPractice => {
    let text = JSON.stringify(practice ?? { base: {}, own: {} });
    for (const [from, to] of renamed) text = text.replaceAll(from, to);
    return JSON.parse(text) as SharedPractice;
  };
  const shown = Object.fromEntries(pupils.map(({ id }) => [id, loadLog(id)]));
  const merged = mergePractice(shown, readPracticeState(), Object.fromEntries(peers.map((peer) => [peer.id, rename(peer.practice)])));
  for (const [id, log] of Object.entries(merged.shown)) saveLog(log, id);
  localStorage.setItem(PRACTICE_KEY, JSON.stringify(merged.state));
}
