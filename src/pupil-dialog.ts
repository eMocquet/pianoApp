import { icon } from './icons';
import { forgetPupilScores, libraryChanged } from './library';
import { MAIN, addPupil, choosePupil, currentPupil, currentPupilName, listPupils, removePupil, renamePupil, type Pupil } from './pupils';

/** Bouton et fenêtre des élèves (Bibliothèque) : choisir qui joue, ajouter, renommer, supprimer. */

/** Demandé une fois par visite, dès qu'il y a plusieurs élèves. */
const ASKED_KEY = 'pianoApp.pupilAsked';

function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = className;
  node.textContent = label;
  node.addEventListener('click', onClick);
  return node;
}

export function setupPupils(opener: HTMLButtonElement): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'edit-dialog pupil-dialog';
  dialog.setAttribute('aria-labelledby', 'pupil-heading');
  dialog.innerHTML = `
    <h2 id="pupil-heading">Qui joue ?</h2>
    <p class="muted">Chaque élève a ses scores, son suivi de pratique et ses réglages. Les partitions sont communes.</p>
    <ul class="pupil-list"></ul>
    <form class="pupil-add">
      <label>Nouvel élève <input name="name" maxlength="30" autocomplete="off" required /></label>
      <button type="submit">Ajouter</button>
    </form>
    <p class="pupil-error" role="alert"></p>
    <div class="dialog-actions"></div>`;
  document.body.append(dialog);
  const list = dialog.querySelector<HTMLUListElement>('.pupil-list')!;
  const form = dialog.querySelector<HTMLFormElement>('.pupil-add')!;
  const errorLine = dialog.querySelector<HTMLParagraphElement>('.pupil-error')!;
  dialog.querySelector('.dialog-actions')!.append(button('Fermer', () => dialog.close()));

  /** Fait l'action, et affiche son erreur éventuelle dans la fenêtre. */
  const attempt = async (action: () => void | Promise<void>) => {
    errorLine.textContent = '';
    try {
      await action();
    } catch (error) {
      errorLine.textContent = `Impossible : ${error instanceof Error ? error.message : String(error)}.`;
    }
  };
  const choose = (id: string) => {
    sessionStorage.setItem(ASKED_KEY, 'yes');
    if (id === currentPupil) return dialog.close();
    choosePupil(id);
    location.reload();
  };
  const remove = async ({ id, name }: Pupil) => {
    const sure = confirm(`Supprimer « ${name} » avec ses scores, ses réglages et son suivi de pratique ? C'est définitif (« Exporter » en garde une copie). Les partitions restent.`);
    if (!sure) return;
    await forgetPupilScores(id);
    removePupil(id);
    if (id === currentPupil) return choose(MAIN);
    render();
  };
  const row = (pupil: Pupil): HTMLLIElement => {
    const item = document.createElement('li');
    const mine = pupil.id === currentPupil;
    const pick = button(`${mine ? '✓ ' : ''}${pupil.name}`, () => choose(pupil.id), `pupil-pick${mine ? ' primary' : ''}`);
    if (mine) pick.setAttribute('aria-current', 'true');
    const rename = button('Renommer', () => {
      const name = prompt('Nouveau nom', pupil.name);
      if (name === null) return;
      void attempt(() => {
        renamePupil(pupil.id, name);
        libraryChanged();
        render();
      });
    });
    rename.setAttribute('aria-label', `Renommer ${pupil.name}`);
    item.append(pick, rename);
    if (pupil.id !== MAIN) {
      const drop = button('Supprimer…', () => void attempt(() => remove(pupil)), 'danger');
      drop.setAttribute('aria-label', `Supprimer ${pupil.name}`);
      item.append(drop);
    }
    return item;
  };
  const render = () => {
    const pupils = listPupils();
    list.replaceChildren(...pupils.map(row));
    // Un seul élève : l'icône suffit ; sinon son nom, pour voir d'un coup d'œil chez qui on est.
    opener.innerHTML = icon('pupil');
    if (pupils.length > 1) {
      const name = document.createElement('span');
      name.className = 'pupil-name';
      name.textContent = currentPupilName();
      opener.append(name);
    }
    opener.classList.toggle('icon-button', pupils.length === 1);
    const label = pupils.length > 1 ? `Élève : ${currentPupilName()} (changer)` : 'Élèves : une session par personne';
    opener.setAttribute('aria-label', label);
    opener.title = label;
  };
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = form.elements.namedItem('name') as HTMLInputElement;
    void attempt(() => {
      addPupil(input.value);
      input.value = '';
      libraryChanged();
      render();
    });
  });
  opener.addEventListener('click', () => {
    errorLine.textContent = '';
    dialog.showModal();
  });
  render();
  if (listPupils().length > 1 && !sessionStorage.getItem(ASKED_KEY)) {
    sessionStorage.setItem(ASKED_KEY, 'yes');
    dialog.showModal();
  }
}
