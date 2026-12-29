import type { MyHands } from '../score/player';
import { pupilStorage } from '../storage/pupils';

/**
 * Prise : ce que l'utilisateur a joué pendant un exercice en mesure, avec de quoi le rejouer en phase avec la
 * partition (point de départ, boucle, mains, tempo de chaque pas). Sans affichage ni son.
 */
export interface Take {
  date: string;
  /** Départ au curseur : sa position (rondes depuis le début, sans reprise) ; absent = début (de la boucle). */
  startTime?: number;
  loop?: { from: number; to: number };
  myHands: MyHands;
  metronome: boolean;
  /** Jouée à tempo constant (changements de tempo de la partition non suivis). */
  steadyTempo?: boolean;
  /** Tempo aux pas où il change (montée de tempo) : [rang du pas, facteur] ; le premier est au pas 0. */
  tempo: [number, number][];
  /**
   * Événements : [instant en ms depuis le premier pas, note MIDI (ou PEDAL pour la pédale), vélocité (0 = relâchée)].
   * Le premier pas suit la mesure de décompte : un instant négatif tombe pendant le décompte.
   */
  events: [number, number, number][];
  /** Fin de la prise, en ms depuis le premier pas. */
  end: number;
  /** Partition jouée jusqu'au bout (sinon arrêtée en route, ou boucle). */
  finished: boolean;
  /** Justesse du passage complet, s'il est allé au bout. */
  accuracy?: number;
}

/** « Note » des événements de pédale (forte). */
export const PEDAL = -1;
/** En dessous, la prise n'est pas gardée (exercice lancé puis arrêté aussitôt). */
export const MIN_NOTES = 3;
const STORAGE_KEY = 'pianoApp.takes';
/** Nombre de partitions dont la dernière prise est gardée (les plus récentes). */
const MAX_SCORES = 10;

/** Facteur de tempo du pas de rang `step`. */
export function factorAt(take: Pick<Take, 'tempo'>, step: number): number {
  let factor = take.tempo[0]?.[1] ?? 1;
  for (const [from, value] of take.tempo) {
    if (from > step) break;
    factor = value;
  }
  return factor;
}

/** Nombre de notes jouées (enfoncées) dans la prise. */
export function notesIn(take: Pick<Take, 'events'>): number {
  return take.events.filter(([, note, velocity]) => note !== PEDAL && velocity > 0).length;
}

/** Enregistreur d'une prise : on lui donne les pas et les événements au fil de l'exercice. */
export class TakeRecorder {
  private readonly events: Take['events'] = [];
  private readonly tempo: Take['tempo'] = [];

  constructor(
    private readonly startedAt: number,
    private readonly settings: Pick<Take, 'startTime' | 'loop' | 'myHands' | 'metronome' | 'steadyTempo'>,
  ) {}

  /** Pas de rang `step` joué au facteur `factor`. */
  step(step: number, factor: number): void {
    if (this.tempo.at(-1)?.[1] !== factor) this.tempo.push([step, factor]);
  }

  /** Événement à l'instant `time` (horloge performance.now()). */
  event(time: number, note: number, velocity: number): void {
    this.events.push([Math.round(time - this.startedAt), note, velocity]);
  }

  /** La prise, ou rien si elle est trop courte pour valoir une réécoute. */
  finish(time: number, result: { finished: boolean; accuracy?: number }): Take | undefined {
    const take: Take = {
      date: new Date().toISOString(),
      ...this.settings,
      tempo: this.tempo.length ? [...this.tempo] : [[0, 1]],
      events: [...this.events],
      end: Math.round(time - this.startedAt),
      ...result,
    };
    return notesIn(take) >= MIN_NOTES ? take : undefined;
  }
}

type Stored = Record<string, Take>;

function readAll(): Stored {
  try {
    return (JSON.parse(pupilStorage.getItem(STORAGE_KEY) ?? '{}') as Stored) ?? {};
  } catch {
    return {};
  }
}

/** Dernière prise gardée pour une partition. */
export function loadTake(scoreId: string): Take | undefined {
  return readAll()[scoreId];
}

/** Garde la prise comme dernière de la partition ; seules les MAX_SCORES partitions les plus récentes sont gardées. */
export function saveTake(scoreId: string, take: Take): void {
  const all = readAll();
  all[scoreId] = take;
  const kept = Object.entries(all)
    .sort(([, a], [, b]) => b.date.localeCompare(a.date))
    .slice(0, MAX_SCORES);
  try {
    pupilStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Mémoire pleine : la prise reste utilisable jusqu'à la fermeture de la page.
  }
}
