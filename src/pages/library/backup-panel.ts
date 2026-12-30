import { exportLibrary, restoreLibrary } from '../../storage/backup';
import {
  chooseFolder,
  folderScoreCount,
  folderStatus,
  forgetFolder,
  loadFromFolder,
  reconnectFolder,
  syncNow,
  type FolderStatus,
} from '../../storage/device-folder';
import { protectStorage } from '../../storage/library';
import { errorText, plural } from '../../text';
import { $ } from '../../ui/dom';

const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'pas encore';

function describeFolder(state: FolderStatus): string {
  switch (state.status) {
    case 'unsupported':
      return 'Ce navigateur ne sait pas écrire dans un dossier de l’appareil : utiliser « Exporter la bibliothèque » (menu Partitions) pour sauvegarder.';
    case 'none':
      return 'Aucun dossier relié : la bibliothèque n’est que dans le navigateur.';
    case 'needs-permission':
      return `Dossier « ${state.name} » relié, mais Chrome redemande l’autorisation d’y écrire depuis son redémarrage.`;
    case 'ready':
      return `Dossier « ${state.name} » relié · dernière copie : ${when(state.lastSync)}.`;
  }
}

/** Ce que la sauvegarde demande à la page. */
export interface BackupHost {
  showMessage: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
  /** Nombre de partitions de la bibliothèque. */
  count: () => number;
  /** Y a-t-il des partitions ajoutées par l'utilisateur (hors exemples) ? */
  hasUserScores: () => boolean;
}

/** Export, restauration et dossier de l'appareil ; `startFolder` est à appeler une fois la bibliothèque lue. */
export function setupBackup(host: BackupHost): { startFolder: () => Promise<void> } {
  // Sauvegarde : export de toute la bibliothèque, restauration par fusion.
  $('export').addEventListener('click', async () => {
    const { blob, count } = await exportLibrary();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `pianoapp-bibliotheque-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    host.showMessage(`Sauvegarde de ${plural(count, 'partition')} enregistrée : ${link.download} (dossier Téléchargements).`);
  });

  $<HTMLInputElement>('restore').addEventListener('change', async (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const { added, skipped, errors } = await restoreLibrary(file);
      const parts = [`${plural(added, 'partition')} ${added > 1 ? 'ajoutées' : 'ajoutée'}`];
      if (skipped) parts.push(`${skipped} déjà présente${skipped > 1 ? 's' : ''}, laissée${skipped > 1 ? 's' : ''} telle${skipped > 1 ? 's' : ''} quelle${skipped > 1 ? 's' : ''}`);
      if (errors) parts.push(`${errors} illisible${errors > 1 ? 's' : ''}`);
      host.showMessage(`Sauvegarde restaurée : ${parts.join(', ')}.`, errors > 0);
      if (added) void protectStorage();
    } catch (error) {
      host.showMessage(`Restauration impossible : ${errorText(error)}`, true);
    }
    await host.refresh();
  });

  // Dossier de l'appareil : état, choix, reprise de l'accès, rechargement.
  const folderDialog = $<HTMLDialogElement>('folder');

  async function showFolderState(): Promise<FolderStatus> {
    const state = await folderStatus();
    const visible: Record<string, boolean> = {
      'folder-choose': state.status !== 'unsupported',
      'folder-reconnect': state.status === 'needs-permission',
      'folder-sync': state.status === 'ready',
      'folder-load': state.status === 'ready',
      'folder-forget': state.status === 'ready' || state.status === 'needs-permission',
    };
    for (const [id, shown] of Object.entries(visible)) $(id).hidden = !shown;
    $('folder-choose').textContent = state.status === 'none' ? 'Choisir un dossier…' : 'Changer de dossier…';
    $('folder-state').textContent = describeFolder(state);
    // Ligne du bas : état court, et bouton de reprise quand Chrome redemande l'accès.
    const line = $('folder-line');
    line.replaceChildren();
    if (state.status === 'ready') line.textContent = `· copie dans le dossier « ${state.name} » (${when(state.lastSync)})`;
    if (state.status === 'needs-permission') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-button';
      button.textContent = `Reprendre l’accès au dossier « ${state.name} »`;
      button.addEventListener('click', () => void reconnect());
      line.append('· ', button);
    }
    return state;
  }

  const folderError = (error: unknown) => host.showMessage(`Dossier : ${errorText(error)}`, true);

  /** Recharge le dossier dans la bibliothèque, puis y recopie la bibliothèque (ce qui n'était que dans le navigateur). */
  async function loadAndSync(): Promise<void> {
    const { added, skipped, errors } = await loadFromFolder();
    await syncNow();
    await host.refresh();
    const parts = [`${plural(added, 'partition')} ${added > 1 ? 'rechargées' : 'rechargée'} depuis le dossier`];
    if (skipped) parts.push(`${skipped} déjà là`);
    if (errors) parts.push(`${errors} illisible${errors > 1 ? 's' : ''} (fichier absent du dossier ?)`);
    host.showMessage(`${parts.join(', ')}.`, errors > 0);
  }

  async function reconnect(): Promise<void> {
    try {
      if (!(await reconnectFolder())) return void host.showMessage('Accès au dossier refusé.', true);
      await loadAndSync();
    } catch (error) {
      folderError(error);
    }
    await showFolderState();
  }

  $('storage-open').addEventListener('click', async () => {
    await showFolderState();
    folderDialog.showModal();
  });
  $('folder-choose').addEventListener('click', async () => {
    try {
      const name = await chooseFolder();
      if (!name) return;
      // Dossier déjà rempli (autre appareil, données du navigateur effacées) : ses partitions sont ajoutées d'abord.
      await loadAndSync();
      host.showMessage(`Bibliothèque gardée dans le dossier « ${name} » (${plural(host.count(), 'partition')}).`);
    } catch (error) {
      folderError(error);
    }
    await showFolderState();
  });
  $('folder-reconnect').addEventListener('click', () => void reconnect());
  $('folder-sync').addEventListener('click', async () => {
    try {
      await syncNow();
      host.showMessage('Bibliothèque recopiée dans le dossier.');
    } catch (error) {
      folderError(error);
    }
    await showFolderState();
  });
  $('folder-load').addEventListener('click', async () => {
    try {
      await loadAndSync();
    } catch (error) {
      folderError(error);
    }
    await showFolderState();
  });
  $('folder-forget').addEventListener('click', async () => {
    await forgetFolder();
    host.showMessage('Le dossier n’est plus utilisé ; ses fichiers restent sur l’appareil.');
    await showFolderState();
  });

  /**
   * Au démarrage, dossier accessible : bibliothèque du navigateur vide (données effacées, autre appareil) → rechargée
   * depuis le dossier ; sinon le dossier est mis à jour (modifications faites quand il n'était pas accessible).
   */
  async function startFolder(): Promise<void> {
    const state = await showFolderState();
    if (state.status !== 'ready') return;
    try {
      if (!host.hasUserScores() && (await folderScoreCount())) await loadAndSync();
      else await syncNow();
    } catch (error) {
      folderError(error);
    }
    await showFolderState();
  }

  return { startFolder };
}
