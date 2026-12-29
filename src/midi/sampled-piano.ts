import type { SoundOutput } from './sound';
import { base } from '../ui/dom';

/**
 * Piano enregistré (un vrai Yamaha C5, voir public/piano/LICENCE.txt), quand aucun piano n'est branché. Une note sur
 * trois est enregistrée ; les autres viennent de la plus proche, jouée un peu plus vite ou plus lentement.
 */

const LOWEST = 21;
const HIGHEST = 108;
const STEP = 3;
/** Force de frappe des enregistrements : au-delà plus fort et plus brillant, en deçà plus doux et plus sourd. */
const RECORDED_VELOCITY = 80;
/** Au-dessus, les cordes d'un piano n'ont pas d'étouffoir : la note continue après le relâchement. */
const LAST_DAMPER = 88;
/** Temps d'extinction d'une note relâchée, et de tout le son à l'arrêt, en secondes. */
const RELEASE = 0.09;
const CUT = 0.03;

type Samples = Map<number, AudioBuffer>;
let samples: Promise<Samples> | undefined;

/** Charge et décode les notes, une fois par page ; un échec (réseau) sera retenté à l'appel suivant. */
export function loadSamples(): Promise<Samples> {
  samples ??= (async () => {
    // Contexte sans sortie : décode sans attendre un geste de l'utilisateur.
    const decoder = new OfflineAudioContext(2, 1, 48_000);
    const notes = Array.from({ length: (HIGHEST - LOWEST) / STEP + 1 }, (_, index) => LOWEST + index * STEP);
    return new Map(
      await Promise.all(
        notes.map(async (note) => {
          const response = await fetch(`${base}piano/${note}.ogg`);
          if (!response.ok) throw new Error(`son ${note} introuvable`);
          return [note, await decoder.decodeAudioData(await response.arrayBuffer())] as const;
        }),
      ),
    );
  })();
  samples.catch(() => (samples = undefined));
  return samples;
}

interface Voice {
  midi: number;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

export class SampledPiano implements SoundOutput {
  readonly label = 'piano enregistré';
  private readonly context = new AudioContext();
  private readonly master: AudioNode;
  /** Tout ce qui sonne ou va sonner, notes déjà relâchées comprises. */
  private readonly live = new Set<Voice>();
  /** Touches enfoncées, et notes relâchées que la pédale tient encore. */
  private readonly held = new Map<number, Voice>();
  private readonly pedalled = new Set<Voice>();
  private pedal = false;

  constructor(private readonly samples: Samples) {
    // Les accords s'additionnent : un limiteur évite la saturation.
    const limiter = this.context.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 20;
    limiter.connect(this.context.destination);
    const volume = this.context.createGain();
    volume.gain.value = 0.8;
    volume.connect(limiter);
    this.master = volume;
  }

  /** À appeler depuis un geste de l'utilisateur (clic) : les navigateurs n'autorisent le son qu'après. */
  resume(): Promise<void> {
    return this.context.resume();
  }

  private audioTime(at: number): number {
    return this.context.currentTime + Math.max(0, (at - performance.now()) / 1000);
  }

  noteOn(midi: number, velocity: number, at: number): void {
    const root = LOWEST + STEP * Math.round((Math.min(Math.max(midi, LOWEST), HIGHEST) - LOWEST) / STEP);
    const buffer = this.samples.get(root);
    if (!buffer) return;
    // Même touche refrappée : la corde repart, l'ancien son s'éteint.
    const before = this.held.get(midi);
    if (before) this.release(before, at);
    for (const voice of this.pedalled) if (voice.midi === midi) this.release(voice, at);

    const force = Math.max(velocity, 1) / RECORDED_VELOCITY;
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 2 ** ((midi - root) / 12);
    const tone = this.context.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = Math.min(20_000, 9_000 * force ** 1.5 + 600);
    const gain = this.context.createGain();
    gain.gain.value = force ** 1.4;
    source.connect(tone).connect(gain).connect(this.master);
    source.start(this.audioTime(at));
    const voice = { midi, source, gain };
    source.onended = () => {
      gain.disconnect();
      this.live.delete(voice);
      this.pedalled.delete(voice);
      if (this.held.get(midi) === voice) this.held.delete(midi);
    };
    this.live.add(voice);
    this.held.set(midi, voice);
  }

  noteOff(midi: number, at: number): void {
    const voice = this.held.get(midi);
    if (!voice) return;
    this.held.delete(midi);
    if (this.pedal) this.pedalled.add(voice);
    else if (midi <= LAST_DAMPER) this.release(voice, at);
  }

  sustain(down: boolean, at: number): void {
    this.pedal = down;
    if (down) return;
    for (const voice of this.pedalled) if (voice.midi <= LAST_DAMPER) this.release(voice, at);
    this.pedalled.clear();
  }

  allOff(): void {
    // Aussi les fins de notes programmées loin à l'avance : la pause coupe tout de suite.
    for (const voice of this.live) this.release(voice, performance.now(), CUT);
    this.held.clear();
    this.pedalled.clear();
    this.pedal = false;
  }

  private release(voice: Voice, at: number, fade = RELEASE): void {
    const end = this.audioTime(at);
    voice.gain.gain.cancelScheduledValues(end);
    voice.gain.gain.setTargetAtTime(0, end, fade);
    voice.source.stop(end + fade * 8);
    this.pedalled.delete(voice);
  }
}
