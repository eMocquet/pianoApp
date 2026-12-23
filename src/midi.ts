/** Réception des notes jouées sur le piano par l'API Web MIDI (Chrome, sur PC et sur Android). */

export type MidiEvent =
  | { kind: 'note-on'; note: number; velocity: number; input: string; time: number }
  | { kind: 'note-off'; note: number; input: string; time: number }
  | { kind: 'sustain'; down: boolean; input: string; time: number };

export interface MidiDevice {
  id: string;
  name: string;
  manufacturer: string;
  connected: boolean;
}

const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const CONTROL_CHANGE = 0xb0;
const SUSTAIN_PEDAL = 64;

/** Décode un message MIDI brut ; undefined pour ce qui ne concerne ni les notes ni la pédale de sustain. */
export function parseMidiMessage(data: Uint8Array, input: string, time: number): MidiEvent | undefined {
  if (data.length < 3) return undefined;
  const type = data[0] & 0xf0;
  const [, value1, value2] = data;
  if (type === NOTE_ON && value2 > 0) return { kind: 'note-on', note: value1, velocity: value2, input, time };
  // Un note-on de vélocité 0 vaut un note-off (beaucoup d'instruments l'envoient ainsi).
  if (type === NOTE_OFF || type === NOTE_ON) return { kind: 'note-off', note: value1, input, time };
  if (type === CONTROL_CHANGE && value1 === SUSTAIN_PEDAL) return { kind: 'sustain', down: value2 >= 64, input, time };
  return undefined;
}

const FRENCH_NAMES = ['do', 'do♯', 'ré', 'ré♯', 'mi', 'fa', 'fa♯', 'sol', 'sol♯', 'la', 'la♯', 'si'];
const ENGLISH_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** Octave en notation scientifique : do central (MIDI 60) = do4 / C4. */
function octaveOf(note: number): number {
  return Math.floor(note / 12) - 1;
}

export function frenchNoteName(note: number): string {
  return `${FRENCH_NAMES[note % 12]}${octaveOf(note)}`;
}

export function englishNoteName(note: number): string {
  return `${ENGLISH_NAMES[note % 12]}${octaveOf(note)}`;
}

/** Pourquoi le MIDI n'est pas disponible, en clair pour l'utilisateur. */
export class MidiUnavailableError extends Error {}

/**
 * Accès aux claviers MIDI branchés : liste des appareils (mise à jour au branchement et au débranchement),
 * notes enfoncées et événements reçus de toutes les entrées.
 */
export class MidiInput {
  private access?: MIDIAccess;
  private readonly pressed = new Set<number>();
  private readonly eventListeners = new Set<(event: MidiEvent) => void>();
  private readonly deviceListeners = new Set<(devices: MidiDevice[]) => void>();
  private sustainDown = false;

  static get isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  /** Demande l'accès au MIDI (Chrome affiche une autorisation la première fois). */
  async connect(): Promise<void> {
    if (!MidiInput.isSupported) {
      throw new MidiUnavailableError("Ce navigateur ne gère pas le MIDI (API Web MIDI) : utiliser Chrome.");
    }
    if (!window.isSecureContext) {
      throw new MidiUnavailableError("Le MIDI n'est disponible qu'en HTTPS ou sur localhost.");
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (error) {
      throw new MidiUnavailableError(
        `Accès au MIDI refusé ou impossible : ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.access.addEventListener('statechange', () => this.attachInputs());
    this.attachInputs();
  }

  get devices(): MidiDevice[] {
    if (!this.access) return [];
    return [...this.access.inputs.values()].map((input) => ({
      id: input.id,
      name: input.name ?? 'Appareil MIDI sans nom',
      manufacturer: input.manufacturer ?? '',
      connected: input.state === 'connected',
    }));
  }

  /** Notes enfoncées en ce moment, en numéros MIDI croissants. */
  get pressedNotes(): number[] {
    return [...this.pressed].sort((a, b) => a - b);
  }

  get isSustainDown(): boolean {
    return this.sustainDown;
  }

  onEvent(listener: (event: MidiEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  onDevicesChange(listener: (devices: MidiDevice[]) => void): () => void {
    this.deviceListeners.add(listener);
    return () => this.deviceListeners.delete(listener);
  }

  /** (Ré)abonne chaque entrée ; appelé à la connexion et à chaque branchement ou débranchement. */
  private attachInputs(): void {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      const name = input.name ?? input.id;
      // Remplacer onmidimessage (plutôt qu'ajouter un écouteur) évite les doublons quand l'état change.
      input.onmidimessage = (message) => {
        if (message.data) this.handle(parseMidiMessage(message.data, name, message.timeStamp));
      };
    }
    const devices = this.devices;
    for (const listener of this.deviceListeners) listener(devices);
  }

  private handle(event: MidiEvent | undefined): void {
    if (!event) return;
    if (event.kind === 'note-on') this.pressed.add(event.note);
    else if (event.kind === 'note-off') this.pressed.delete(event.note);
    else this.sustainDown = event.down;
    for (const listener of this.eventListeners) listener(event);
  }
}
