/**
 * Élèves : chacun a ses scores, ses réglages, son suivi de pratique et ses préférences ; les partitions sont communes.
 * Le premier élève (MAIN) garde les données à leur place d'origine (d'avant les élèves) : rien à migrer, et une app
 * ou une sauvegarde plus ancienne les lit toujours. Ceux des autres sont rangées à côté : clés du navigateur suffixées
 * par leur identifiant, et champ `pupils` des fiches (src/storage/library.ts).
 */

export interface Pupil {
  id: string;
  name: string;
}

/** Identifiant du premier élève. */
export const MAIN = 'principal';
export const DEFAULT_NAME = 'Élève 1';
const LIST_KEY = 'pianoApp.pupils';
const CURRENT_KEY = 'pianoApp.pupil';

/** Élèves, le premier d'abord. */
export function listPupils(): Pupil[] {
  let saved: Pupil[] = [];
  try {
    const list = JSON.parse(localStorage.getItem(LIST_KEY) ?? '[]') as Pupil[];
    if (Array.isArray(list)) saved = list.filter((pupil) => pupil?.id && pupil.name);
  } catch {
    // liste illisible : premier élève seul
  }
  return [saved.find(({ id }) => id === MAIN) ?? { id: MAIN, name: DEFAULT_NAME }, ...saved.filter(({ id }) => id !== MAIN)];
}

export const savePupils = (pupils: Pupil[]) => localStorage.setItem(LIST_KEY, JSON.stringify(pupils));

function chosenPupil(): string {
  const id = localStorage.getItem(CURRENT_KEY) ?? MAIN;
  return listPupils().some((pupil) => pupil.id === id) ? id : MAIN;
}

/**
 * Élève de cette page, fixé à son ouverture : changer d'élève recharge la page, et une page restée ouverte continue
 * d'écrire chez celui pour qui elle a été ouverte.
 */
export const currentPupil = chosenPupil();
export const currentPupilName = () => listPupils().find(({ id }) => id === currentPupil)?.name ?? DEFAULT_NAME;

// Page rendue telle quelle par « Précédent » après un changement d'élève : rechargée pour le bon.
window.addEventListener('pageshow', (event) => {
  if (event.persisted && chosenPupil() !== currentPupil) location.reload();
});

/** Choisit l'élève des prochaines pages (à faire suivre d'un rechargement). */
export const choosePupil = (id: string) => localStorage.setItem(CURRENT_KEY, id);

const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ').slice(0, 30);

/** Vérifie un nom (non vide, pas déjà pris par un autre) et le renvoie nettoyé. */
function validName(name: string, except?: string): string {
  const clean = cleanName(name);
  if (!clean) throw new Error('le nom est vide');
  const same = (other: string) => other.localeCompare(clean, 'fr', { sensitivity: 'base' }) === 0;
  if (listPupils().some((pupil) => pupil.id !== except && same(pupil.name))) throw new Error(`« ${clean} » existe déjà`);
  return clean;
}

export function addPupil(name: string): Pupil {
  const pupil = { id: crypto.randomUUID().slice(0, 8), name: validName(name) };
  savePupils([...listPupils(), pupil]);
  return pupil;
}

export function renamePupil(id: string, name: string): void {
  const clean = validName(name, id);
  savePupils(listPupils().map((pupil) => (pupil.id === id ? { ...pupil, name: clean } : pupil)));
}

/** Clé du navigateur propre à un élève. */
export const pupilKey = (key: string, pupil = currentPupil) => (pupil === MAIN ? key : `${key}@${pupil}`);

/** Retire un élève et tout ce que le navigateur garde de lui (ses scores : `forgetPupilScores`, src/storage/library.ts). */
export function removePupil(id: string): void {
  if (id === MAIN) throw new Error('le premier élève ne se supprime pas');
  savePupils(listPupils().filter((pupil) => pupil.id !== id));
  for (const key of Object.keys(localStorage)) if (key.startsWith('pianoApp.') && key.endsWith(`@${id}`)) localStorage.removeItem(key);
}

/** Ajoute les élèves d'une sauvegarde qui manquent ici ; le premier prend le nom sauvegardé s'il n'en a pas. */
export function mergePupils(others: Pupil[] | undefined): void {
  if (!Array.isArray(others)) return;
  const pupils = listPupils();
  for (const { id, name } of others) {
    if (!id || !name) continue;
    const known = pupils.find((pupil) => pupil.id === id);
    if (!known) pupils.push({ id, name });
    else if (id === MAIN && known.name === DEFAULT_NAME) known.name = name;
  }
  savePupils(pupils);
}

/** Mémoire du navigateur, propre à l'élève de la page. */
export const pupilStorage = {
  getItem: (key: string) => localStorage.getItem(pupilKey(key)),
  setItem: (key: string, value: string) => localStorage.setItem(pupilKey(key), value),
};
