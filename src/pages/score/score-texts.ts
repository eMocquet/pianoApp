import type { DynamicJudgement, DynamicsSummary } from '../../score/dynamics';
import type { ExerciseMode } from '../../storage/score-entry';
import type { RenderTimings } from '../../score/score-view';
import type { TempoState } from '../../exercise/tempo-practice';
import { frenchNoteName } from '../../midi/midi';

/** Phrases de l'écran Partition : ligne d'état, bilans, modes (sans affichage). */

export const formatDuration = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
};

export const PARTIAL_TEXT = 'Passage incomplet (commencé en cours de partition, notes sautées ou main changée) : non enregistré.';

const VERDICT_TEXT = { ok: '✓', soft: 'trop doux', loud: 'trop fort' } as const;

/** Bilan des nuances : « Nuances : 78 % à la bonne force · p 58 (visé 50) trop fort · f 86 ✓ … ». */
export function describeDynamics(summary: DynamicsSummary): string {
  const levels = summary.levels.map(({ label, mean, target, verdict }) =>
    verdict === 'ok' ? `${label} ${mean} ✓` : `${label} ${mean} (visé ${target}) ${VERDICT_TEXT[verdict]}`,
  );
  const flat = summary.flat.map(([soft, loud]) => ` Pas de différence nette entre ${soft} et ${loud} : creuse le contraste.`);
  return `Nuances : ${summary.okPercent} % des notes à la bonne force · ${levels.join(' · ')}.${flat.join('')}`;
}

/** Nuance de la dernière note pour la ligne d'état : « · nuance p ✓ », « · nuance f : trop doux (62) ». */
export function describeDynamic(last: DynamicJudgement | undefined): string {
  if (!last) return '';
  return last.verdict === 'ok'
    ? ` · nuance ${last.label} ✓`
    : ` · nuance ${last.label} : ${VERDICT_TEXT[last.verdict]} (${last.velocity})`;
}

/** Écart moyen en mots : « en avance de 40 ms en moyenne », « bien centré ». */
export function tendency(meanOffset: number): string {
  if (Math.abs(meanOffset) < 20) return 'bien centré en moyenne';
  return `${meanOffset < 0 ? 'en avance' : 'en retard'} de ${Math.abs(meanOffset)} ms en moyenne`;
}

export function describeLast(last: TempoState['last']): string {
  if (!last) return '';
  const name = frenchNoteName(last.midi);
  const texts = {
    onTime: `${name} à temps`,
    early: `${name} en avance de ${Math.abs(last.offset ?? 0)} ms`,
    late: `${name} en retard de ${last.offset ?? 0} ms`,
    missed: `${name} manquée`,
    wrong: `fausse note : ${name}`,
  };
  return ` · ${texts[last.kind]}`;
}

export const MODE_HINTS: Record<ExerciseMode, string> = {
  attente: 'La partition attend que tu joues la bonne note : pour apprendre, sans se presser.',
  mesure: 'Une mesure de décompte, puis la partition avance au tempo : pour jouer en rythme.',
};

export function formatTimings({ loadMs, renderMs }: RenderTimings): string {
  return `Chargement ${loadMs.toFixed(0)} ms, affichage ${renderMs.toFixed(0)} ms`;
}
