import type { ScoreEntry } from '../../storage/score-entry';

export type ConformityKey = 'a-relire' | 'a-verifier' | 'fiable' | 'relue' | 'aucune';
export const CONFORMITY: Record<ConformityKey, { label: string; order: number }> = {
  'a-relire': { label: 'à relire', order: 0 },
  'a-verifier': { label: 'à vérifier', order: 1 },
  fiable: { label: 'fiable', order: 2 },
  relue: { label: '✓ relue', order: 3 },
  aucune: { label: '—', order: 4 },
};

/**
 * Conformité d'une partition : l'état posé à la main d'abord (relue, à relire), sinon la fiabilité calculée à la
 * conversion MIDI (faible : à relire, moyenne : à vérifier, bonne : fiable) ; un MusicXML importé ou une partition
 * saisie ne sont pas évalués.
 */
export function conformityOf(entry: ScoreEntry): { key: ConformityKey; detail: string } {
  const issues = entry.quality?.issues.length ? entry.quality.issues.join(' ; ') : 'aucun défaut relevé';
  if (entry.review === 'relue') return { key: 'relue', detail: 'Relue et corrigée (posé à la main)' };
  if (entry.review === 'a-relire') return { key: 'a-relire', detail: `À relire (posé à la main)${entry.quality ? ` ; conversion : ${issues}` : ''}` };
  if (!entry.quality) {
    return { key: 'aucune', detail: entry.source === 'saisie' ? 'Saisie dans l’app : rien à deviner' : 'Non évaluée : seules les conversions MIDI sont notées ; « Modifier » pour la marquer à relire ou relue' };
  }
  const key: ConformityKey = { faible: 'a-relire', moyenne: 'a-verifier', bonne: 'fiable' }[entry.quality.level] as ConformityKey;
  return { key, detail: `Conversion MIDI ${entry.quality.level} (${entry.quality.points} pt) : ${issues}` };
}
