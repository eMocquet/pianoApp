import { currentPupilName, listPupils } from '../storage/pupils';
import { base } from './dom';

/**
 * Icônes des barres d'outils : SVG au trait (couleur du texte), dessinées pour l'app, identiques sur toutes les
 * tablettes (pas de dépendance aux polices d'emoji). Chaque bouton garde un nom lisible (`aria-label`) et une infobulle.
 */

const PATHS = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h5v-6h3v6h5V9.5"/>',
  library: '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6.5A2.5 2.5 0 0 0 4 20.5 2.5 2.5 0 0 0 6.5 23H19"/><path d="M8 7h7M8 11h5"/>',
  first: '<path d="M6 5v14"/><path d="M19 5 9 12l10 7z"/>',
  previous: '<path d="M16 5 7 12l9 7z"/>',
  next: '<path d="M8 5l9 7-9 7z"/>',
  zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8M7.5 10.5h6M10.5 7.5v6"/>',
  zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.8-4.8M7.5 10.5h6"/>',
  hands:
    '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5M14 10.5V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L2.8 14.6a1.6 1.6 0 0 1 2.6-1.8L8 15.5"/>',
  keyboard:
    '<rect x="2.5" y="5" width="19" height="14" rx="1.5"/><path d="M8.8 12.5V19M15.2 12.5V19"/><path d="M6.6 5h3.4v7.5H6.6zM14 5h3.4v7.5H14z" fill="currentColor"/>',
  settings:
    '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  // Élève : buste.
  pupil: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  plug: '<path d="M9 2v5M15 2v5"/><path d="M6 7h12v4a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  metronome: '<path d="M9 3h6l4 18H5z"/><path d="M8 16h8M12 15l5-9"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/>',
  heart: '<path d="M12 20.5 4.2 12.7a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z"/>',
  heartOff: '<path d="M12 20.5 4.2 12.7a5 5 0 0 1 7.1-7.1l.7.7.7-.7a5 5 0 0 1 7.1 7.1z"/><path d="M4 3.5 20 20.5"/>',
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
  help: '<circle cx="12" cy="12" r="9.5"/><path d="M9.3 9.2a2.8 2.8 0 0 1 5.4 1c0 1.9-2.7 2.5-2.7 4.3"/><circle cx="12" cy="17.6" r=".9" fill="currentColor"/>',
  importFile:
    '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5M12 11v6M9 14l3 3 3-3"/>',
  importFolder:
    '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/><path d="M12 11v6M9 14l3 3 3-3"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
  exportFile: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2.5A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5V17"/>',
  restore: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5"/>',
  storage:
    '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  chords: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  pulse: '<path d="M2.5 12h4l2.5-7 4 14 2.5-7h6"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  pencil: '<path d="M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19z"/><path d="m13.5 7 3.5 3.5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  menu: '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
  focus: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  focusExit: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
  // Points faibles : courbe qui plonge puis remonte, avec le creux pointé.
  // Réécoute d'une prise : casque.
  replay: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
  weak: '<path d="M3 6c3 0 4 11 9 11s6-11 9-11"/><circle cx="12" cy="17" r="1.6" fill="currentColor"/>',
  // Écoute et répète : oreille.
  ear: '<path d="M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-6 .5"/><path d="M10 9a2 2 0 0 1 4 0c0 1.3-1 1.8-1.6 2.6"/>',
  // Gammes et arpèges : notes en escalier.
  scales: '<circle cx="5" cy="18" r="2"/><circle cx="10" cy="14" r="2"/><circle cx="15" cy="10" r="2"/><circle cx="20" cy="6" r="2"/>',
  // Suivi de pratique : barres qui montent.
  stats: '<path d="M4 20h16"/><path d="M7 16v-4M12 16V8M17 16V5"/>',
  // Parcours d'étude : escalier qui monte.
  study: '<path d="M3 20h5v-5h5v-5h5V5h3"/><path d="M3 20h18"/>',
  // Lecture de notes : portée avec une note.
  reading: '<path d="M3 7h18M3 11h18M3 15h18M3 19h18"/><ellipse cx="11" cy="13" rx="2.6" ry="2" fill="currentColor"/><path d="M13.6 13V3.5"/>',
  names:
    '<text x="12" y="16.5" text-anchor="middle" font-size="11" font-weight="700" font-family="system-ui, sans-serif" fill="currentColor" stroke="none">do</text><path d="M3.5 20h17"/>',
  score:
    '<path d="M3 6h18M3 10h18M3 14h18M3 18h18"/><circle cx="9" cy="16" r="2" fill="currentColor"/><path d="M11 16V7"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): string {
  return (
    '<svg class="icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" ' +
    `stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`
  );
}

/** Met l'icône dans le bouton, avec son nom lisible (lecteur d'écran) et, s'il n'y en a pas, l'infobulle. */
export function setIcon(element: HTMLElement, name: IconName, label: string, title = label): void {
  // Appelé très souvent (le bouton Lecture à chaque note jouée) : l'icône n'est redessinée que si elle change. La
  // remplacer pendant un appui faisait perdre le clic (l'élément touché n'existait plus au relâchement).
  if (element.dataset.icon !== name) {
    element.innerHTML = icon(name);
    element.dataset.icon = name;
  }
  if (element.getAttribute('aria-label') !== label) element.setAttribute('aria-label', label);
  if (element.title !== title) element.title = title;
  element.classList.add('icon-button');
}

/** Attributs d'un bouton-icône dans un gabarit HTML : nom lisible et infobulle. */
export function labelled(label: string, title = label): string {
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `aria-label="${escape(label)}" title="${escape(title)}"`;
}

/**
 * Lien vers l'accueil (Bibliothèque), toujours en tête de la barre d'outils de chaque page : même icône (maison)
 * et même place partout, pour retrouver l'accueil de n'importe où. À plusieurs élèves, suivi du nom de celui qui joue.
 */
export function homeLink(title = "Accueil : retour à la bibliothèque"): string {
  const name = currentPupilName().replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const pupil = listPupils().length > 1 ? `<span class="pupil-name" title="Élève (à changer depuis la Bibliothèque)">${name}</span>` : '';
  return `<a class="button icon-button home-link" href="${base}" ${labelled('Accueil', title)}>${icon('home')}</a>${pupil}`;
}
