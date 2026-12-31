import { conversionBlock } from './midi-settings';
import { deleteScore, saveScoreModel, updateScore, updateScores } from '../../storage/library';
import { listPupils } from '../../storage/pupils';
import { SHELF_LABELS, shelfOf, type Difficulty, type ScoreEntry, type Shelf } from '../../storage/score-entry';
import { formatDate, plural } from '../../text';
import { $ } from '../../ui/dom';

/** Étiquettes tapées séparées par des virgules, sans doublon ni vide. */
const parseTags = (text: string) => [...new Set(text.split(',').map((tag) => tag.trim()).filter(Boolean))];
const optional = (id: string) => $<HTMLInputElement>(id).value.trim() || undefined;

export interface EditDialogs {
  editEntry: (entry: ScoreEntry) => Promise<void>;
  editGroup: (label: string, members: ScoreEntry[]) => void;
  /** Fiche reconvertie : à appeler aussi quand le réglage vient d'une autre fenêtre. */
  conversionChanged: (updated: ScoreEntry) => void;
}

/** Fenêtres « Modifier », « Modifier le groupe… » et confirmation de suppression. */
export function setupEditDialogs(
  showMessage: (message: string, error?: boolean) => void,
  refresh: () => Promise<void>,
): EditDialogs {
  // Modification d'une fiche : titre, compositeur, difficulté.
  const editDialog = $<HTMLDialogElement>('edit');
  let editing: ScoreEntry | undefined;

  /** Fiche reconvertie (mesure ou levée changée) : la fenêtre ouverte garde la fiche à jour. */
  function conversionChanged(updated: ScoreEntry): void {
    if (editing?.id === updated.id) editing = updated;
    void refresh();
  }

  async function editEntry(entry: ScoreEntry): Promise<void> {
    editing = entry;
    $<HTMLInputElement>('edit-title').value = entry.title;
    $<HTMLInputElement>('edit-composer').value = entry.composer;
    $<HTMLInputElement>('edit-work').value = entry.work ?? '';
    $<HTMLInputElement>('edit-genre').value = entry.genre ?? '';
    $<HTMLInputElement>('edit-arranger').value = entry.arranger ?? '';
    $<HTMLInputElement>('edit-tags').value = (entry.tags ?? []).join(', ');
    $<HTMLSelectElement>('edit-review').value = entry.review ?? '';
    $<HTMLSelectElement>('edit-shelf').value = shelfOf(entry);
    const quality = $('edit-quality');
    quality.hidden = !entry.quality;
    if (entry.quality) {
      const heading = document.createElement('p');
      heading.textContent = `Fiabilité de la conversion : ${entry.quality.level} (${entry.quality.points} pt${entry.quality.points > 1 ? 's' : ''}).`;
      const items = document.createElement('ul');
      for (const issue of entry.quality.issues.length ? entry.quality.issues : ['aucun défaut relevé']) {
        const item = document.createElement('li');
        item.textContent = issue;
        items.append(item);
      }
      quality.replaceChildren(heading, items);
    }
    $<HTMLSelectElement>('edit-difficulty').value = entry.difficulty ? String(entry.difficulty) : '';
    $('edit-file').textContent = `Fichier : ${entry.fileName}${entry.source === 'midi' ? ', converti en MusicXML' : ''} (${Math.ceil(entry.size / 1000)} Ko), ajouté le ${formatDate(entry.addedAt)}`;
    const conversion = $('edit-conversion');
    conversion.hidden = !entry.conversionNotes?.length;
    conversion.replaceChildren(await conversionBlock(entry, conversionChanged));
    editDialog.returnValue = '';
    editDialog.showModal();
  }

  editDialog.addEventListener('close', async () => {
    if (editDialog.returnValue === 'delete' && editing) {
      confirmDelete(editing);
      return;
    }
    if (editDialog.returnValue !== 'save' || !editing) return;
    const title = $<HTMLInputElement>('edit-title').value.trim() || editing.title;
    const composer = $<HTMLInputElement>('edit-composer').value.trim();
    const chosen = $<HTMLSelectElement>('edit-difficulty').value;
    const tags = parseTags($<HTMLInputElement>('edit-tags').value);
    const review = $<HTMLSelectElement>('edit-review').value;
    const movedTo = $<HTMLSelectElement>('edit-shelf').value as Shelf;
    await updateScore(editing.id, (entry) => {
      entry.shelf = movedTo;
      entry.title = title;
      entry.composer = composer;
      entry.work = optional('edit-work');
      entry.genre = optional('edit-genre');
      entry.arranger = optional('edit-arranger');
      entry.tags = tags.length ? tags : undefined;
      entry.review = (review || undefined) as ScoreEntry['review'];
      entry.difficulty = chosen ? (Number(chosen) as Difficulty) : undefined;
    });
    // Partition saisie : titre et compositeur sont réécrits dans son fichier.
    if (editing.model) await saveScoreModel(editing.id);
    showMessage(
      movedTo === shelfOf(editing)
        ? `« ${title} » modifiée.`
        : `« ${title} » modifiée et rangée dans les ${SHELF_LABELS[movedTo].toLowerCase()}.`,
    );
    await refresh();
  });

  // Modification de tout un groupe : chaque champ rempli remplace celui de toutes ses partitions, un champ vide n'y
  // touche pas ; l'étiquette s'ajoute à celles déjà là.
  const groupDialog = $<HTMLDialogElement>('group-edit');
  let groupMembers: ScoreEntry[] = [];

  function editGroup(label: string, members: ScoreEntry[]): void {
    groupMembers = members;
    $('group-heading').textContent = `Modifier le groupe « ${label} »`;
    $('group-text').textContent =
      `${plural(members.length, 'partition')}. Chaque champ rempli remplace celui de toutes ces partitions ; un champ vide n'y touche pas.`;
    for (const id of ['group-work', 'group-genre', 'group-composer', 'group-arranger', 'group-tag']) $<HTMLInputElement>(id).value = '';
    $<HTMLSelectElement>('group-difficulty').value = '';
    $<HTMLSelectElement>('group-review').value = '';
    $<HTMLSelectElement>('group-shelf').value = '';
    groupDialog.returnValue = '';
    groupDialog.showModal();
  }

  groupDialog.addEventListener('close', async () => {
    if (groupDialog.returnValue !== 'save' || !groupMembers.length) return;
    const work = optional('group-work');
    const genre = optional('group-genre');
    const composer = optional('group-composer');
    const arranger = optional('group-arranger');
    const tag = optional('group-tag');
    const chosen = $<HTMLSelectElement>('group-difficulty').value;
    const review = $<HTMLSelectElement>('group-review').value;
    const movedTo = $<HTMLSelectElement>('group-shelf').value as Shelf | '';
    if (!work && !genre && !composer && !arranger && !tag && !chosen && !review && !movedTo) return;
    const count = await updateScores(
      groupMembers.map((entry) => entry.id),
      (entry) => {
        if (work) entry.work = work;
        if (genre) entry.genre = genre;
        if (composer) entry.composer = composer;
        if (arranger) entry.arranger = arranger;
        if (tag) entry.tags = parseTags([...(entry.tags ?? []), tag].join(','));
        if (chosen) entry.difficulty = Number(chosen) as Difficulty;
        if (review) entry.review = review === 'auto' ? undefined : (review as ScoreEntry['review']);
        if (movedTo) entry.shelf = movedTo;
      },
    );
    // Partitions saisies : le compositeur est réécrit dans leur fichier.
    if (composer) for (const entry of groupMembers) if (entry.model) await saveScoreModel(entry.id);
    const where = movedTo ? ` et rangée${count > 1 ? 's' : ''} dans les ${SHELF_LABELS[movedTo].toLowerCase()}` : '';
    showMessage(`${plural(count, 'partition')} ${count > 1 ? 'modifiées' : 'modifiée'}${where}.`);
    await refresh();
  });

  // Suppression, après confirmation.
  const confirmDialog = $<HTMLDialogElement>('confirm');
  let deleting: ScoreEntry | undefined;

  function confirmDelete(entry: ScoreEntry): void {
    deleting = entry;
    const results = entry.results.length ? `, ses réglages et ses ${plural(entry.results.length, 'score')}` : ' et ses réglages';
    $('confirm-text').textContent = `« ${entry.title} »${results} seront effacés de la bibliothèque, ici et sur les appareils synchronisés${listPupils().length > 1 ? ', pour tous les élèves' : ''}.`;
    confirmDialog.returnValue = '';
    confirmDialog.showModal();
  }

  confirmDialog.addEventListener('close', async () => {
    if (confirmDialog.returnValue !== 'delete' || !deleting) return;
    await deleteScore(deleting.id);
    showMessage(`« ${deleting.title} » supprimée.`);
    await refresh();
  });

  return { editEntry, editGroup, conversionChanged };
}
