import { MidiInput, MidiUnavailableError } from '../midi/midi';

/**
 * Bouton « Connecter le piano » des pages d'entraînement : connexion au toucher, ou sans clic si une page précédente
 * l'a déjà obtenue ; nom du piano sur le bouton, erreur dans la ligne d'état.
 */
export function setupPianoButton(midi: MidiInput, button: HTMLButtonElement, status: HTMLElement, onConnected?: () => void): void {
  const connect = async () => {
    button.disabled = true;
    status.classList.remove('error');
    try {
      await midi.connect();
      const connected = midi.devices.filter((device) => device.connected);
      button.textContent = connected.length ? `Piano : ${connected[0].name}` : 'Aucun piano détecté';
      button.disabled = connected.length > 0;
      onConnected?.();
    } catch (error) {
      status.textContent = error instanceof MidiUnavailableError ? error.message : String(error);
      status.classList.add('error');
      button.disabled = false;
    }
  };
  button.addEventListener('click', () => void connect());
  void MidiInput.isAllowed().then((allowed) => (allowed ? connect() : undefined));
}
