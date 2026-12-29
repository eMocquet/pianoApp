import { courseProgress } from '../../learning/course';
import { prepareCourseStep, scoreUrl } from '../../learning/course-open';
import { MidiInput, MidiUnavailableError, frenchNoteName } from '../../midi/midi';
import { isWhite } from '../../midi/piano-commands';
import { loadLog } from '../../storage/practice-log';
import { DEFAULT_NAME, currentPupilName, pupilStorage } from '../../storage/pupils';
import { VirtualKeyboard } from '../../ui/keyboard';
import type { ScoreEntry } from '../../storage/score-entry';
import { errorText } from '../../text';

/**
 * Accueil d'un nouvel élève, en haut de la Bibliothèque : connecter le piano, essayer une touche, lancer le premier
 * exercice. Affiché tant que l'élève n'a rien joué, sauf s'il l'a passé ; l'aide peut le remontrer (?accueil).
 */

const DONE_KEY = 'pianoApp.welcome';
const MIDDLE_C = 60;

/** Où est le do du milieu par rapport à la touche jouée. */
export function middleCHint(note: number): string {
  if (note === MIDDLE_C) return 'C’est bien le do du milieu.';
  let whites = 0;
  for (let midi = Math.min(note, MIDDLE_C); midi < Math.max(note, MIDDLE_C); midi++) if (isWhite(midi)) whites++;
  // Juste à côté (do♯) : aucune touche blanche à compter vers la gauche.
  const distance = whites > 1 ? `${whites} touches blanches` : 'juste';
  const side = note > MIDDLE_C ? 'à gauche' : 'à droite';
  return `Le do du milieu est ${distance} ${whites > 1 ? 'plus ' : ''}${side}.`;
}

export class WelcomePanel {
  private readonly midi = new MidiInput();
  private readonly forced = new URLSearchParams(location.search).has('accueil');
  private keyboard?: VirtualKeyboard;
  private entries: ScoreEntry[] = [];
  private lastNote?: number;
  private problem = '';

  constructor(
    private readonly container: HTMLElement,
    private readonly onError: (message: string) => void,
    /** Accueil passé : la page remet ce qu'il remplaçait (la routine du jour). */
    private readonly onSkip: () => void,
  ) {}

  /** Montre ou cache l'accueil d'après les scores et le suivi de pratique ; vrai s'il est montré. */
  render(entries: ScoreEntry[]): boolean {
    this.entries = entries;
    const played = entries.some(({ results }) => results.length > 0) || Object.keys(loadLog()).length > 0;
    const shown = this.forced ? !this.skipped : !played && pupilStorage.getItem(DONE_KEY) !== 'done';
    this.container.hidden = !shown;
    if (shown && !this.keyboard) this.build();
    return shown;
  }

  private skipped = false;

  private build(): void {
    const name = currentPupilName();
    this.container.innerHTML = `
      <div class="course welcome">
        <div class="welcome-head">
          <h2></h2>
          <button type="button" class="welcome-skip">Passer l’accueil</button>
        </div>
        <ol class="welcome-steps">
          <li data-step="connect"><strong>Connecter le piano</strong><p role="status"></p><button type="button">Connecter le piano</button></li>
          <li data-step="note"><strong>Essayer une touche</strong><p role="status"></p><div class="welcome-keyboard"></div></li>
          <li data-step="exercise"><strong>Jouer le premier exercice</strong><p></p><button type="button">Commencer</button></li>
        </ol>
      </div>`;
    // Nom écrit par l'utilisateur : posé en texte.
    this.container.querySelector('h2')!.textContent = name === DEFAULT_NAME ? 'Bienvenue !' : `Bienvenue ${name} !`;
    this.keyboard = new VirtualKeyboard(this.container.querySelector<HTMLElement>('.welcome-keyboard')!, 36, 84);
    this.container.querySelector('.welcome-skip')!.addEventListener('click', () => {
      this.skipped = true;
      pupilStorage.setItem(DONE_KEY, 'done');
      this.container.hidden = true;
      this.onSkip();
    });
    this.button('connect').addEventListener('click', () => void this.connect());
    this.button('exercise').addEventListener('click', () => void this.start());
    this.midi.onDevicesChange(() => this.update());
    this.midi.onEvent((event) => {
      if (event.kind === 'note-on') this.lastNote = event.note;
      this.update();
    });
    this.update();
    // Piano déjà autorisé pour l'app : connecté sans clic.
    void MidiInput.isAllowed().then((allowed) => (allowed ? this.connect() : undefined));
  }

  private step(name: string): HTMLElement {
    return this.container.querySelector<HTMLElement>(`[data-step="${name}"]`)!;
  }
  private button(step: string): HTMLButtonElement {
    return this.step(step).querySelector('button')!;
  }

  private async connect(): Promise<void> {
    this.button('connect').disabled = true;
    this.problem = '';
    try {
      await this.midi.connect();
      if (!this.midi.devices.some(({ connected }) => connected)) {
        this.problem = 'Piano non détecté : vérifie qu’il est allumé et que le câble est branché.';
      }
    } catch (error) {
      this.problem = error instanceof MidiUnavailableError ? error.message : String(error);
    }
    this.button('connect').disabled = false;
    this.update();
  }

  private update(): void {
    const piano = this.midi.devices.find(({ connected }) => connected);
    const heard = !!piano && this.lastNote !== undefined;
    const first = courseProgress(this.entries).next?.step;
    const texts = {
      connect: piano
        ? `Connecté : ${piano.name}.`
        : this.problem || 'Allume le piano et branche son câble USB, puis touche le bouton et accepte la demande de Chrome.',
      note: heard
        ? `Le piano répond : ${frenchNoteName(this.lastNote!)}. ${middleCHint(this.lastNote!)}`
        : 'Joue le do du milieu, en bleu ci-dessous : n’importe quelle touche suffit pour vérifier la liaison.',
      exercise: first
        ? `${first.title}, ${first.detail}. En mode attente : la partition attend que tu trouves chaque note, sans se presser.`
        : 'Tous les exercices du parcours sont acquis.',
    };
    const done = { connect: !!piano, note: heard, exercise: false };
    // Étape à faire maintenant : la première qui ne l'est pas ; son bouton est en vert.
    const current = (['connect', 'note', 'exercise'] as const).find((name) => !done[name]);
    for (const name of ['connect', 'note', 'exercise'] as const) {
      const item = this.step(name);
      item.classList.toggle('done', done[name]);
      item.classList.toggle('current', name === current);
      const line = item.querySelector('p')!;
      if (line.textContent !== texts[name]) line.textContent = texts[name];
      item.querySelector('button')?.classList.toggle('primary', name === current);
    }
    this.button('connect').hidden = !!piano;
    this.button('exercise').hidden = !first;
    this.keyboard!.update({
      expected: !heard ? [MIDDLE_C] : [],
      pressed: this.midi.pressedNotes,
      isCorrect: () => true,
    });
  }

  private async start(): Promise<void> {
    const { levels, next } = courseProgress(this.entries);
    const level = next && levels.find(({ steps }) => steps.includes(next));
    if (!next || !level) return;
    const button = this.button('exercise');
    button.disabled = true;
    try {
      const { id } = await prepareCourseStep(next, level);
      pupilStorage.setItem('pianoApp.exercise', 'attente'); // premier essai sans tempo
      location.assign(scoreUrl(id));
    } catch (error) {
      button.disabled = false;
      this.onError(`Exercice impossible à ouvrir : ${errorText(error)}`);
    }
  }
}
