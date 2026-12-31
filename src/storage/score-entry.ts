import type { SessionPlan } from '../exercise/session-plan';
import type { ConversionQuality, TimeSignature } from '../midi/midi-to-musicxml';
import type { MyHands } from '../score/player';
import type { ScoreModel } from '../score/score-model';
import type { StudyState } from '../exercise/study-path';

/** Fiche d'une partition de la bibliothèque : types, libellés et calculs sans stockage. */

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
  /** Tempo constant : les changements de tempo de la partition ne sont pas suivis. */
  steadyTempo?: boolean;
  myHands?: MyHands;
  /** Parcours d'étude en cours sur un passage (repris à la réouverture). */
  study?: StudyState;
  /** Dernière séance préparée (« Préparer »), reproposée telle quelle. */
  plan?: SessionPlan;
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

export const SHELF_LABELS: Record<Shelf, string> = { morceaux: 'Morceaux', exercices: 'Exercices' };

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
  /** Avis, pour trier les partitions à garder : aimée (cœur plein), `false` écartée (cœur barré), absent sans avis ; commun à tous les élèves. */
  liked?: boolean;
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
  /** Conversion MIDI : version de la conversion qui a fait la partition (absente : la première). */
  converter?: number;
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
  /** Corrigée dans l'app (écran Corriger) : rangs des mesures touchées ; le fichier d'avant est gardé à part (`getOriginal`). */
  corrected?: number[];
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

/** Meilleur score d'un exercice (mode attente par défaut). */
export function bestAccuracy(entry: ScoreEntry, mode: ExerciseMode = 'attente'): number | undefined {
  const results = entry.results.filter((result) => (result.mode ?? 'attente') === mode);
  return results.length ? Math.max(...results.map((result) => result.accuracy)) : undefined;
}

/** « ★★★☆☆ ». */
export function stars(difficulty: Difficulty): string {
  return '★'.repeat(difficulty) + '☆'.repeat(5 - difficulty);
}
