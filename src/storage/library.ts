import { MAIN, currentPupil } from './pupils';
import type { ConversionQuality, TimeSignature } from '../midi/midi-to-musicxml';
import { modelToMusicXml, type ScoreModel } from '../score/score-model';
import type { OutOfRangeNotes } from '../score/score-view';
import { request } from './idb';
import type { Difficulty, ScoreEntry, Shelf } from './score-entry';
import { errorText } from '../text';
import { fromBase64, toBase64 } from './base64';

/**
 * Bibliothèque de partitions, stockée dans le navigateur (IndexedDB) : fiches des partitions (titre, difficulté,
 * réglages, scores) d'un côté, fichiers MusicXML d'origine de l'autre, pour lister sans charger les fichiers.
 */

const DB_NAME = 'pianoApp';
const DB_VERSION = 1;
const SCORES = 'scores';
const FILES = 'files';

interface FileRecord {
  id: string;
  data: Blob;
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

/** Rangement du fichier d'avant corrections, à côté de celui de la partition : lu seulement au besoin. */
const originalId = (id: string) => `${id}:original`;

/** Fichier d'une partition corrigée tel qu'il était avant sa première correction. */
export const getOriginal = (id: string) => getFile(originalId(id));

/** Enregistre une partition corrigée ; son fichier d'avant est mis de côté à la première correction. */
export async function saveCorrection(id: string, data: Blob, corrected: number[]): Promise<void> {
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  const files = tx.objectStore(FILES);
  const entry = await request(tx.objectStore(SCORES).get(id) as IDBRequest<ScoreEntry | undefined>);
  if (entry) {
    if (!(await request(files.getKey(originalId(id))))) {
      const before = await request(files.get(id) as IDBRequest<FileRecord | undefined>);
      if (before) files.put({ id: originalId(id), data: before.data } satisfies FileRecord);
    }
    entry.corrected = corrected;
    entry.size = data.size;
    entry.fileStamp = newStamp();
    tx.objectStore(SCORES).put(entry);
    files.put({ id, data } satisfies FileRecord);
  }
  await finished(tx);
  if (entry) libraryChanged();
}

/** Remet le fichier d'avant corrections. */
export async function revertCorrection(id: string): Promise<void> {
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  const files = tx.objectStore(FILES);
  const entry = await request(tx.objectStore(SCORES).get(id) as IDBRequest<ScoreEntry | undefined>);
  const original = await request(files.get(originalId(id)) as IDBRequest<FileRecord | undefined>);
  if (entry && original) {
    entry.corrected = undefined;
    entry.size = original.data.size;
    entry.fileStamp = newStamp();
    tx.objectStore(SCORES).put(entry);
    files.put({ id, data: original.data } satisfies FileRecord);
    files.delete(originalId(id));
  }
  await finished(tx);
  if (entry && original) libraryChanged();
}

/** Fiche enregistrée (tous élèves) qui a cette empreinte. */
export async function findByHash(hash: string): Promise<ScoreEntry | undefined> {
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

export async function addScore(entry: ScoreEntry, data: Blob, original?: Blob): Promise<void> {
  entry.fileStamp ??= newStamp();
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  tx.objectStore(SCORES).put(entry);
  tx.objectStore(FILES).put({ id: entry.id, data } satisfies FileRecord);
  if (original) tx.objectStore(FILES).put({ id: originalId(entry.id), data: original } satisfies FileRecord);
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
  if (existing?.corrected) return viewOf(existing); // corrigé à la main : pas réécrit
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
  const { midiToMusicXml } = await import('../midi/midi-to-musicxml');
  const bytes = new Uint8Array(await fromBase64(entry.midiData).arrayBuffer());
  const time = options.time === null ? undefined : (options.time ?? entry.timeSignature);
  return midiToMusicXml(bytes, entry.fileName, { pickup: options.pickup ?? entry.pickup ?? 0, time });
}

/**
 * Change la levée ou la mesure d'une partition convertie depuis le MIDI : reconversion depuis le MIDI d'origine,
 * fichier remplacé, remarques, fiabilité et nombre de mesures mis à jour ; mesure du curseur et boucle oubliées (les
 * numéros changent). Le titre choisi par l'utilisateur est gardé. Une levée trop longue pour la nouvelle mesure est
 * remise à zéro. Les corrections faites à la main sont perdues (la page demande avant). `keepPlace` : les barres ne bougent pas, curseur et boucle sont gardés.
 */
export async function setMidiOptions(id: string, options: MidiOptions, keepPlace = false): Promise<ScoreEntry | undefined> {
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
    current.converter = CONVERTER_VERSION;
    current.measures = result.measures;
    current.corrected = undefined;
    tx.objectStore(FILES).delete(originalId(id));
    current.size = data.size;
    current.fileStamp = newStamp();
    for (const settings of keepPlace ? [] : allSettings(current)) {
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
  tx.objectStore(FILES).delete(originalId(id));
  await finished(tx);
  libraryChanged();
}

/**
 * Écriture venue d'un autre appareil (dossier partagé) : `change` reçoit la fiche enregistrée (tous élèves) et rend la
 * nouvelle, ou undefined pour supprimer la partition. Un nouvel identifiant déplace ses fichiers. `files` remplace la
 * partition et son original. Ne relance pas la recopie dans le dossier : c'est elle qui appelle.
 */
export async function writeSynced(
  id: string,
  change: (saved: ScoreEntry | undefined) => ScoreEntry | undefined,
  files?: { data: Blob; original?: Blob },
): Promise<ScoreEntry | undefined> {
  const tx = (await db()).transaction([SCORES, FILES], 'readwrite');
  const scores = tx.objectStore(SCORES);
  const store = tx.objectStore(FILES);
  const entry = change(await request(scores.get(id) as IDBRequest<ScoreEntry | undefined>));
  const target = entry?.id ?? id;
  if (!entry || target !== id) {
    for (const [from, to] of [[id, target], [originalId(id), originalId(target)]]) {
      const record = entry && (await request(store.get(from) as IDBRequest<FileRecord | undefined>));
      if (record) store.put({ id: to, data: record.data } satisfies FileRecord);
      store.delete(from);
    }
    scores.delete(id);
  }
  if (entry) scores.put(entry);
  if (entry && files) {
    store.put({ id: target, data: files.data } satisfies FileRecord);
    if (files.original) store.put({ id: originalId(target), data: files.original } satisfies FileRecord);
    else store.delete(originalId(target));
  }
  await finished(tx);
  return entry;
}

export async function hashOf(data: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await data.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Début de la remarque des conversions d'avant la lecture des triolets. */
const NO_TRIPLETS = 'Rythme arrondi à la double croche : triolets';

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

/** Remarque des conversions d'avant la version 4, quand le fichier ne donnait pas les mains. */
const MIDDLE_C_HANDS = 'séparées au do central';

/** Version de la conversion MIDI : à augmenter quand elle change, pour reprendre les partitions déjà converties. */
const CONVERTER_VERSION = 9; // 2 : triolets, tempo en vigueur à la première note ; 3 : changements de tempo ; 4 : mains ; 5 : clés ; 6 : altérations, rythme ternaire ; 7 : barres de croches ; 8 : notes plus rapides que la double croche, accords arpégés ; 9 : mains et durées plus proches de la partition d'origine

/** La partition enregistrée ne contient pas les mêmes notes que la nouvelle conversion (titre et en-tête mis à part). */
async function isRewritten(id: string, xml: string): Promise<boolean> {
  const file = await getFile(id);
  if (!file) return false;
  const measures = (text: string) => text.slice(text.indexOf('<measure'));
  return measures(await file.text()) !== measures(xml);
}

/**
 * Reprend une fois les partitions faites par une conversion plus ancienne (MIDI d'origine gardé) : récrites si le
 * tempo, ses changements, les triolets, les mains, les clés, les altérations, le rythme ternaire, les barres de croches, les notes rapides, les arpèges ou l'écriture (mains, durées) diffèrent. Scores, réglages et curseur sont gardés. Renvoie ce qui a été corrigé.
 */
export async function correctOldConversions(entries: ScoreEntry[]): Promise<string[]> {
  const corrected: string[] = [];
  for (const entry of entries) {
    if (entry.corrected) continue; // corrigée à la main : une reconversion effacerait les corrections
    if (!entry.midiData || (entry.converter ?? 1) >= CONVERTER_VERSION) continue;
    const result = await convertMidiEntry(entry);
    if (!result) continue;
    const old = entry.conversionNotes ?? [];
    const tempo = result.remarks.find((note) => note.startsWith('Tempo '));
    const changes = [
      result.triplets && old.some((note) => note.startsWith(NO_TRIPLETS)) ? 'triolets' : '',
      tempo && old.some((note) => note.startsWith('Tempo ')) && !old.includes(tempo) ? 'tempo' : '',
      (entry.converter ?? 1) < 3 && result.tempoChanges ? 'changements de tempo' : '',
      old.some((note) => note.includes(MIDDLE_C_HANDS)) ? 'mains' : '',
      (entry.converter ?? 1) < 5 && result.clefChanges ? 'clés' : '',
      (entry.converter ?? 1) < 6 && result.respelled ? 'altérations' : '',
      (entry.converter ?? 1) < 6 && result.compoundValues ? 'rythme ternaire' : '',
      (entry.converter ?? 1) < 7 && result.beams ? 'barres de croches' : '',
      (entry.converter ?? 1) < 8 && result.fastBeats ? 'notes rapides' : '',
      (entry.converter ?? 1) < 8 && result.rolledChords ? 'accords arpégés' : '',
      (entry.converter ?? 1) < 9 && (await isRewritten(entry.id, result.xml)) ? 'mains et durées' : '',
    ].filter(Boolean);
    if (changes.length) {
      await setMidiOptions(entry.id, {}, true);
      corrected.push(`${entry.title} (${changes.join(', ')})`);
    } else {
      const rhythm = result.remarks.find((note) => note.startsWith('Rythme'))!;
      await updateScore(entry.id, (saved) => {
        saved.conversionNotes = saved.conversionNotes?.map((note) => (note.startsWith(NO_TRIPLETS) ? rhythm : note));
        saved.converter = CONVERTER_VERSION;
      });
    }
  }
  return corrected;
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
    const { midiToMusicXml } = await import('../midi/midi-to-musicxml');
    try {
      const result = midiToMusicXml(await file.arrayBuffer(), file.name);
      data = new Blob([result.xml], { type: 'application/vnd.recordare.musicxml+xml' });
      conversion = result;
      midiData = await toBase64(file);
    } catch (error) {
      return { status: 'error', message: errorText(error) };
    }
  }
  // OSMD n'est chargé qu'au premier import : l'écran Bibliothèque s'ouvre plus vite.
  const { readScoreInfo } = await import('../score/score-view');
  let info;
  try {
    info = await readScoreInfo(data, file.name);
  } catch (error) {
    return { status: 'error', message: errorText(error) };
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
    converter: midiData ? CONVERTER_VERSION : undefined,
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
