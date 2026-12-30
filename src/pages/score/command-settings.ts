import { frenchNoteName, type MidiInput } from '../../midi/midi';
import { COMMANDS, COMMAND_KEY_STORAGE, PianoCommands, savedCommandKey, type PianoCommand } from '../../midi/piano-commands';
import { commandKeyboardSvg } from '../../ui/command-keyboard';
import { $ } from '../../ui/dom';
import { showToast } from './toast';

const ENABLED_KEY = 'pianoApp.pianoCommands';

/**
 * Touches de commande du piano (tenir la touche de commande, la0 par défaut, puis une touche blanche au-dessus) et leurs
 * réglages : activées ou non, choix de la touche, rappel des commandes.
 */
export function setupPianoCommands(midi: MidiInput, run: (command: PianoCommand) => void): void {
  const commands = new PianoCommands(midi, run);
  const enabledBox = $<HTMLInputElement>('piano-commands');
  const keyButton = $<HTMLButtonElement>('command-key');
  commands.enabled = enabledBox.checked = localStorage.getItem(ENABLED_KEY) !== 'off';
  commands.commandKey = savedCommandKey();

  const show = () => {
    const key = commands.commandKey;
    keyButton.textContent = commands.isLearning ? 'Enfoncer une touche du piano…' : `Touche : ${frenchNoteName(key)}`;
    keyButton.classList.toggle('active', commands.isLearning);
    const help = $('command-help');
    help.hidden = !commands.enabled;
    // Miniature du clavier : la touche à tenir et les touches numérotées, avec leur commande.
    const legend = COMMANDS.map(({ short }, index) => `<b>${index + 1}</b> ${short}`).join(' · ');
    help.innerHTML = `${commandKeyboardSvg(key, { labels: false })}<span>Tenir <strong>${frenchNoteName(key)}</strong> (en orange) puis la touche numérotée :<br>${legend}</span>`;
  };
  enabledBox.addEventListener('change', () => {
    commands.enabled = enabledBox.checked;
    localStorage.setItem(ENABLED_KEY, enabledBox.checked ? 'on' : 'off');
    show();
  });
  keyButton.addEventListener('click', () => {
    if (commands.isLearning) commands.cancelLearning();
    else
      commands.learn((key) => {
        localStorage.setItem(COMMAND_KEY_STORAGE, String(key));
        show();
        showToast(`Touche de commande : ${frenchNoteName(key)}`);
      });
    show();
  });
  show();
}
