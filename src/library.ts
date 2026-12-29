import { importLog, loadLog, type PracticeLog } from './practice-log';
import type { StudyState } from './study-path';
import type { MyHands } from './player';
import { MAIN, currentPupil, listPupils, mergePupils, type Pupil } from './pupils';
import type { ConversionQuality, TimeSignature } from './midi-to-musicxml';
import { modelToMusicXml, type ScoreModel } from './score-model';
import type { OutOfRangeNotes } from './score-view';

/**
 * Bibliothèque de partitions, stockée dans le navigateur (IndexedDB) : fiches des partitions (titre, difficulté,
 * réglages, scores) d'un côté, fichiers MusicXML d'origine de l'autre, pour lister sans charger les fichiers.
 */

const DB_NAME = 'pianoApp';
const DB_VERSION = 1;
const SCORES = 'scores';
const FILES = 'files';

/** Difficulté choisie par l'utilisateur, de 1 (très facile) à 5 (très difficile). */
export type Difficulty = 1 | 2 | 3 | 4 | 5;
export const DIFFICULTIES: Difficulty[] = [1, 2, 3, 4, 5];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  1: 'très facile',
  2: 'facile',
  3: 'moyen',
  4: 'difficile',
  5: 'très difficile',
};

/** Réglages retrouvés à la réouverture d'une partition. */
export interface ScoreSettings {
  /** Mesure du curseur (absente : début de la partition). */
  measure?: number;
  zoom?: number;
  loop?: { from: number; to: number };
  /** Tempo en pourcentage du tempo de la partition. */
  tempo?: number;
  myHands?: MyHands;
  /** Parcours d'étude en cours sur un passage (repris à la réouverture). */
  study?: StudyState;
}

/** Exercice d'où vient un score : mode attente (par défaut, scores plus anciens compris) ou « en mesure ». */
export type ExerciseMode = 'attente' | 'mesure';

/** Résultat d'un passage complet (fenêtre de fin de morceau). */
export interface ScoreResult {
  /** Date et heure ISO. */
  date: string;
  /** Mode attente : justes du premier coup ; en mesure : notes justes (à temps ou non) sur notes attendues + fausses. */
  accuracy: number;
  notes: number;
  wrongs: number;
  durationMs: number;
  mode?: ExerciseMode;
  /** En mesure : part des notes justes jouées à temps, en %. */
  onTimePercent?: number;
  /** En mesure : tempo du passage en noires par minute, le plus lent s'il a changé en route (parcours par niveaux). */
  bpm?: number;
  /** En mesure : mains jouées par l'utilisateur (une seule dès que l'autre a été laissée à l'app). */
  hands?: MyHands;
  /** Part des notes jouées à la force de la nuance écrite, en % (partition avec nuances, jugement actif). */
  dynamics?: number;
  /** Erreurs par mesure (fausses notes ; en mesure, aussi les notes manquées ou hors temps), pour les points faibles. */
  measures?: { measure: number; errors: number }[];
}

/** Passage à retravailler : les mesures les plus ratées des derniers passages enregistrés. */
export interface WeakSpot {
  from: number;
  to: number;
  errors: number;
  /** Nombre de passages enregistrés pris en compte. */
  runs: number;
}

/**
 * Points faibles d'une partition : erreurs par mesure cumulées sur les `lastRuns` derniers passages complets (tous
 * exercices), puis la mesure la plus ratée, élargie à ses voisines ratées elles aussi (3 mesures au plus).
 */
export function weakSpot(results: ScoreResult[], lastRuns = 5): WeakSpot | undefined {
  const recent = results.filter((result) => result.measures).slice(-lastRuns);
  const errors = new Map<number, number>();
  for (const result of recent) {
    for (const { measure, errors: count } of result.measures!) errors.set(measure, (errors.get(measure) ?? 0) + count);
  }
  if (errors.size === 0) return undefined;
  const [worst] = [...errors].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  let from = worst;
  let to = worst;
  // Élargit d'une mesure à la fois du côté de la voisine la plus ratée, tant qu'elle a des erreurs.
  while (to - from < 2) {
    const before = errors.get(from - 1) ?? 0;
    const after = errors.get(to + 1) ?? 0;
    if (before === 0 && after === 0) break;
    if (after >= before) to++;
    else from--;
  }
  let total = 0;
  for (let measure = from; measure <= to; measure++) total += errors.get(measure) ?? 0;
  return { from, to, errors: total, runs: recent.length };
}

/** Genres proposés (la saisie reste libre : un autre genre peut être tapé). */
export const GENRES = ['Film', 'Jeu vidéo', 'Animation', 'Série', 'Classique', 'Pop / variété', 'Jazz', 'Traditionnel', 'Autre'];

/** Les deux bibliothèques de l'accueil : vrais morceaux, ou exercices académiques (gammes, études, démonstrations). */
export type Shelf = 'morceaux' | 'exercices';

/** Exemples fournis avec l'app, rangés dans les exercices. */
const SAMPLE_EXERCISES = new Set(['exercice-do-majeur.musicxml', 'demonstration-notation.musicxml']);

/**
 * Bibliothèque d'une partition : celle choisie (`shelf`), sinon déduite pour les fiches d'avant ce choix : gammes
 * générées, partitions étiquetées « exercice » et exemples fournis vont dans les exercices, le reste dans les morceaux.
 */
export function shelfOf(entry: ScoreEntry): Shelf {
  if (entry.shelf) return entry.shelf;
  const exercise =
    entry.hash.startsWith('exercice:') || !!entry.tags?.includes('exercice') || SAMPLE_EXERCISES.has(entry.fileName);
  return exercise ? 'exercices' : 'morceaux';
}

export interface ScoreEntry {
  id: string;
  /** Bibliothèque où la ranger (absente : déduite par `shelfOf`). */
  shelf?: Shelf;
  title: string;
  composer: string;
  difficulty?: Difficulty;
  /** Genre : film, jeu vidéo, animation… (texte libre, `GENRES` proposés). */
  genre?: string;
  /** Œuvre d'où vient le morceau : titre du film, du jeu, de la série… */
  work?: string;
  /** Arrangeur (version pour piano), distinct du compositeur de la musique d'origine. */
  arranger?: string;
  /** Étiquettes libres : « medley », « à apprendre »… */
  tags?: string[];
  /** Nom du fichier importé (son extension dit s'il est compressé : .mxl). */
  fileName: string;
  /**
   * Origine du fichier : MusicXML (par défaut), MIDI converti par l'app (partition devinée), ou saisie au piano
   * (le fichier est alors tiré de `model` à chaque modification).
   */
  source?: 'musicxml' | 'midi' | 'saisie';
  /** Saisie au piano : la partition modifiable, d'où le MusicXML est tiré. */
  model?: ScoreModel;
  /** Conversion MIDI : ce qui a été lu, deviné ou perdu (montré à l'import et dans « Modifier »). */
  conversionNotes?: string[];
  /** Conversion MIDI : le fichier MIDI d'origine, en base64 (pour reconvertir, avec une autre levée par exemple). */
  midiData?: string;
  /** Conversion MIDI : levée réglée à la main, en doubles croches (0 ou absent : pas de levée). */
  pickup?: number;
  /** Conversion MIDI : mesure choisie à la main (absente : celle du fichier, sinon 4/4). */
  timeSignature?: TimeSignature;
  /** Conversion MIDI : fiabilité calculée (défauts mesurés), recalculée à chaque reconversion. */
  quality?: ConversionQuality;
  /** État posé à la main, prioritaire sur la fiabilité calculée : relue (et corrigée), ou à relire. */
  review?: 'relue' | 'a-relire';
  size: number;
  /** Change à chaque réécriture du fichier de la partition : dit au dossier de l'appareil quels fichiers recopier. */
  fileStamp?: string;
  /** Empreinte SHA-256 du fichier importé (le MIDI d'origine pour une conversion), pour refuser les doublons exacts. */
  hash: string;
  measures: number;
  addedAt: string;
  openedAt?: string;
  settings: ScoreSettings;
  results: ScoreResult[];
  /**
   * Progression des autres élèves, par identifiant ; celle du premier est dans `settings`, `results` et `openedAt`. Hors
   * de ce module, ces trois champs sont toujours ceux de l'élève de la page (`viewOf`).
   */
  pupils?: Record<string, PupilProgress>;
}

/** Ce qu'une fiche garde pour chaque élève. */
export type PupilProgress = Pick<ScoreEntry, 'settings' | 'results' | 'openedAt'>;

interface FileRecord {
  id: string;
  data: Blob;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction annulée'));
  });
}

let database: Promise<IDBDatabase> | undefined;

function db(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const scores = open.result.createObjectStore(SCORES, { keyPath: 'id' });
      scores.createIndex('hash', 'hash');
      open.result.createObjectStore(FILES, { keyPath: 'id' });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return database;
}

/** Fiche enregistrée, vue par l'élève de la page : ses réglages, ses scores, sa dernière ouverture. */
function viewOf(saved: ScoreEntry): ScoreEntry {
  if (currentPupil === MAIN) return saved;
  const { settings = {}, results = [], openedAt } = saved.pupils?.[currentPupil] ?? {};
  return { ...saved, settings, results, openedAt };
}

/** Fiche à enregistrer après modification de sa vue : la progression de l'élève à sa place, celle du premier intacte. */
function savedFrom(view: ScoreEntry, saved: ScoreEntry): ScoreEntry {
  if (currentPupil === MAIN) return view;
  const { settings, results, openedAt } = view;
  return {
    ...view,
    settings: saved.settings,
    results: saved.results,
    openedAt: saved.openedAt,
    pupils: { ...saved.pupils, [currentPupil]: { settings, results, openedAt } },
  };
}

/** Réglages d'une fiche enregistrée, chez tous les élèves. */
const allSettings = (saved: ScoreEntry) => [saved.settings, ...Object.values(saved.pupils ?? {}).map(({ settings }) => settings)];

export async function listScores(): Promise<ScoreEntry[]> {
  return (await listSavedScores()).map(viewOf);
}

/** Fiches telles qu'enregistrées, avec la progression de tous les élèves (sauvegarde, dossier de l'appareil). */
export async function listSavedScores(): Promise<ScoreEntry[]> {
  const tx = (await db()).transaction(SCORES);
  return request(tx.objectStore(SCORES).getAll() as IDBRequest<ScoreEntry[]>);
}

export async function getScore(id: string): Promise<ScoreEntry | undefined> {
  const tx = (await db()).transaction(SCORES);
  const saved = await request(tx.objectStore(SCORES).get(id) as IDBRequest<ScoreEntry | undefined>);
  return saved && viewOf(saved);
}

export async function getFile(id: string): Promise<Blob | undefined> {
  const tx = (await db()).transaction(FILES);
  const record = await request(tx.objectStore(FILES).get(id) as IDBRequest<FileRecord | undefined>);
  return record?.data;
}

/** Fiche enregistrée (tous élèves) qui a cette empreinte. */
async function findByHash(hash: string): Promise<ScoreEntry | undefined> {
  const tx = (await db()).transaction(SCORES);
  return request(tx.objectStore(SCORES).index('hash').get(hash) as IDBRequest<ScoreEntry | undefined>);
}

const newStamp = () => crypto.randomUUID().slice(0, 8);

/**
 * Après chaque modification de la bibliothèque : recopie différée dans le dossier de l'appareil, s'il est relié
 * (module chargé à la demande, sans effet sinon).
 */
export function libraryChanged(): void {
  void import('./device-folder').then((folder) => folder.scheduleSync()).catch(() => undefined);
}

async function addScore(entry: ScoreEntry, data: Blob): Promise<void> {
  entry.fileStamp ??= newStamp();
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  tx.objectStore(SCORES).put(entry);
  tx.objectStore(FILES).put({ id: entry.id, data } satisfies FileRecord);
  await finished(tx);
  libraryChanged();
}

/** Modifie une fiche dans une seule transaction (lecture puis écriture) ; renvoie la fiche modifiée. */
export async function updateScore(id: string, change: (entry: ScoreEntry) => void): Promise<ScoreEntry | undefined> {
  const tx = (await db()).transaction(SCORES, 'readwrite');
  const store = tx.objectStore(SCORES);
  const saved = await request(store.get(id) as IDBRequest<ScoreEntry | undefined>);
  const entry = saved && viewOf(saved);
  if (saved && entry) {
    change(entry);
    store.put(savedFrom(entry, saved));
  }
  await finished(tx);
  if (entry) libraryChanged();
  return entry;
}

/** Crée une partition vide à saisir au piano ; renvoie sa fiche. */
export async function createScore(
  info: { title: string; composer: string },
  model: ScoreModel,
  shelf?: Shelf,
): Promise<ScoreEntry> {
  const id = crypto.randomUUID();
  const { xml, measures } = modelToMusicXml(model, info);
  const data = new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' });
  const entry: ScoreEntry = {
    id,
    title: info.title,
    composer: info.composer,
    shelf,
    fileName: `${info.title}.musicxml`,
    source: 'saisie',
    model,
    size: data.size,
    // Pas de doublon possible : empreinte propre à la partition, stable malgré les modifications.
    hash: `saisie:${id}`,
    measures,
    addedAt: new Date().toISOString(),
    settings: {},
    results: [],
  };
  await addScore(entry, data);
  return entry;
}

/** Fiche d'un exercice généré, à sa création (ensuite, « Modifier » fait foi). Par défaut : gamme ou arpège très facile. */
export interface ExerciseInfo {
  difficulty?: Difficulty;
  work?: string;
  composer?: string;
}

/**
 * Enregistre un exercice généré (gamme, arpège) : une fiche par configuration (`key`), réécrite si elle existe déjà,
 * avec ses réglages et ses scores ; rangée dans l'œuvre « Gammes et arpèges ».
 */
export async function saveExerciseScore(key: string, title: string, xml: string, measures: number, info: ExerciseInfo = {}): Promise<ScoreEntry> {
  const hash = `exercice:${key}`;
  const data = new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' });
  const existing = await findByHash(hash);
  const entry: ScoreEntry = existing
    ? { ...existing, title, size: data.size, measures, fileStamp: newStamp() }
    : {
        id: crypto.randomUUID(),
        title,
        composer: info.composer ?? '',
        difficulty: info.difficulty ?? 1,
        shelf: 'exercices',
        work: info.work ?? 'Gammes et arpèges',
        tags: ['exercice'],
        fileName: `${title}.musicxml`,
        source: 'musicxml',
        size: data.size,
        hash,
        measures,
        addedAt: new Date().toISOString(),
        settings: {},
        results: [],
      };
  await addScore(entry, data);
  return viewOf(entry);
}

/**
 * Enregistre une partition saisie : son modèle, et le MusicXML qui en est tiré (titre et compositeur de la fiche).
 * Les réglages gardés hors de la partition (boucle, mesure) sont remis dans ses bornes.
 */
export async function saveScoreModel(id: string, model?: ScoreModel): Promise<ScoreEntry | undefined> {
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  const scores = tx.objectStore(SCORES);
  const entry = await request(scores.get(id) as IDBRequest<ScoreEntry | undefined>);
  if (entry && (model ?? entry.model)) {
    entry.model = model ?? entry.model;
    const { xml, measures } = modelToMusicXml(entry.model!, entry);
    const data = new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml' });
    entry.measures = measures;
    entry.size = data.size;
    entry.fileStamp = newStamp();
    for (const settings of allSettings(entry)) {
      if (settings.loop && settings.loop.to > measures) settings.loop = undefined;
      if (settings.measure && settings.measure > measures) settings.measure = undefined;
    }
    scores.put(entry);
    tx.objectStore(FILES).put({ id, data } satisfies FileRecord);
  }
  await finished(tx);
  if (entry) libraryChanged();
  return entry && viewOf(entry);
}

/** Réglages d'une reconversion MIDI : levée et mesure (null : revenir à celle du fichier). */
export interface MidiOptions {
  pickup?: number;
  time?: TimeSignature | null;
}

/**
 * Conversion MIDI d'une fiche avec ses réglages, ou ceux donnés (sans rien enregistrer) ; undefined sans MIDI
 * d'origine gardé.
 */
export async function convertMidiEntry(entry: ScoreEntry, options: MidiOptions = {}) {
  if (!entry.midiData) return undefined;
  const { midiToMusicXml } = await import('./midi-to-musicxml');
  const bytes = new Uint8Array(await fromBase64(entry.midiData).arrayBuffer());
  const time = options.time === null ? undefined : (options.time ?? entry.timeSignature);
  return midiToMusicXml(bytes, entry.fileName, { pickup: options.pickup ?? entry.pickup ?? 0, time });
}

/**
 * Change la levée ou la mesure d'une partition convertie depuis le MIDI : reconversion depuis le MIDI d'origine,
 * fichier remplacé, remarques, fiabilité et nombre de mesures mis à jour ; mesure du curseur et boucle oubliées (les
 * numéros changent). Le titre choisi par l'utilisateur est gardé. Une levée trop longue pour la nouvelle mesure est
 * remise à zéro.
 */
export async function setMidiOptions(id: string, options: MidiOptions): Promise<ScoreEntry | undefined> {
  const entry = await getScore(id);
  let result = entry && (await convertMidiEntry(entry, options));
  let pickup = options.pickup ?? entry?.pickup ?? 0;
  if (entry && result && pickup >= result.measureUnits) {
    pickup = 0;
    result = await convertMidiEntry(entry, { ...options, pickup });
  }
  if (!entry || !result) return entry;
  const data = new Blob([result.xml], { type: 'application/vnd.recordare.musicxml+xml' });
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  const scores = tx.objectStore(SCORES);
  const current = await request(scores.get(id) as IDBRequest<ScoreEntry | undefined>);
  if (current) {
    current.pickup = pickup || undefined;
    if (options.time !== undefined) current.timeSignature = options.time ?? undefined;
    current.conversionNotes = result.remarks;
    current.quality = result.quality;
    current.measures = result.measures;
    current.size = data.size;
    current.fileStamp = newStamp();
    for (const settings of allSettings(current)) {
      settings.loop = undefined;
      settings.measure = undefined;
    }
    scores.put(current);
    tx.objectStore(FILES).put({ id, data } satisfies FileRecord);
  }
  await finished(tx);
  if (current) libraryChanged();
  return current && viewOf(current);
}

/** Modifie plusieurs fiches dans une seule transaction (regroupement : genre d'une œuvre entière, par exemple). */
export async function updateScores(ids: string[], change: (entry: ScoreEntry) => void): Promise<number> {
  const tx = (await db()).transaction(SCORES, 'readwrite');
  const store = tx.objectStore(SCORES);
  let count = 0;
  for (const id of ids) {
    const saved = await request(store.get(id) as IDBRequest<ScoreEntry | undefined>);
    if (!saved) continue;
    const entry = viewOf(saved);
    change(entry);
    store.put(savedFrom(entry, saved));
    count++;
  }
  await finished(tx);
  if (count) libraryChanged();
  return count;
}

/** Oublie la progression d'un élève supprimé dans toutes les fiches. */
export async function forgetPupilScores(pupil: string): Promise<void> {
  const tx = (await db()).transaction(SCORES, 'readwrite');
  const store = tx.objectStore(SCORES);
  for (const saved of await request(store.getAll() as IDBRequest<ScoreEntry[]>)) {
    if (!saved.pupils?.[pupil]) continue;
    delete saved.pupils[pupil];
    store.put(saved);
  }
  await finished(tx);
  libraryChanged();
}

export async function deleteScore(id: string): Promise<void> {
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  tx.objectStore(SCORES).delete(id);
  tx.objectStore(FILES).delete(id);
  await finished(tx);
  libraryChanged();
}

async function hashOf(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Calcule la fiabilité des partitions converties avant son arrivée (MIDI d'origine gardé) ; renvoie le nombre de
 * fiches complétées.
 */
export async function rateOldConversions(entries: ScoreEntry[]): Promise<number> {
  let count = 0;
  for (const entry of entries) {
    if (entry.source !== 'midi' || entry.quality || !entry.midiData) continue;
    const result = await convertMidiEntry(entry);
    if (!result) continue;
    await updateScore(entry.id, (saved) => (saved.quality = result.quality));
    count++;
  }
  return count;
}

/** Meilleur score d'un exercice (mode attente par défaut). */
export function bestAccuracy(entry: ScoreEntry, mode: ExerciseMode = 'attente'): number | undefined {
  const results = entry.results.filter((result) => (result.mode ?? 'attente') === mode);
  return results.length ? Math.max(...results.map((result) => result.accuracy)) : undefined;
}

export type ImportResult =
  | { status: 'added'; entry: ScoreEntry; outOfRange?: OutOfRangeNotes }
  | { status: 'duplicate'; entry: ScoreEntry }
  | { status: 'error'; message: string };

/** Extensions acceptées à l'import d'une partition : MusicXML, puis MIDI (converti). */
export const MUSICXML_EXTENSIONS = ['.musicxml', '.xml', '.mxl'];
export const MIDI_EXTENSIONS = ['.mid', '.midi'];
export const SCORE_EXTENSIONS = [...MUSICXML_EXTENSIONS, ...MIDI_EXTENSIONS];

const hasExtension = (name: string, extensions: string[]) =>
  extensions.some((extension) => name.toLowerCase().endsWith(extension));

export function isScoreFile(name: string): boolean {
  return hasExtension(name, SCORE_EXTENSIONS);
}

/**
 * Œuvre et titre devinés d'un nom de fichier de la forme « Œuvre - Titre » (« Final Fantasy VII - Aeris' Theme ») ;
 * sans tiret entouré d'espaces, rien n'est deviné.
 */
export function splitFileName(fileName: string): { work: string; title: string } | undefined {
  const base = fileName.replace(/\.[^.]+$/, '').trim();
  const at = base.indexOf(' - ');
  if (at <= 0) return undefined;
  const work = base.slice(0, at).trim();
  const title = base.slice(at + 3).trim();
  return work && title ? { work, title } : undefined;
}

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Ajoute une partition à la bibliothèque : refusée si le même fichier y est déjà, ou si OSMD ne sait pas la lire
 * (vérifié tout de suite plutôt qu'à l'ouverture). Titre et compositeur lus dans le fichier. Un fichier MIDI est
 * d'abord converti en MusicXML, c'est cette partition qui est gardée (avec les remarques de la conversion).
 */
export async function importScore(file: File, difficulty?: Difficulty, shelf?: Shelf): Promise<ImportResult> {
  if (!isScoreFile(file.name)) {
    return { status: 'error', message: `format non reconnu (${SCORE_EXTENSIONS.join(', ')} attendu)` };
  }
  const hash = await hashOf(file);
  const existing = await findByHash(hash);
  if (existing) return { status: 'duplicate', entry: viewOf(existing) };

  let data: Blob = file;
  let conversion: { title: string; remarks: string[]; quality: ConversionQuality } | undefined;
  let midiData: string | undefined;
  if (hasExtension(file.name, MIDI_EXTENSIONS)) {
    const { midiToMusicXml } = await import('./midi-to-musicxml');
    try {
      const result = midiToMusicXml(await file.arrayBuffer(), file.name);
      data = new Blob([result.xml], { type: 'application/vnd.recordare.musicxml+xml' });
      conversion = result;
      midiData = await toBase64(file);
    } catch (error) {
      return { status: 'error', message: errorMessage(error) };
    }
  }
  // OSMD n'est chargé qu'au premier import : l'écran Bibliothèque s'ouvre plus vite.
  const { readScoreInfo } = await import('./score-view');
  let info;
  try {
    info = await readScoreInfo(data, file.name);
  } catch (error) {
    return { status: 'error', message: errorMessage(error) };
  }
  // Titre tiré du nom du fichier « Œuvre - Titre » : l'œuvre va dans sa colonne, le titre garde la seconde partie.
  let title = conversion?.title ?? info.title;
  const fromName = splitFileName(file.name);
  const baseName = file.name.replace(/\.[^.]+$/, '').trim();
  let work: string | undefined;
  if (fromName && (title.trim() === baseName || title.trim() === fromName.title)) {
    work = fromName.work;
    title = fromName.title;
  } else if (fromName && hasExtension(file.name, MIDI_EXTENSIONS)) {
    // MIDI : le titre vient d'un nom de piste (« Descendant of the Shinobi »), l'œuvre reste celle du nom du fichier.
    work = fromName.work;
  }
  // Notes hors des 88 touches : signalées à l'import (et dans les remarques d'une conversion MIDI), ignorées au jeu.
  const remarks = conversion?.remarks ? [...conversion.remarks] : undefined;
  if (remarks && info.outOfRange) remarks.push(outOfRangeText(info.outOfRange));
  const entry: ScoreEntry = {
    id: crypto.randomUUID(),
    title,
    composer: info.composer,
    difficulty,
    shelf,
    work,
    fileName: file.name,
    source: conversion ? 'midi' : 'musicxml',
    conversionNotes: remarks,
    quality: conversion?.quality,
    midiData,
    size: data.size,
    hash,
    measures: info.measures,
    addedAt: new Date().toISOString(),
    settings: {},
    results: [],
  };
  await addScore(entry, data);
  return { status: 'added', entry, outOfRange: info.outOfRange };
}

/** Phrase qui décrit les notes hors des 88 touches d'une partition : nombre et mesures (les 5 premières). */
export function outOfRangeText({ count, measures }: OutOfRangeNotes): string {
  const shown = measures.slice(0, 5).join(', ') + (measures.length > 5 ? '…' : '');
  return `${count} note${count > 1 ? 's' : ''} hors des 88 touches (plus grave que la0 ou plus aiguë que do8, ${measures.length > 1 ? 'mesures' : 'mesure'} ${shown}), ignorée${count > 1 ? 's' : ''} au jeu`;
}

/** Demande à Chrome de ne pas effacer la bibliothèque quand la place manque ; renvoie vrai si c'est acquis. */
export async function protectStorage(): Promise<boolean> {
  if (!navigator.storage?.persist) return false;
  return (await navigator.storage.persisted()) || navigator.storage.persist();
}

export async function storageUsage(): Promise<{ used: number; persisted: boolean } | undefined> {
  if (!navigator.storage?.estimate) return undefined;
  const [{ usage }, persisted] = await Promise.all([navigator.storage.estimate(), navigator.storage.persisted()]);
  return { used: usage ?? 0, persisted };
}

// Sauvegarde : un fichier JSON avec les fiches et les fichiers (en base64).

const BACKUP_FORMAT = 'pianoApp-bibliotheque';
const BACKUP_VERSION = 1;

interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  scores: (ScoreEntry & { file: string })[];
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

async function toBase64(data: Blob): Promise<string> {
  const bytes = new Uint8Array(await data.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text: string): Blob {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes]);
}

/** Toute la bibliothèque dans un fichier JSON : partitions, difficultés, réglages et scores. */
export async function exportLibrary(): Promise<{ blob: Blob; count: number }> {
  const entries = await listSavedScores();
  const scores: Backup['scores'] = [];
  for (const entry of entries) {
    const data = await getFile(entry.id);
    if (data) scores.push({ ...entry, file: await toBase64(data) });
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
  for (const { file: encoded, ...saved } of backup.scores) {
    await mergeSaved(saved, async () => fromBase64(encoded), result);
  }
  return result;
}

type MergeResult = { added: number; skipped: number; errors: number };

/**
 * Ajoute une fiche sauvegardée (sauvegarde JSON ou dossier de l'appareil) si sa partition n'est pas déjà là (même
 * empreinte) ; elle garde son identifiant s'il est libre, avec ses réglages et ses scores.
 */
async function mergeSaved(saved: Partial<ScoreEntry>, load: () => Promise<Blob | undefined>, result: MergeResult): Promise<void> {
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
    await addScore(entry, data);
    result.added++;
  } catch {
    result.errors++;
  }
}

/** Fusionne les fiches lues dans le dossier de l'appareil (chacune avec de quoi lire son fichier). */
export async function mergeFromFolder(
  items: { entry: Partial<ScoreEntry>; load: () => Promise<Blob | undefined> }[],
): Promise<MergeResult> {
  const result = { added: 0, skipped: 0, errors: 0 };
  for (const item of items) await mergeSaved(item.entry, item.load, result);
  return result;
}
