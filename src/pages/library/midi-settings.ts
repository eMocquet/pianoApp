import { TIME_SIGNATURES, sixteenthsName, type MeterSuggestion, type TimeSignature } from '../../midi/midi-to-musicxml';
import { convertMidiEntry, setMidiOptions } from '../../storage/library';
import type { ScoreEntry } from '../../storage/score-entry';
import { plural } from '../../text';
import { $ } from '../../ui/dom';

/** Remarques d'une conversion MIDI, en liste. */
function conversionList(entry: ScoreEntry): HTMLElement[] {
  if (!entry.conversionNotes?.length) return [];
  const list = document.createElement('ul');
  for (const remark of entry.conversionNotes) {
    const item = document.createElement('li');
    item.textContent = remark;
    list.append(item);
  }
  return [list];
}

const timeText = (time: TimeSignature) => `${time.beats}/${time.beatType}`;
const pickupText = (units: number) =>
  units ? `levée ${/^\d/.test(sixteenthsName(units)) ? 'de' : 'd’une'} ${sixteenthsName(units)}` : 'sans levée';

/**
 * Remarques d'une conversion MIDI, et réglages de la mesure et de la levée (un MIDI ne dit pas toujours la mesure, et
 * jamais si le morceau commence par une mesure incomplète) : chaque choix reconvertit et enregistre tout de suite ;
 * l'aperçu du début montre où tombent les barres, la suggestion dit quelle mesure colle le mieux aux notes fortes.
 * `onChange` : la fiche a été reconvertie.
 */
export async function conversionBlock(entry: ScoreEntry, onChange: (updated: ScoreEntry) => void): Promise<HTMLElement> {
  const block = document.createElement('div');
  const remarks = document.createElement('div');
  remarks.append(...conversionList(entry));
  block.append(remarks);
  let conversion = await convertMidiEntry(entry);
  if (!conversion) {
    if (entry.source === 'midi') {
      const note = document.createElement('p');
      note.className = 'muted';
      note.textContent = 'Mesure et levée : réimporter le fichier MIDI pour pouvoir les régler (fichier d’origine non gardé à son import).';
      block.append(note);
    }
    return block;
  }

  const timeLabel = document.createElement('label');
  timeLabel.className = 'pickup';
  timeLabel.textContent = 'Mesure ';
  const timeSelect = document.createElement('select');
  timeSelect.add(new Option(conversion.fileTime ? `celle du fichier (${conversion.fileTime})` : 'absente du fichier : 4/4', ''));
  for (const time of TIME_SIGNATURES) timeSelect.add(new Option(timeText(time), timeText(time)));
  timeSelect.value = entry.timeSignature ? timeText(entry.timeSignature) : '';
  timeLabel.append(timeSelect);

  const pickupLabel = document.createElement('label');
  pickupLabel.className = 'pickup';
  pickupLabel.textContent = 'Levée ';
  const pickupSelect = document.createElement('select');
  pickupLabel.append(pickupSelect);
  const fillPickups = (measureUnits: number, value: number) => {
    pickupSelect.replaceChildren(new Option('aucune (commence sur le temps)', '0'));
    for (let units = 1; units < measureUnits; units++) pickupSelect.add(new Option(sixteenthsName(units), String(units)));
    pickupSelect.value = String(value < measureUnits ? value : 0);
  };
  fillPickups(conversion.measureUnits, entry.pickup ?? 0);

  const suggestion = document.createElement('div');
  suggestion.className = 'meter-suggestion';
  const preview = document.createElement('p');
  preview.className = 'pickup-preview';

  const show = (current: NonNullable<typeof conversion>, pickup: number) => {
    preview.textContent = `Début (${timeText(current.time)}, ${pickupText(pickup)}) : ${current.preview}`;
    suggestion.replaceChildren();
    const [best, second] = current.meterSuggestions;
    if (!best) return;
    const text = document.createElement('span');
    const same = (item: MeterSuggestion) => item.beats === current.time.beats && item.beatType === current.time.beatType && item.pickup === pickup;
    const unsure = second && second.score >= 0.95;
    text.textContent =
      `Suggestion d’après les notes fortes : ${timeText(best)}, ${pickupText(best.pickup)}` +
      (unsure ? ` (incertain : ${timeText(second)}, ${pickupText(second.pickup)} presque aussi probable)` : '') +
      (same(best) ? ' : c’est le réglage actuel.' : '.');
    suggestion.append(text);
    if (!same(best)) {
      const apply = document.createElement('button');
      apply.type = 'button';
      apply.textContent = 'Appliquer';
      apply.addEventListener('click', () => void change({ time: { beats: best.beats, beatType: best.beatType }, pickup: best.pickup }));
      suggestion.append(' ', apply);
    }
  };

  let corrected = !!entry.corrected;
  const change = async (options: { time?: TimeSignature | null; pickup?: number }) => {
    if (corrected && !confirm('Cette partition a été corrigée dans l’app. Changer la mesure ou la levée refait la conversion et efface ces corrections. Continuer ?')) {
      timeSelect.value = entry.timeSignature ? timeText(entry.timeSignature) : '';
      pickupSelect.value = String(entry.pickup ?? 0);
      return;
    }
    corrected = false;
    const updated = await setMidiOptions(entry.id, options);
    const again = updated && (await convertMidiEntry(updated));
    if (!updated || !again) return;
    conversion = again;
    timeSelect.value = updated.timeSignature ? timeText(updated.timeSignature) : '';
    fillPickups(again.measureUnits, updated.pickup ?? 0);
    show(again, updated.pickup ?? 0);
    remarks.replaceChildren(...conversionList(updated));
    onChange(updated);
  };
  timeSelect.addEventListener('change', () => {
    const [beats, beatType] = timeSelect.value.split('/').map(Number);
    void change({ time: timeSelect.value ? { beats, beatType } : null });
  });
  pickupSelect.addEventListener('change', () => void change({ pickup: Number(pickupSelect.value) }));

  show(conversion, entry.pickup ?? 0);
  block.append(timeLabel, suggestion, pickupLabel, preview);
  return block;
}

/** Fenêtre montrée après l'import de fichiers MIDI : ce qui a été deviné, partition par partition. */
export async function showMidiReport(converted: ScoreEntry[], onChange: (updated: ScoreEntry) => void): Promise<void> {
  const details = $('midi-details');
  details.replaceChildren();
  // Gros lot (dossier entier) : une ligne repliée par partition, à déplier pour régler sa levée.
  const folded = converted.length > 3;
  if (folded) {
    const intro = document.createElement('p');
    intro.textContent = `${plural(converted.length, 'partition')} : déplier une ligne pour voir ses remarques et régler sa levée (aussi possible plus tard dans « Modifier »).`;
    details.append(intro);
  }
  for (const entry of converted) {
    const label = `« ${entry.title} » (${entry.fileName}, ${plural(entry.measures, 'mesure')})`;
    if (folded) {
      const block = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = label;
      block.append(summary, await conversionBlock(entry, onChange));
      details.append(block);
    } else {
      const heading = document.createElement('h3');
      heading.textContent = label;
      details.append(heading, await conversionBlock(entry, onChange));
    }
  }
  $<HTMLDialogElement>('midi-report').showModal();
}
