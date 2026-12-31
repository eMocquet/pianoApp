import { base } from './ui/dom';

/**
 * Vues de l'app et leurs adresses : une seule page HTML, la vue est donnée par « ?vue=… » (l'accueil n'en a pas).
 * Un paramètre plutôt qu'un chemin : GitHub Pages ne sert que des fichiers qui existent. Chargement : src/main.ts.
 */
const TITLES = {
  bibliotheque: 'Bibliothèque — pianoApp',
  partition: 'Partition — pianoApp',
  saisie: 'Saisie — pianoApp',
  corriger: 'Corriger — pianoApp',
  impression: 'Impression — pianoApp',
  aide: 'Aide — pianoApp',
  entrainement: 'pianoApp — entraînement',
  lecture: 'pianoApp — lecture de notes',
  gammes: 'pianoApp — gammes et arpèges',
  oreille: 'pianoApp — écoute et répète',
  pratique: 'pianoApp — suivi de pratique',
  'midi-test': 'pianoApp — test MIDI',
};
export type View = keyof typeof TITLES;
export const viewTitle = (view: View) => TITLES[view];

/** Adresse d'une vue : `id` d'une partition, `measures` à y mettre en boucle, `hash` d'une section (aide). */
export function urlOf(
  view: View,
  { id, measures, hash }: { id?: string; measures?: { from: number; to: number }; hash?: string } = {},
): string {
  const query = new URLSearchParams();
  if (view !== 'bibliotheque') query.set('vue', view);
  if (id !== undefined) query.set('id', id);
  if (measures) query.set('mesures', `${measures.from}-${measures.to}`);
  return `${base}${query.size ? `?${query}` : ''}${hash ? `#${hash}` : ''}`;
}

/** Vue d'une adresse ; inconnue : l'accueil. « partition.html » : adresse d'avant le 2026-12-29, encore comprise. */
export function viewOf({ search, pathname }: { search: string; pathname: string }): View {
  const name = new URLSearchParams(search).get('vue') ?? pathname.match(/([\w-]+)\.html$/)?.[1] ?? '';
  return Object.hasOwn(TITLES, name) ? (name as View) : 'bibliotheque';
}
