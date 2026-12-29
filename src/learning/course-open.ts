import { openingTempo, type LevelProgress, type StepProgress } from './course';
import { importScore, saveExerciseScore, updateScore } from '../storage/library';
import { pupilStorage } from '../storage/pupils';
import { base } from '../ui/dom';
import type { ScoreEntry } from '../storage/score-entry';
import { urlOf } from '../views';

/** Ouverture d'un exercice du parcours : sa fiche est créée au besoin, puis l'écran Partition s'ouvre en mesure. */

export const scoreUrl = (id: string) => urlOf('partition', { id });

/** Fiche de l'exercice : celle de la bibliothèque, réécrite au tempo visé pour un exercice généré, ou créée. */
async function entryOf({ step, entry }: StepProgress, difficulty: LevelProgress['level']['difficulty']): Promise<ScoreEntry> {
  if (step.source.kind === 'generated') {
    const { key, build, work, composer } = step.source;
    const { xml, title, measures } = build();
    return saveExerciseScore(key, title, xml, measures, { difficulty, work, composer });
  }
  const { work, writtenBpm } = step.source;
  if (entry) {
    // Déjà dans la bibliothèque, mais jamais ouverte par cet élève : au tempo visé, pour lui aussi.
    if (!writtenBpm || entry.settings.tempo !== undefined) return entry;
    return (await updateScore(entry.id, (mine) => (mine.settings.tempo = openingTempo(step.bpm, writtenBpm)))) ?? entry;
  }
  // Pas (ou plus) dans la bibliothèque : prise parmi les fichiers fournis avec l'app.
  const response = await fetch(`${base}samples/${step.source.file}`);
  if (!response.ok) throw new Error(`fichier ${step.source.file} introuvable`);
  const result = await importScore(new File([await response.blob()], step.source.file), difficulty, 'exercices');
  if (result.status === 'error') throw new Error(result.message);
  // Fiche déjà là sous un autre nom de fichier : ses réglages sont ceux de l'utilisateur.
  if (result.status === 'duplicate') return result.entry;
  const saved = await updateScore(result.entry.id, (added) => {
    added.work = work;
    if (writtenBpm) added.settings.tempo = openingTempo(step.bpm, writtenBpm);
  });
  return saved ?? result.entry;
}

/** Prépare la fiche et choisit l'exercice en mesure, le mode qui compte pour le parcours. */
export async function prepareCourseStep(progress: StepProgress, { level }: LevelProgress): Promise<ScoreEntry> {
  const entry = await entryOf(progress, level.difficulty);
  pupilStorage.setItem('pianoApp.exercise', 'mesure');
  return entry;
}
