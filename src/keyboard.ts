/** Clavier de piano dessiné en SVG : touches à jouer, touches enfoncées, justes ou fausses. */

const SVG_NS = 'http://www.w3.org/2000/svg';
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const WHITE_WIDTH = 24;
const WHITE_HEIGHT = 120;
const BLACK_WIDTH = 14;
const BLACK_HEIGHT = 76;
const MIDDLE_C = 60;

export const PIANO_LOWEST = 21; // la0
export const PIANO_HIGHEST = 108; // do8

/** Vrai si la note existe sur un piano de 88 touches (la0 à do8), comme le Yamaha P-45. */
export const isOnPiano = (midi: number) => midi >= PIANO_LOWEST && midi <= PIANO_HIGHEST;

const isBlack = (midi: number) => BLACK_PITCH_CLASSES.has(midi % 12);

export interface KeyboardState {
  /** Touches à jouer (bleu). */
  expected?: number[];
  /** Main qui doit jouer chaque touche à jouer : sa couleur remplace le bleu (couleur par main). */
  hands?: Map<number, 'right' | 'left'>;
  /** Touches enfoncées en ce moment. */
  pressed?: number[];
  /**
   * Dit si une touche enfoncée est juste (vert) ou fausse (rouge). Par défaut : juste si elle est à jouer.
   * Sans touche à jouer ni règle donnée, une touche enfoncée est seulement grisée.
   */
  isCorrect?: (midi: number) => boolean;
}

export class VirtualKeyboard {
  private readonly keys = new Map<number, SVGRectElement>();
  /** État affiché de chaque touche (classe : expected, expected-right, pressed, correct…, ou vide). */
  private readonly states = new Map<number, string>();
  private readonly svg: SVGSVGElement;

  constructor(
    container: HTMLElement,
    lowest = PIANO_LOWEST,
    highest = PIANO_HIGHEST,
  ) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    this.svg = svg;
    svg.classList.add('keyboard');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Clavier de piano');

    // Touches blanches d'abord, noires ensuite : les noires sont dessinées par-dessus.
    let whiteIndex = 0;
    const blacks: [number, number][] = [];
    for (let midi = lowest; midi <= highest; midi++) {
      if (isBlack(midi)) {
        blacks.push([midi, whiteIndex * WHITE_WIDTH - BLACK_WIDTH / 2]);
        continue;
      }
      this.addKey(svg, midi, whiteIndex * WHITE_WIDTH, WHITE_WIDTH, WHITE_HEIGHT, 'white');
      if (midi === MIDDLE_C) this.addMiddleCMark(svg, whiteIndex * WHITE_WIDTH);
      whiteIndex++;
    }
    for (const [midi, x] of blacks) this.addKey(svg, midi, x, BLACK_WIDTH, BLACK_HEIGHT, 'black');

    svg.setAttribute('viewBox', `0 0 ${whiteIndex * WHITE_WIDTH} ${WHITE_HEIGHT}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    container.append(svg);
  }

  update({ expected = [], hands, pressed = [], isCorrect }: KeyboardState): void {
    const expectedSet = new Set(expected);
    const pressedSet = new Set(pressed);
    const judge = isCorrect ?? (expectedSet.size ? (midi: number) => expectedSet.has(midi) : undefined);
    for (const [midi, key] of this.keys) {
      const down = pressedSet.has(midi);
      const toPlay = expectedSet.has(midi) && !down;
      const hand = toPlay ? hands?.get(midi) : undefined;
      let state = '';
      if (toPlay) state = hand ? `expected-${hand}` : 'expected';
      else if (down) state = !judge ? 'pressed' : judge(midi) ? 'correct' : 'wrong';
      // Seules les touches dont l'état change sont retouchées : appelé à chaque note pendant la lecture.
      if (this.states.get(midi) === state) continue;
      const previous = this.states.get(midi);
      if (previous) key.classList.remove(previous);
      if (state) key.classList.add(state);
      this.states.set(midi, state);
    }
  }

  /** Rend le clavier tactile : `listener` reçoit la touche touchée (ou cliquée). */
  onPress(listener: (midi: number) => void): void {
    this.svg.classList.add('playable');
    this.svg.addEventListener('pointerdown', (event) => {
      const midi = Number((event.target as Element).getAttribute('data-midi'));
      if (!midi) return;
      event.preventDefault();
      listener(midi);
    });
  }

  private addKey(svg: SVGSVGElement, midi: number, x: number, width: number, height: number, color: string): void {
    const key = document.createElementNS(SVG_NS, 'rect');
    key.setAttribute('x', String(x));
    key.setAttribute('y', '0');
    key.setAttribute('width', String(width));
    key.setAttribute('height', String(height));
    key.setAttribute('rx', color === 'white' ? '3' : '2');
    key.classList.add('key', color);
    key.dataset.midi = String(midi);
    svg.append(key);
    this.keys.set(midi, key);
  }

  /** Petit repère sous le do central. */
  private addMiddleCMark(svg: SVGSVGElement, x: number): void {
    const mark = document.createElementNS(SVG_NS, 'circle');
    mark.setAttribute('cx', String(x + WHITE_WIDTH / 2));
    mark.setAttribute('cy', String(WHITE_HEIGHT - 10));
    mark.setAttribute('r', '3');
    mark.classList.add('middle-c');
    svg.append(mark);
  }
}

