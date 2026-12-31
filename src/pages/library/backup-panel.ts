import { exportLibrary, restoreLibrary } from '../../storage/backup';
import {
  chooseFolder,
  folderStatus,
  forgetFolder,
  reconnectFolder,
  sync,
  type FolderStatus,
  type SyncConflict,
  type SyncReport,
} from '../../storage/device-folder';
import { protectStorage } from '../../storage/library';
import { errorText, plural } from '../../text';
import { $ } from '../../ui/dom';

const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'pas encore';

function describeFolder(state: FolderStatus): string {
  switch (state.status) {
    case 'unsupported':
      return 'Ce navigateur ne sait pas écrire dans un dossier de l’appareil (Brave le bloque ; Chrome et Chromium le permettent) : utiliser « Exporter la bibliothèque » (menu Partitions) pour sauvegarder.';
    case 'none':
      return 'Aucun dossier relié : la bibliothèque n’est que dans le navigateur.';
    case 'needs-permission':
      return `Dossier « ${state.name} » relié, mais Chrome redemande l’autorisation d’y écrire depuis son redémarrage.`;
    case 'ready':
      return `Dossier « ${state.name} » relié · dernière synchronisation : ${when(state.lastSync)}.`;
  }
}

/** « Synchronisé : 2 partitions ajoutées, 1 mise à jour. » ; undefined s'il n'y a rien à dire. */
function describeSync({ added, updated, deleted, pending }: SyncReport): string | undefined {
  const parts = [
    added && `${plural(added, 'partition')} ${added > 1 ? 'ajoutées' : 'ajoutée'}`,
    updated && `${updated} ${updated > 1 ? 'mises' : 'mise'} à jour`,
    deleted && `${deleted} ${deleted > 1 ? 'supprimées' : 'supprimée'}`,
    pending && `${pending} pas encore ${pending > 1 ? 'arrivées' : 'arrivée'} dans le dossier`,
  ].filter(Boolean);
  return parts.length ? `Synchronisé : ${parts.join(', ')}.` : undefined;
}

const measuresText = (measures: number[]) => `${plural(measures.length, 'mesure')} ${measures.length > 1 ? 'corrigées' : 'corrigée'}`;

/** Ce que la sauvegarde demande à la page. */
export interface BackupHost {
  showMessage: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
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
  let devices: SyncReport['devices'] = [];

  async function showFolderState(): Promise<FolderStatus> {
    const state = await folderStatus();
    const visible: Record<string, boolean> = {
      'folder-choose': state.status !== 'unsupported',
      'folder-reconnect': state.status === 'needs-permission',
      'folder-sync': state.status === 'ready',
      'folder-forget': state.status === 'ready' || state.status === 'needs-permission',
    };
    for (const [id, shown] of Object.entries(visible)) $(id).hidden = !shown;
    $('folder-choose').textContent = state.status === 'none' ? 'Choisir un dossier…' : 'Changer de dossier…';
    $('folder-state').textContent = describeFolder(state);
    // Ligne du bas : état court, et bouton de reprise quand Chrome redemande l'accès.
    const line = $('folder-line');
    line.replaceChildren();
    if (state.status === 'ready') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-button';
      button.textContent = 'Synchroniser';
      button.addEventListener('click', () => void syncAndTell(true));
      line.append(`· dossier « ${state.name} » synchronisé (${when(state.lastSync)}) · `, button);
    }
    $('folder-devices').textContent = devices.length
      ? `Autres appareils : ${devices.map(({ name, savedAt }) => `${name} (dernier changement reçu : ${when(savedAt)})`).join(', ')}.`
      : 'Aucun autre appareil vu dans ce dossier.';
    $('folder-devices').hidden = state.status !== 'ready';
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

  // Partition corrigée des deux côtés : une question à la fois ; « Plus tard » la repose à la prochaine synchronisation.
  const conflictDialog = $<HTMLDialogElement>('conflict');
  function askConflict(conflict: SyncConflict): Promise<'mine' | 'theirs' | undefined> {
    const at = (iso?: string) => (iso ? `, le ${when(iso)}` : '');
    $('conflict-text').textContent = `« ${conflict.title} » a été corrigée ici et sur l’autre appareil (${conflict.device}). Une seule version peut être gardée, sur tous les appareils.`;
    $('conflict-mine').textContent = `Ici : ${measuresText(conflict.mine)}${at(conflict.mineAt)}`;
    $('conflict-theirs').textContent = `Autre appareil (${conflict.device}) : ${measuresText(conflict.theirs)}${at(conflict.theirsAt)}`;
    conflictDialog.returnValue = '';
    conflictDialog.showModal();
    return new Promise((resolve) =>
      conflictDialog.addEventListener(
        'close',
        () => {
          const answer = conflictDialog.returnValue;
          resolve(answer === 'mine' || answer === 'theirs' ? answer : undefined);
        },
        { once: true },
      ),
    );
  }

  let running = false;
  /** Synchronise avec le dossier et le dit ; `always` : même s'il n'y avait rien à faire (demandé par l'utilisateur). */
  async function syncAndTell(always = false): Promise<void> {
    if (running) return;
    running = true;
    try {
      let report = await sync({ pull: true });
      if (!report) return;
      const choices = new Map<string, 'mine' | 'theirs'>();
      if (report.conflicts.length && !document.querySelector('dialog[open]')) {
        for (const conflict of report.conflicts) {
          const choice = await askConflict(conflict);
          if (choice) choices.set(conflict.id, choice);
        }
      }
      const { added, updated, deleted, pupilGone } = report;
      if (choices.size) report = (await sync({ pull: true, choices })) ?? report;
      if (pupilGone) return location.reload();
      devices = report.devices;
      const total = choices.size ? { ...report, added: added + report.added, updated: updated + report.updated, deleted: deleted + report.deleted } : report;
      if (total.added || total.updated || total.deleted) await host.refresh();
      if (total.added) void protectStorage();
      const waiting = report.conflicts.length ? ` ${plural(report.conflicts.length, 'partition')} corrigée${report.conflicts.length > 1 ? 's' : ''} des deux côtés : version à choisir.` : '';
      const text = describeSync(total) ?? (always || waiting ? 'Synchronisé : rien de nouveau.' : undefined);
      if (text) host.showMessage(text + waiting);
    } catch (error) {
      folderError(error);
    } finally {
      running = false;
      await showFolderState();
    }
  }

  async function reconnect(): Promise<void> {
    try {
      if (!(await reconnectFolder())) return void host.showMessage('Accès au dossier refusé.', true);
      await syncAndTell(true);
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
      // Dossier déjà rempli (autre appareil, données du navigateur effacées) : ses partitions sont reprises.
      await syncAndTell(true);
    } catch (error) {
      folderError(error);
    }
    await showFolderState();
  });
  $('folder-reconnect').addEventListener('click', () => void reconnect());
  $('folder-sync').addEventListener('click', () => void syncAndTell(true));
  $('folder-forget').addEventListener('click', async () => {
    await forgetFolder();
    host.showMessage('Le dossier n’est plus utilisé ; ses fichiers restent sur l’appareil.');
    await showFolderState();
  });

  /** Au démarrage, puis en revenant sur la page (tablette laissée ouverte), au plus une fois par minute. */
  let last = 0;
  async function startFolder(): Promise<void> {
    last = Date.now();
    if ((await showFolderState()).status === 'ready') await syncAndTell();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !last || Date.now() - last < 60_000 || document.querySelector('dialog[open]')) return;
    last = Date.now();
    void syncAndTell();
  });

  return { startFolder };
}
