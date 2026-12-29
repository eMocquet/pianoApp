/** Petits outils communs aux pages : gabarit, éléments, boutons. */

/** Chemin de l'app sur son serveur, avec le « / » final. */
export const base = import.meta.env.BASE_URL;

/** Élément de la page par son identifiant (supposé présent : il vient du gabarit de la page). */
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Racine où chaque page écrit son gabarit. */
export function appRoot(): HTMLDivElement {
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) throw new Error('Élément #app introuvable');
  return app;
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const node = element('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}
