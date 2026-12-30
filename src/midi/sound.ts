import type { MidiInput } from './midi';
import { SampledPiano, loadSamples } from './sampled-piano';

/** Une façon de faire sonner des notes. Les instants sont sur l'horloge performance.now(), en millisecondes. */
export interface SoundOutput {
  /** Nom affiché : « piano (Digital Piano) », « piano enregistré » ou « synthétiseur ». */
  readonly label: string;
  noteOn(midi: number, velocity: number, at: number): void;
  noteOff(midi: number, at: number): void;
  /** Pédale forte (réécoute d'une prise) ; sans effet sur le synthétiseur de secours. */
  sustain?(down: boolean, at: number): void;
  /** Coupe tout ce qui sonne (pause, arrêt). */
  allOff(): void;
}

/** Le vrai son du piano : les notes lui sont renvoyées par sa prise MIDI. */
export class PianoSound implements SoundOutput {
  private readonly sounding = new Set<number>();
  /** Notes déjà envoyées au piano pour un instant à venir (arpège, avance de la lecture) : numéro → instant. */
  private readonly upcoming = new Map<number, number>();

  constructor(private readonly midi: MidiInput) {}

  get label(): string {
    return `piano (${this.midi.outputName ?? '?'})`;
  }

  noteOn(midi: number, velocity: number, at: number): void {
    this.midi.send([0x90, midi, velocity], at);
    this.sounding.add(midi);
    const now = performance.now();
    for (const [note, start] of this.upcoming) if (start < now) this.upcoming.delete(note);
    this.upcoming.set(midi, at);
  }

  noteOff(midi: number, at: number): void {
    this.midi.send([0x80, midi, 0], at);
    this.sounding.delete(midi);
  }

  sustain(down: boolean, at: number): void {
    this.midi.send([0xb0, 64, down ? 127 : 0], at);
  }

  allOff(): void {
    const now = performance.now();
    for (const midi of this.sounding) this.midi.send([0x80, midi, 0], now);
    this.sounding.clear();
    this.midi.send([0xb0, 64, 0], now); // pédale relevée (réécoute arrêtée pédale enfoncée)
    this.midi.send([0xb0, 123, 0], now); // « All Notes Off » : aussi celles dont la fin est programmée plus tard
    // Un envoi programmé ne s'annule pas : la note est relâchée aussitôt jouée.
    for (const [midi, start] of this.upcoming) if (start >= now) this.midi.send([0x80, midi, 0], start + 1);
    this.upcoming.clear();
  }
}

interface Voice {
  oscillators: OscillatorNode[];
  gain: GainNode;
}

/**
 * Synthétiseur de dernier secours (Web Audio), si le piano enregistré ne se charge pas : son simple, attaque franche
 * puis décroissance, pour rappeler une corde frappée.
 */
export class SynthSound implements SoundOutput {
  readonly label = 'synthétiseur';
  private readonly context = new AudioContext();
  private readonly master: GainNode;
  private readonly voices = new Map<number, Voice>();

  constructor() {
    this.master = this.context.createGain();
    this.master.gain.value = 0.25;
    this.master.connect(this.context.destination);
  }

  /** À appeler depuis un geste de l'utilisateur (clic) : les navigateurs n'autorisent le son qu'après. */
  resume(): Promise<void> {
    return this.context.resume();
  }

  private audioTime(at: number): number {
    return this.context.currentTime + Math.max(0, (at - performance.now()) / 1000);
  }

  noteOn(midi: number, velocity: number, at: number): void {
    this.stopVoice(midi, at);
    const start = this.audioTime(at);
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const peak = 0.15 + (velocity / 127) * 0.6;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(peak * 0.35, start + 0.6);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 4);
    gain.connect(this.master);
    // Fondamentale en triangle, plus une octave discrète en sinus : un peu de brillance sans dureté.
    const oscillators = [
      { type: 'triangle' as const, ratio: 1, level: 1 },
      { type: 'sine' as const, ratio: 2, level: 0.3 },
    ].map(({ type, ratio, level }) => {
      const oscillator = this.context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = frequency * ratio;
      const partial = this.context.createGain();
      partial.gain.value = level;
      oscillator.connect(partial).connect(gain);
      oscillator.start(start);
      oscillator.stop(start + 4.1);
      return oscillator;
    });
    this.voices.set(midi, { oscillators, gain });
  }

  noteOff(midi: number, at: number): void {
    this.stopVoice(midi, at);
  }

  private stopVoice(midi: number, at: number): void {
    const voice = this.voices.get(midi);
    if (!voice) return;
    const end = this.audioTime(at);
    voice.gain.gain.cancelScheduledValues(end);
    voice.gain.gain.setTargetAtTime(0, end, 0.04); // relâchement doux, sans clic
    for (const oscillator of voice.oscillators) {
      try {
        oscillator.stop(end + 0.3);
      } catch {
        // déjà arrêté
      }
    }
    this.voices.delete(midi);
  }

  allOff(): void {
    const now = performance.now();
    for (const midi of [...this.voices.keys()]) this.stopVoice(midi, now);
  }
}

/**
 * Métronome (Web Audio, toujours sur la tablette ou le PC, même quand le piano joue) : un « tic » court et aigu,
 * plus fort et plus aigu sur le premier temps de la mesure.
 */
export class Metronome {
  private context?: AudioContext;

  /** À appeler depuis un geste de l'utilisateur, comme pour le synthétiseur. */
  async resume(): Promise<void> {
    this.context ??= new AudioContext();
    await this.context.resume();
  }

  click(at: number, downbeat: boolean): void {
    const context = this.context;
    if (!context) return;
    const start = context.currentTime + Math.max(0, (at - performance.now()) / 1000);
    const oscillator = context.createOscillator();
    oscillator.type = 'square';
    oscillator.frequency.value = downbeat ? 1760 : 1320;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(downbeat ? 0.18 : 0.1, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.05);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.06);
  }
}

/** Attente avant de charger d'avance le piano enregistré : le temps qu'un vrai piano déjà autorisé se connecte. */
const PRELOAD_MS = 1500;

/**
 * Choisit le son : le piano s'il est branché avec une sortie MIDI, sinon le piano enregistré, sinon (enregistrements
 * impossibles à charger) le synthétiseur.
 */
export class SoundChooser {
  private piano: PianoSound;
  private recorded?: SampledPiano;
  private synth?: SynthSound;

  constructor(private readonly midi: MidiInput) {
    this.piano = new PianoSound(midi);
    window.setTimeout(() => {
      if (!this.midi.outputName) void loadSamples().catch(() => undefined);
    }, PRELOAD_MS);
  }

  /** À appeler depuis un geste de l'utilisateur, avant de jouer : prépare le son de l'app si c'est lui qui servira. */
  async prepare(): Promise<SoundOutput> {
    if (this.midi.outputName) return this.piano;
    try {
      this.recorded ??= new SampledPiano(await loadSamples());
    } catch {
      // pas d'enregistrements : synthétiseur
    }
    const sound = this.current;
    if (sound instanceof SynthSound || sound instanceof SampledPiano) await sound.resume();
    return sound;
  }

  /** Nom du son qui servira, sans le créer (il demande un geste de l'utilisateur). */
  get label(): string {
    if (this.midi.outputName) return this.piano.label;
    return `${this.synth && !this.recorded ? this.synth.label : 'piano enregistré'} (piano non branché)`;
  }

  get current(): SoundOutput {
    if (this.midi.outputName) return this.piano;
    if (this.recorded) return this.recorded;
    this.synth ??= new SynthSound();
    return this.synth;
  }
}
