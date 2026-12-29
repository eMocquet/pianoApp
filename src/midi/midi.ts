import { errorText } from '../text';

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

/** Délai pendant lequel une note reçue juste après avoir été envoyée au piano est prise pour son écho et ignorée. */
const ECHO_WINDOW_MS = 150;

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
/**
 * Ports MIDI virtuels qui ne sont pas un instrument : « Midi Through » de Linux renvoie tel quel ce qu'il reçoit
 * (envoyer le son du lecteur là donne du silence, et ses échos passeraient pour des touches jouées).
 */
const VIRTUAL_PORT = /\bmidi through\b/i;

function isInstrument(port: MIDIPort): boolean {
  return !VIRTUAL_PORT.test(port.name ?? '');
}

export class MidiInput {
  private access?: MIDIAccess;
  private readonly pressed = new Set<number>();
  private readonly eventListeners = new Set<(event: MidiEvent) => void>();
  private readonly deviceListeners = new Set<(devices: MidiDevice[]) => void>();
  private sustainDown = false;
  /** Filtre posé avant tout le reste (touches de commande) : true = événement gardé pour lui, ni noté ni diffusé. */
  private interceptor?: (event: MidiEvent) => boolean;
  /**
   * Instants des envois récents au piano (horloge performance.now()), par type et par note (« on:60 », « off:60 »),
   * pour reconnaître un écho. Tous sont gardés : la fin d'une note est programmée à l'avance, parfois des secondes
   * après son début.
   */
  private readonly sent = new Map<string, number[]>();

  static get isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
  }

  /**
   * Vrai si Chrome a déjà autorisé le MIDI pour l'app : la connexion peut alors se faire sans clic, à l'ouverture
   * d'une page (sans réponse sûre : faux, et le bouton de connexion reste là).
   */
  static async isAllowed(): Promise<boolean> {
    if (!MidiInput.isSupported || !navigator.permissions) return false;
    try {
      return (await navigator.permissions.query({ name: 'midi' as PermissionName })).state === 'granted';
    } catch {
      return false;
    }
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
        `Accès au MIDI refusé ou impossible : ${errorText(error)}`,
      );
    }
    this.access.addEventListener('statechange', () => this.attachInputs());
    this.attachInputs();
  }

  get devices(): MidiDevice[] {
    if (!this.access) return [];
    return [...this.access.inputs.values()].filter(isInstrument).map((input) => ({
      id: input.id,
      name: input.name ?? 'Appareil MIDI sans nom',
      manufacturer: input.manufacturer ?? '',
      connected: input.state === 'connected',
    }));
  }

  /**
   * Sortie MIDI vers le piano : celle qui porte le nom d'une entrée branchée, sinon la première branchée ; jamais un
   * port virtuel (sans piano, le son passe alors par le piano enregistré).
   */
  private get output(): MIDIOutput | undefined {
    if (!this.access) return undefined;
    const outputs = [...this.access.outputs.values()].filter((output) => output.state === 'connected' && isInstrument(output));
    const inputNames = new Set(this.devices.filter((device) => device.connected).map((device) => device.name));
    return outputs.find((output) => output.name && inputNames.has(output.name)) ?? outputs[0];
  }

  /** Nom de la sortie MIDI utilisée pour faire sonner le piano, s'il y en a une. */
  get outputName(): string | undefined {
    const output = this.output;
    return output ? (output.name ?? 'Appareil MIDI sans nom') : undefined;
  }

  /**
   * Envoie un message MIDI au piano. `at` (horloge performance.now()) le programme à l'avance : le navigateur
   * l'envoie au bon moment, plus régulièrement qu'une minuterie. Renvoie false sans sortie MIDI.
   */
  send(data: number[], at?: number): boolean {
    const output = this.output;
    if (!output) return false;
    output.send(data, at);
    const type = data[0] & 0xf0;
    if (type === NOTE_ON || type === NOTE_OFF) {
      const kind = type === NOTE_ON && data[2] > 0 ? 'on' : 'off';
      const key = `${kind}:${data[1]}`;
      this.sent.set(key, [...(this.sent.get(key) ?? []), at ?? performance.now()]);
    }
    return true;
  }

  /** Vrai si l'événement reçu est l'écho d'une note envoyée au piano au même moment (à ECHO_WINDOW_MS près). */
  private isEcho(event: MidiEvent): boolean {
    if (event.kind === 'sustain') return false;
    const key = `${event.kind === 'note-on' ? 'on' : 'off'}:${event.note}`;
    const times = this.sent.get(key);
    if (!times) return false;
    // Ménage : les envois passés depuis longtemps ne serviront plus.
    const recent = times.filter((time) => time > performance.now() - 5_000);
    if (recent.length) this.sent.set(key, recent);
    else this.sent.delete(key);
    const index = recent.findIndex((time) => Math.abs(event.time - time) < ECHO_WINDOW_MS);
    if (index < 0) return false;
    recent.splice(index, 1); // un envoi n'explique qu'un seul écho
    return true;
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

  /** Pose (ou retire) le filtre des événements, appelé avant les écouteurs : il peut garder un événement pour lui. */
  setInterceptor(interceptor: ((event: MidiEvent) => boolean) | undefined): void {
    this.interceptor = interceptor;
  }

  onDevicesChange(listener: (devices: MidiDevice[]) => void): () => void {
    this.deviceListeners.add(listener);
    return () => this.deviceListeners.delete(listener);
  }

  /** (Ré)abonne chaque entrée ; appelé à la connexion et à chaque branchement ou débranchement. */
  private attachInputs(): void {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) {
      if (!isInstrument(input)) {
        input.onmidimessage = null;
        continue;
      }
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
    // Si le piano renvoie les notes que l'app lui fait jouer, ce ne sont pas des notes jouées : on les ignore.
    if (this.isEcho(event)) return;
    if (this.interceptor?.(event)) return;
    this.deliver(event);
  }

  /** Transmet un événement aux abonnés comme une note jouée, sans passer par l'intercepteur (touche rendue après coup). */
  deliver(event: MidiEvent): void {
    if (event.kind === 'note-on') this.pressed.add(event.note);
    else if (event.kind === 'note-off') this.pressed.delete(event.note);
    else this.sustainDown = event.down;
    for (const listener of this.eventListeners) listener(event);
  }
}
