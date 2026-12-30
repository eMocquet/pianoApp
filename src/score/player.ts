import type { Hand, ScoreView, StepNote } from './score-view';
import type { Metronome, SoundOutput } from '../midi/sound';

/** Mains que joue l'utilisateur ; l'app joue les autres (accompagnement). */
export type MyHands = 'both' | 'right' | 'left';

/** Une note de la main `hand` revient-elle à l'utilisateur ? Sans main connue (une seule portée) : oui. */
export function isMine(hand: Hand | undefined, myHands: MyHands): boolean {
  return myHands === 'both' || !hand || hand === myHands;
}

/** Durée d'une ronde en millisecondes, pour un tempo en noires par minute. */
export function wholeNoteMs(bpm: number): number {
  return (4 * 60_000) / bpm;
}

const VELOCITY = 80;
/** Petit silence avant la note suivante, pour que deux notes identiques successives se détachent. */
const RELEASE_GAP = 0.94;

/** Arpège : écart entre deux notes (en ms), et part de la durée de l'accord qu'il occupe au plus (accords brefs). */
const ROLL_GAP_MS = 50;
const ROLL_SHARE = 0.4;

/** Retard d'une note sur son accord : l'arpège commence sur le temps et s'égrène ensuite. */
function rollDelay({ roll }: StepNote, msPerWhole: number): number {
  if (!roll) return 0;
  return roll.rank * Math.min(ROLL_GAP_MS, (roll.shortestWhole * msPerWhole * ROLL_SHARE) / (roll.count - 1));
}

/** Fait sonner des notes de la partition à l'instant `at` (accords arpégés égrenés) ; renvoie les notes avec leurs instants de début et de fin. */
export function playNotes(
  sound: SoundOutput,
  notes: StepNote[],
  at: number,
  msPerWhole: number,
  velocity = VELOCITY,
): { midi: number; start: number; end: number }[] {
  return notes.map((note) => {
    const end = at + note.durationWhole * msPerWhole * RELEASE_GAP;
    const start = at + rollDelay(note, msPerWhole);
    sound.noteOn(note.midi, velocity, start);
    sound.noteOff(note.midi, end);
    return { midi: note.midi, start, end };
  });
}

/** Avance de programmation : les notes sont envoyées un peu avant leur instant, pour une lecture régulière. */
const LOOKAHEAD_MS = 80;
const TICK_MS = 25;

export interface PlayerState {
  playing: boolean;
  /** Notes qui sonnent en ce moment (pour le clavier virtuel). */
  sounding: number[];
  /** Main de chacune de ces notes, quand la partition a deux portées (couleur par main du clavier). */
  hands: Map<number, Hand>;
}

/**
 * Lecture automatique de la partition au tempo (réglable), à partir du curseur : le curseur avance, la boucle est
 * suivie, et seules les mains qui ne sont pas celles de l'utilisateur sonnent (toutes s'il ne joue pas).
 */
export class Player {
  private playing = false;
  private timer?: number;
  /** Instant prévu du prochain pas (horloge performance.now()). */
  private nextTime = 0;
  /** Le pas sous le curseur a été programmé : le curseur avancera juste avant de programmer le suivant. */
  private stepDone = false;
  private sound?: SoundOutput;
  private readonly sounding = new Map<number, number>();
  private readonly soundingHands = new Map<number, Hand>();
  private readonly uiTimers = new Set<number>();
  /** Mains jouées par l'utilisateur pendant la lecture : l'app ne fait sonner que les autres. */
  myHands: MyHands = 'both';
  /** Facteur de tempo (1 = tempo de la partition). */
  tempoFactor = 1;
  /**
   * Accompagnement seul (mode « en mesure ») : seules les mains qui ne sont pas celles de l'utilisateur sonnent, et
   * rien avec « les deux mains » ; sinon (écoute), « les deux mains » fait tout sonner.
   */
  accompanyOnly = false;
  /**
   * Avec `accompanyOnly` : fait aussi sonner les notes des mains de l'utilisateur, à cette vélocité (douce), pour
   * comparer une prise réécoutée à la partition. Absent : elles ne sonnent pas.
   */
  guideVelocity?: number;
  /** Prévenu de chaque pas programmé : ses notes, son instant et la durée d'une ronde (mode « en mesure »). */
  onStep?: (step: StepNote[], at: number, msPerWhole: number, measure: number) => void;
  private metronome?: Metronome;

  constructor(
    private readonly view: ScoreView,
    private readonly onChange: (state: PlayerState) => void,
  ) {}

  get state(): PlayerState {
    return {
      playing: this.playing,
      sounding: [...this.sounding.keys()].sort((a, b) => a - b),
      hands: new Map(this.soundingHands),
    };
  }

  /**
   * Démarre la lecture à la position du curseur (au début si la partition est terminée). Options, avec un
   * métronome : une mesure de décompte avant la première note, et un tic sur chaque temps pendant le morceau.
   */
  start(sound: SoundOutput, options: { metronome?: Metronome; countIn?: boolean; beats?: boolean } = {}): void {
    if (this.playing || !this.view.isLoaded) return;
    if (this.view.atEnd) this.view.restart();
    this.sound = sound;
    this.metronome = options.beats ? options.metronome : undefined;
    this.playing = true;
    this.stepDone = false; // reprise : le pas sous le curseur est (re)joué
    this.nextTime = performance.now() + 50;
    if (options.countIn && options.metronome) {
      const { beats, beatType } = this.view.timeSignature;
      const beatMs = wholeNoteMs(this.view.currentBpm * this.tempoFactor) / beatType;
      for (let beat = 0; beat < beats; beat++) options.metronome.click(this.nextTime + beat * beatMs, beat === 0);
      this.nextTime += beats * beatMs;
    }
    this.notify();
    this.tick();
  }

  /** Instant prévu (horloge performance.now()) du prochain pas, pour savoir quand le décompte se termine. */
  get startTime(): number {
    return this.nextTime;
  }

  /** Met en pause : le curseur reste où il est, tout ce qui sonne est coupé. */
  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    clearTimeout(this.timer);
    for (const timer of this.uiTimers) clearTimeout(timer);
    this.uiTimers.clear();
    this.sound?.allOff();
    this.sounding.clear();
    this.soundingHands.clear();
    this.notify();
  }

  private tick(): void {
    while (this.playing && this.nextTime - performance.now() < LOOKAHEAD_MS) {
      // Le curseur n'avance qu'ici, au plus LOOKAHEAD_MS avant que le pas suivant sonne : il montre le pas entendu.
      if (this.stepDone) {
        this.view.next();
        this.stepDone = false;
      }
      if (this.view.atEnd) {
        // Fin de partition : on laisse finir le dernier pas avant de s'arrêter.
        this.later(() => this.pause(), this.nextTime);
        return;
      }
      this.playStep(this.nextTime);
    }
    if (this.playing) this.timer = window.setTimeout(() => this.tick(), TICK_MS);
  }

  /** Programme le pas sous le curseur à l'instant `at` et calcule l'instant du pas suivant ; le curseur reste dessus. */
  private playStep(at: number): void {
    const msPerWhole = wholeNoteMs(this.view.currentBpm * this.tempoFactor);
    const step = this.view.currentStep();
    // « Les deux mains » : écoute complète. Sinon l'app ne joue que les mains qui ne sont pas celles de l'utilisateur.
    const notes =
      this.myHands === 'both' && !this.accompanyOnly ? step : step.filter((note) => !isMine(note.hand, this.myHands));
    if (this.sound) {
      playNotes(this.sound, notes, at, msPerWhole).forEach(({ midi, start, end }, index) => {
        const hand = notes[index].hand;
        this.later(() => this.setSounding(midi, end, hand), start);
        this.later(() => this.clearSounding(midi, end), end);
      });
      // Partition en sourdine sous une réécoute : pas affichée sur le clavier (il montre la prise).
      if (this.accompanyOnly && this.guideVelocity) {
        const guide = step.filter((note) => isMine(note.hand, this.myHands));
        playNotes(this.sound, guide, at, msPerWhole, this.guideVelocity);
      }
    }
    for (const beat of this.metronome ? this.view.beatsInStep() : []) {
      this.metronome?.click(at + beat.offset * msPerWhole, beat.downbeat);
    }
    this.onStep?.(step, at, msPerWhole, this.view.currentMeasure);
    this.nextTime = at + this.view.stepLengthWhole() * msPerWhole;
    this.stepDone = true;
    this.notify();
  }

  private setSounding(midi: number, end: number, hand: Hand | undefined): void {
    this.sounding.set(midi, end);
    if (hand) this.soundingHands.set(midi, hand);
    else this.soundingHands.delete(midi);
    this.notify();
  }

  private clearSounding(midi: number, end: number): void {
    if (this.sounding.get(midi) === end) {
      this.sounding.delete(midi);
      this.soundingHands.delete(midi);
    }
    this.notify();
  }

  /** Exécute `action` à l'instant `at` (horloge performance.now()), annulé par la pause. */
  private later(action: () => void, at: number): void {
    const timer = window.setTimeout(() => {
      this.uiTimers.delete(timer);
      if (this.playing) action();
    }, Math.max(0, at - performance.now()));
    this.uiTimers.add(timer);
  }

  private notify(): void {
    this.onChange(this.state);
  }
}
