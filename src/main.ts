import './styles/index.css';
import { appRoot } from './ui/dom';
import { viewOf, viewTitle, type View } from './views';

/**
 * Point d'entrée : charge la vue demandée par l'adresse, et elle seule. Changer de vue recharge la page, donc chaque
 * vue part d'un état neuf (piano, son, minuteries, raccourcis) et n'a rien à défaire en partant.
 */
const LOADERS: Record<View, () => Promise<unknown>> = {
  bibliotheque: () => import('./pages/library/library-page'),
  partition: () => import('./pages/score/score-page'),
  saisie: () => import('./pages/editor-page'),
  corriger: () => import('./pages/correct-page'),
  impression: () => import('./pages/print-page'),
  aide: () => import('./pages/help-page'),
  entrainement: () => import('./pages/training-page'),
  lecture: () => import('./pages/reading-page'),
  gammes: () => import('./pages/scales-page'),
  oreille: () => import('./pages/ear-page'),
  pratique: () => import('./pages/practice/practice-page'),
  'midi-test': () => import('./pages/midi-test-page'),
};

const view = viewOf(location);
document.title = viewTitle(view);
LOADERS[view]().then(
  () => {
    // La section demandée (« #partition » dans l'aide) n'existait pas encore quand le navigateur l'a cherchée.
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  },
  (error: unknown) => {
    console.error(error);
    appRoot().innerHTML = '<p class="status error">Écran impossible à charger. <a href="">Réessayer</a></p>';
  },
);
