import { $ } from '../../ui/dom';

let timer: number | undefined;

/** Bulle brève au milieu de l'écran : confirme une commande donnée depuis le piano ou un changement. */
export function showToast(text: string, ms = 1500): void {
  const toast = $('toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(timer);
  timer = window.setTimeout(() => (toast.hidden = true), ms);
}
