import { hanonKey, hanonMusicXml, hanonTitle } from './hanon';
import {
  scaleKey,
  scaleMusicXml,
  scaleTitle,
  type ScaleHands,
  type ScaleKind,
  type ScaleOptions,
  type ScaleRhythm,
} from './scales';
import { DEFAULT_LADDER } from '../exercise/tempo-ladder';
import type { Difficulty, ExerciseMode, ScoreEntry, ScoreResult } from '../storage/score-entry';

/**
 * Parcours par niveaux de l'onglet Exercices : une suite d'exercices du plus facile au plus difficile, et où en est
 * chacun d'après les scores enregistrés. Sans affichage. Rien n'est verrouillé : le parcours conseille la suite.
 */

/** Justesse demandée pour acquérir un exercice, en % (la même que pour la montée de tempo). */
export const COURSE_SUCCESS = DEFAULT_LADDER.success;

export interface CourseStep {
  title: string;
  /** Précisions : mains, étendue, rythme. */
  detail: string;
  /** Tempo visé, en noires par minute. */
  bpm: number;
  /** Mains écrites : à deux mains, les deux doivent être jouées pour acquérir l'exercice. */
  hands: ScaleHands;
  /** Exercice généré par l'app, ou partition fournie avec elle. */
  source:
    | {
        kind: 'generated';
        /** Clé de la fiche (`saveExerciseScore`). */
        key: string;
        build: () => { xml: string; title: string; measures: number };
        work?: string;
        composer?: string;
      }
    | {
        kind: 'sample';
        file: string;
        work?: string;
        /** Tempo écrit s'il est plus vif que le tempo visé : la pièce s'ouvre alors ralentie, au tempo visé. */
        writtenBpm?: number;
      };
}

export interface CourseLevel {
  difficulty: Difficulty;
  goal: string;
  steps: CourseStep[];
}

const HANDS_TEXT: Record<ScaleHands, string> = { right: 'main droite', left: 'main gauche', both: 'deux mains' };

function scale(kind: ScaleKind, tonic: string, hands: ScaleHands, octaves: 1 | 2, rhythm: ScaleRhythm, bpm: number): CourseStep {
  const options: ScaleOptions = { kind, tonic, hands, octaves, rhythm, bpm, fingering: true };
  return {
    title: scaleTitle(kind, tonic),
    detail: `${HANDS_TEXT[hands]}, ${octaves} octave${octaves > 1 ? 's' : ''}, ${rhythm === 'eighth' ? 'croches' : 'noires'}`,
    bpm,
    hands,
    source: { kind: 'generated', key: scaleKey(options), build: () => scaleMusicXml(options) },
  };
}

function hanon(number: number, bpm: number): CourseStep {
  return {
    title: hanonTitle(number),
    detail: 'deux mains, 2 octaves, doubles croches',
    bpm,
    hands: 'both',
    source: {
      kind: 'generated',
      key: hanonKey(number),
      build: () => hanonMusicXml(number, bpm),
      work: 'Le Pianiste virtuose',
      composer: 'Charles-Louis Hanon',
    },
  };
}

/** Pièce de l'op. 840 de Czerny, fournie avec l'app (gravure du domaine public, voir le README). */
function czerny(number: number, detail: string, bpm: number, writtenBpm: number): CourseStep {
  return {
    title: `Étude mélodique n° ${number} (Czerny)`,
    detail: `deux mains, op. 840 n° ${number}, ${detail}`,
    bpm,
    hands: 'both',
    source: {
      kind: 'sample',
      file: `czerny-op840-${String(number).padStart(2, '0')}.musicxml`,
      work: '50 Exercices progressifs, op. 840',
      writtenBpm,
    },
  };
}

/** Pièce de l'op. 100 de Burgmüller, fournie avec l'app (fichiers du domaine public, voir le README). */
function burgmuller(number: number, title: string, slug: string, bpm: number, writtenBpm: number): CourseStep {
  return {
    title: `${title} (Burgmüller)`,
    detail: `deux mains, op. 100 n° ${number}`,
    bpm,
    hands: 'both',
    source: {
      kind: 'sample',
      file: `burgmuller-op100-${String(number).padStart(2, '0')}-${slug}.musicxml`,
      work: '25 Études faciles, op. 100',
      writtenBpm,
    },
  };
}

/** Réglage de tempo (en %, par pas de 5 comme le curseur) auquel ouvrir une pièce écrite plus vite que le tempo visé. */
export function openingTempo(goal: number, written: number): number {
  return Math.min(100, Math.ceil((goal / written) * 20) * 5);
}

export const COURSE: CourseLevel[] = [
  {
    difficulty: 1,
    goal: 'une main à la fois, touches blanches, passage du pouce',
    steps: [
      scale('major', 'C', 'right', 1, 'quarter', 60),
      scale('major', 'C', 'left', 1, 'quarter', 60),
      scale('major', 'G', 'right', 1, 'quarter', 60),
      scale('major', 'G', 'left', 1, 'quarter', 60),
      scale('major', 'F', 'right', 1, 'quarter', 60),
      scale('major', 'F', 'left', 1, 'quarter', 60),
      scale('arp-major', 'C', 'right', 1, 'quarter', 60),
      scale('arp-major', 'C', 'left', 1, 'quarter', 60),
    ],
  },
  {
    difficulty: 2,
    goal: 'les deux mains ensemble, premières gammes mineures',
    steps: [
      scale('major', 'C', 'both', 1, 'quarter', 60),
      scale('major', 'G', 'both', 1, 'quarter', 60),
      scale('major', 'F', 'both', 1, 'quarter', 60),
      scale('natural', 'A', 'both', 1, 'quarter', 60),
      scale('natural', 'E', 'both', 1, 'quarter', 60),
      scale('arp-major', 'C', 'both', 1, 'quarter', 60),
      scale('arp-minor', 'A', 'both', 1, 'quarter', 60),
      {
        title: 'Exercice en do majeur',
        detail: 'deux mains, accords et nuances',
        bpm: 80,
        hands: 'both',
        source: { kind: 'sample', file: 'exercice-do-majeur.musicxml' },
      },
    ],
  },
  {
    difficulty: 3,
    goal: 'deux octaves en croches, mineures harmoniques, premiers Hanon, premières pièces',
    steps: [
      scale('major', 'C', 'both', 2, 'eighth', 60),
      scale('major', 'G', 'both', 2, 'eighth', 60),
      scale('major', 'D', 'both', 2, 'eighth', 60),
      scale('major', 'F', 'both', 2, 'eighth', 60),
      scale('harmonic', 'A', 'both', 2, 'eighth', 60),
      scale('harmonic', 'D', 'both', 2, 'eighth', 60),
      scale('arp-major', 'G', 'both', 2, 'quarter', 80),
      scale('arp-minor', 'D', 'both', 2, 'quarter', 80),
      hanon(1, 40),
      hanon(2, 40),
      burgmuller(1, 'La Candeur', 'candeur', 80, 152),
      burgmuller(3, 'La Pastorale', 'pastorale', 70, 100),
      burgmuller(2, 'L’Arabesque', 'arabesque', 80, 126),
      burgmuller(4, 'La Petite Réunion', 'petite-reunion', 80, 152),
      burgmuller(5, 'Innocence', 'innocence', 60, 112),
    ],
  },
  {
    difficulty: 4,
    goal: 'trois ou quatre altérations, plus vite',
    steps: [
      scale('major', 'A', 'both', 2, 'eighth', 80),
      scale('major', 'E', 'both', 2, 'eighth', 80),
      scale('major', 'Bb', 'both', 2, 'eighth', 80),
      scale('major', 'Eb', 'both', 2, 'eighth', 80),
      scale('harmonic', 'E', 'both', 2, 'eighth', 80),
      scale('harmonic', 'G', 'both', 2, 'eighth', 80),
      scale('harmonic', 'C', 'both', 2, 'eighth', 80),
      scale('arp-major', 'F', 'both', 2, 'eighth', 80),
      scale('arp-minor', 'E', 'both', 2, 'eighth', 80),
      hanon(3, 50),
      hanon(4, 50),
      burgmuller(6, 'Progrès', 'progres', 80, 132),
      burgmuller(10, 'Tendre fleur', 'tendre-fleur', 90, 152),
      burgmuller(7, 'Le Courant limpide', 'courant-limpide', 90, 176),
      burgmuller(8, 'La Gracieuse', 'gracieuse', 50, 100),
      burgmuller(9, 'La Chasse', 'chasse', 120, 200),
      czerny(3, 'do mineur et do majeur', 50, 78),
      czerny(4, 'sol mineur et sol majeur', 110, 168),
      czerny(1, 'do majeur et do mineur', 90, 140),
    ],
  },
  {
    difficulty: 5,
    goal: 'touches noires, mineures mélodiques, tempo vif',
    steps: [
      scale('major', 'Ab', 'both', 2, 'eighth', 100),
      scale('major', 'Db', 'both', 2, 'eighth', 100),
      scale('major', 'B', 'both', 2, 'eighth', 100),
      scale('major', 'F#', 'both', 2, 'eighth', 100),
      scale('melodic', 'A', 'both', 2, 'eighth', 100),
      scale('melodic', 'C', 'both', 2, 'eighth', 100),
      scale('harmonic', 'C#', 'both', 2, 'eighth', 100),
      scale('arp-major', 'C', 'both', 2, 'eighth', 100),
      scale('arp-minor', 'A', 'both', 2, 'eighth', 100),
      hanon(5, 60),
      czerny(2, 'fa et si bémol majeur', 80, 118),
      czerny(6, 'la mineur et la majeur', 90, 135),
    ],
  },
];

/** La fiche de la bibliothèque est-elle celle de cet exercice ? */
export function isStepEntry(step: CourseStep, entry: ScoreEntry): boolean {
  return step.source.kind === 'generated'
    ? entry.hash === `exercice:${step.source.key}`
    : entry.fileName === step.source.file;
}

/** Exercice du parcours auquel correspond une fiche, avec son niveau. */
export function courseStepOf(entry: ScoreEntry): { level: CourseLevel; step: CourseStep } | undefined {
  for (const level of COURSE) {
    const step = level.steps.find((candidate) => isStepEntry(candidate, entry));
    if (step) return { level, step };
  }
  return undefined;
}

type PlayedResult = Pick<ScoreResult, 'accuracy' | 'bpm' | 'hands'> & { mode?: ExerciseMode };

/** Passage qui acquiert l'exercice : en mesure, assez juste, au tempo visé (ou plus vite), avec toutes les mains écrites. */
export function meetsGoal(step: CourseStep, result: PlayedResult): boolean {
  return (
    result.mode === 'mesure' &&
    result.accuracy >= COURSE_SUCCESS &&
    // Tempo et mains absents : scores d'avant le parcours, qui ne prouvent rien.
    result.bpm !== undefined &&
    result.bpm >= step.bpm &&
    (step.hands !== 'both' || result.hands === 'both')
  );
}

/** Ce qui manque à un passage en mesure pour acquérir l'exercice (fenêtre de fin de l'écran Partition). */
export function missingForGoal(step: CourseStep, result: PlayedResult): string {
  const missing = [
    result.accuracy < COURSE_SUCCESS ? `${COURSE_SUCCESS} % de notes justes` : '',
    (result.bpm ?? 0) < step.bpm ? `♩ = ${step.bpm}` : '',
    step.hands === 'both' && result.hands !== 'both' ? 'les deux mains' : '',
  ].filter(Boolean);
  return `Pour l'acquérir : ${missing.join(', ')}.`;
}

export interface StepProgress {
  step: CourseStep;
  entry?: ScoreEntry;
  state: 'nouveau' | 'en-cours' | 'acquis';
  /** Date ISO du premier passage qui a acquis l'exercice. */
  acquiredAt?: string;
  /** Dernier passage complet en mesure, tant que l'exercice n'est pas acquis. */
  last?: ScoreResult;
}

export interface LevelProgress {
  level: CourseLevel;
  steps: StepProgress[];
  acquired: number;
}

export interface CourseProgress {
  levels: LevelProgress[];
  acquired: number;
  total: number;
  /** Prochain exercice conseillé : le premier pas encore acquis, dans l'ordre (rien : parcours terminé). */
  next?: StepProgress;
}

export function courseProgress(entries: ScoreEntry[]): CourseProgress {
  const levels = COURSE.map((level): LevelProgress => {
    const steps = level.steps.map((step): StepProgress => {
      const entry = entries.find((candidate) => isStepEntry(step, candidate));
      const results = entry?.results ?? [];
      const acquiredAt = results.find((result) => meetsGoal(step, result))?.date;
      if (acquiredAt) return { step, entry, state: 'acquis', acquiredAt };
      const last = results.filter((result) => result.mode === 'mesure').at(-1);
      return { step, entry, state: results.length ? 'en-cours' : 'nouveau', last };
    });
    return { level, steps, acquired: steps.filter(({ state }) => state === 'acquis').length };
  });
  const all = levels.flatMap(({ steps }) => steps);
  return {
    levels,
    acquired: levels.reduce((sum, { acquired }) => sum + acquired, 0),
    total: all.length,
    next: all.find(({ state }) => state !== 'acquis'),
  };
}
