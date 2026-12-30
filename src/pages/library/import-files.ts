import { showMidiReport } from './midi-settings';
import { importScore, isScoreFile, outOfRangeText, protectStorage } from '../../storage/library';
import type { ScoreEntry, Shelf } from '../../storage/score-entry';
import { plural } from '../../text';
import { $ } from '../../ui/dom';

/** Ce que l'import demande à la page. */
export interface ImportHost {
  shelf: () => Shelf;
  showMessage: (message: string, error?: boolean) => void;
  refresh: () => Promise<void>;
  conversionChanged: (updated: ScoreEntry) => void;
}

/** Import par le menu « Partitions » (fichiers ou dossier) ou par glisser-déposer. */
export function setupImport(host: ImportHost): void {
  // Import de partitions : bouton ou glisser-déposer.
  async function importFiles(files: File[], ignored = 0): Promise<void> {
    if (files.length === 0) {
      if (ignored) host.showMessage(`Aucune partition dans ce dossier (${plural(ignored, 'fichier')} d'un autre format).`, true);
      return;
    }
    const added: string[] = [];
    const converted: ScoreEntry[] = [];
    const duplicates: string[] = [];
    const errors: string[] = [];
    const outOfRange: string[] = [];
    for (const [index, file] of files.entries()) {
      host.showMessage(`Import ${index + 1} / ${files.length} : ${file.name}…`);
      const result = await importScore(file, undefined, host.shelf());
      if (result.status === 'added') {
        added.push(result.entry.title);
        if (result.entry.source === 'midi') converted.push(result.entry);
        if (result.outOfRange) outOfRange.push(`« ${result.entry.title} » : ${outOfRangeText(result.outOfRange)}`);
      }
      else if (result.status === 'duplicate') duplicates.push(`${file.name} (déjà là : « ${result.entry.title} »)`);
      else errors.push(`${file.name} : ${result.message}`);
    }
    const parts = [];
    if (added.length) parts.push(`${plural(added.length, 'partition')} ${added.length > 1 ? 'ajoutées' : 'ajoutée'} : ${added.map((title) => `« ${title} »`).join(', ')}`);
    if (duplicates.length) parts.push(`déjà dans la bibliothèque : ${duplicates.join(', ')}`);
    if (outOfRange.length) parts.push(`à vérifier : ${outOfRange.join(' ; ')}`);
    if (errors.length) parts.push(`illisible${errors.length > 1 ? 's' : ''} : ${errors.join(' ; ')}`);
    if (ignored) parts.push(`${plural(ignored, 'fichier')} d'un autre format ignoré${ignored > 1 ? 's' : ''}`);
    host.showMessage(`${parts.join(' · ')}.`, errors.length > 0 || outOfRange.length > 0);
    if (added.length) void protectStorage().then(host.refresh);
    await host.refresh();
    if (converted.length) await showMidiReport(converted, host.conversionChanged);
  }

  $<HTMLInputElement>('import').addEventListener('change', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    void importFiles([...(input.files ?? [])]);
    input.value = ''; // pour pouvoir réimporter le même fichier
  });

  // Dossier entier (sous-dossiers compris) : seules les partitions sont importées, les autres fichiers ignorés.
  $<HTMLInputElement>('import-folder').addEventListener('change', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    const all = [...(input.files ?? [])];
    const scores = all
      .filter((file) => isScoreFile(file.name))
      .sort((a, b) => a.webkitRelativePath.localeCompare(b.webkitRelativePath, 'fr'));
    input.value = '';
    void importFiles(scores, all.length - scores.length);
  });

  document.addEventListener('dragover', (event) => {
    event.preventDefault();
    document.body.classList.add('dropping');
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget) document.body.classList.remove('dropping');
  });
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    document.body.classList.remove('dropping');
    // Les fichiers d'un autre format sont signalés comme illisibles par l'import.
    void importFiles([...(event.dataTransfer?.files ?? [])]);
  });
}
