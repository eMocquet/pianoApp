import type { MidiEvent, MidiInput } from './midi';

/** Commandes données depuis le piano, sans toucher la tablette. */
export type PianoCommand = 'previous' | 'restart' | 'next' | 'exercise' | 'play' | 'loop' | 'keyboard' | 'focus' | 'weak' | 'mode';

/** Commandes dans l'ordre des touches blanches qui suivent la touche de commande (1re, 2e…). */
export const COMMANDS: { command: PianoCommand; label: string; short: string }[] = [
  { command: 'previous', label: 'mesure précédente', short: '◀ mesure' },
  { command: 'restart', label: 'recommencer', short: 'recommencer' },
  { command: 'next', label: 'mesure suivante', short: 'mesure ▶' },
  { command: 'exercise', label: 'exercice (démarrer, arrêter)', short: 'exercice' },
  { command: 'play', label: 'lecture ou pause', short: 'lecture' },
  { command: 'loop', label: 'boucle sur la mesure (ou la retirer)', short: 'boucle' },
  { command: 'keyboard', label: 'clavier à l’écran (afficher, masquer)', short: 'clavier' },
  { command: 'focus', label: 'mode concentration (partition seule, ou retour)', short: 'concentration' },
  { command: 'weak', label: 'points faibles (boucle sur les mesures les plus ratées)', short: 'points faibles' },
  { command: 'mode', label: 'changer de mode (attente, en mesure), à la même mesure', short: 'changer de mode' },
];

/** Touche de commande par défaut : la0, la plus grave d'un piano de 88 touches. */
export const DEFAULT_COMMAND_KEY = 21;

/** Clé de localStorage de la touche de commande choisie (réglages de l'écran Partition). */
export const COMMAND_KEY_STORAGE = 'pianoApp.commandKey';

/** Touche de commande choisie, sinon celle par défaut. */
export function savedCommandKey(): number {
  return Number(localStorage.getItem(COMMAND_KEY_STORAGE)) || DEFAULT_COMMAND_KEY;
}

const WHITE = new Set([0, 2, 4, 5, 7, 9, 11]);
export const isWhite = (note: number) => WHITE.has(note % 12);

/** Commande donnée par `note` jouée pendant que `key` est tenue : la n-ième touche blanche au-dessus de `key`. */
export function commandFor(key: number, note: number): PianoCommand | undefined {
  if (note <= key || !isWhite(note)) return undefined;
  let rank = 0;
  for (let midi = key + 1; midi <= note; midi++) if (isWhite(midi)) rank++;
  return COMMANDS[rank - 1]?.command;
}

/** Touche blanche qui donne `command` avec la touche de commande `key`. */
export function keyFor(key: number, command: PianoCommand): number {
  const rank = COMMANDS.findIndex((entry) => entry.command === command) + 1;
  let midi = key;
  for (let found = 0; found < rank; ) if (isWhite(++midi)) found++;
  return midi;
}

/**
 * Touches de commande : tant que la touche de commande est tenue, la touche suivante donne une commande au lieu
 * d'une note. Ces touches (et la touche de commande elle-même) sont gardées pour elles : ni jugées, ni montrées.
 * La touche de commande enfoncée puis relâchée seule est une note, rendue à son relâchement.
 */
export class PianoCommands {
  /** Touches enfoncées gardées pour les commandes, dont le relâchement doit être gardé aussi. */
  private readonly swallowed = new Set<number>();
  private held = false;
  /**
   * Touche de commande enfoncée seule (aucune autre touche depuis) : si elle est relâchée ainsi, c'est une note,
   * rendue au relâchement (enfoncement puis relâchement), pour que la0 reste jouable dans une partition.
   */
  private solo?: MidiEvent & { kind: 'note-on' };
  private learning?: (key: number) => void;
  enabled = true;
  commandKey = DEFAULT_COMMAND_KEY;

  constructor(
    private readonly midi: MidiInput,
    private readonly onCommand: (command: PianoCommand) => void,
  ) {
    midi.setInterceptor((event) => this.intercept(event));
  }

  /** La prochaine touche enfoncée devient la touche de commande (et n'est pas jouée). */
  learn(onLearned: (key: number) => void): void {
    this.learning = onLearned;
  }

  cancelLearning(): void {
    this.learning = undefined;
  }

  get isLearning(): boolean {
    return this.learning !== undefined;
  }

  private intercept(event: MidiEvent): boolean {
    if (event.kind === 'sustain') return false;
    if (event.kind === 'note-off') {
      if (event.note === this.commandKey) {
        this.held = false;
        const solo = this.solo;
        this.solo = undefined;
        if (solo) {
          // Relâchée sans autre touche : une note, jugée au relâchement (en mode attente, le moment n'importe pas).
          this.midi.deliver({ ...solo, time: event.time });
          return false;
        }
      }
      return this.swallowed.delete(event.note);
    }
    if (this.learning) {
      const learned = this.learning;
      this.learning = undefined;
      this.commandKey = event.note;
      this.swallowed.add(event.note);
      learned(event.note);
      return true;
    }
    if (!this.enabled) return false;
    if (event.note === this.commandKey) {
      this.held = true;
      this.solo = event;
      return true;
    }
    if (!this.held) return false;
    // Une autre touche pendant que la touche de commande est tenue : c'est une commande, plus une note.
    if (this.solo) {
      this.solo = undefined;
      this.swallowed.add(this.commandKey);
    }
    this.swallowed.add(event.note);
    const command = commandFor(this.commandKey, event.note);
    if (command) this.onCommand(command);
    return true;
  }
}
