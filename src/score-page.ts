import './style.css';
import { trackPractice } from './practice-log';
import { MidiInput, MidiUnavailableError, frenchNoteName } from './midi';
import { VirtualKeyboard } from './keyboard';
import { ScreenAwake } from './screen-awake';
import { homeLink, icon, labelled, setIcon } from './icons';
import { Player, type MyHands, type PlayerState } from './player';
import { Practice, type PracticeReport, type PracticeState } from './practice';
import { Metronome, SoundChooser } from './sound';
import { COMMANDS, COMMAND_KEY_STORAGE, PianoCommands, savedCommandKey, type PianoCommand } from './piano-commands';
import { commandKeyboardSvg } from './command-keyboard';
import { TempoPractice, type TempoReport, type TempoState } from './tempo-practice';
import { DEFAULT_LADDER, nextTempo } from './tempo-ladder';
import { loadTake, saveTake, type Take } from './take';
import type { DynamicJudgement, DynamicsSummary } from './dynamics';
import { STUDY_STEPS, REQUIRED_STREAK, skipStep, startStudy, stepTempo, studyPass, type StudyState } from './study-path';
import { activeStep, showRoutineBar } from './routine-session';
import { courseStepOf, meetsGoal, missingForGoal } from './course';
import { ScoreView, type NoteNames, type RenderTimings } from './score-view';
import { bestAccuracy, getFile, getScore, updateScore, type ExerciseMode, type ScoreResult, type ScoreSettings, weakSpot } from './library';
import { pupilStorage } from './pupils';

const base = import.meta.env.BASE_URL;
/** Partition ouverte : son identifiant dans la bibliothèque, passé dans l'adresse (partition.html?id=…). */
const scoreId = new URLSearchParams(location.search).get('id') ?? '';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');
// Mise en page pleine hauteur : la partition occupe l'espace entre le bloc du haut et le clavier, et y défile.
document.body.classList.add('score-page');

app.innerHTML = `
  <div class="topbar">
  <header class="toolbar">
    ${homeLink()}
    <span class="menu-anchor">
      <button id="menu-toggle" type="button" class="icon-button" ${labelled('Menu', 'Menu : piano, noms des notes, couleur par main, réglages, aide')} aria-haspopup="menu" aria-expanded="false" aria-controls="menu">${icon('menu')}<span id="menu-badge" class="icon-badge" hidden></span></button>
      <span id="menu" class="menu-panel" role="menu" hidden>
        <button id="connect" type="button" class="menu-item" role="menuitem">${icon('plug')}<span class="menu-label">Connecter le piano</span></button>
        <span class="menu-separator" role="separator"></span>
        <button id="names" type="button" class="menu-item" role="menuitem" title="Aucun, do ré mi, C D E">${icon('names')}<span class="menu-label">Noms des notes</span><kbd>N</kbd></button>
        <button id="hands" type="button" class="menu-item" role="menuitemcheckbox" aria-checked="false" title="Main droite en bleu, main gauche en violet">${icon('hands')}<span class="menu-label">Couleur par main</span><kbd>M</kbd></button>
        <button id="study" type="button" class="menu-item" role="menuitem" title="Apprendre le passage en boucle étape par étape : main droite, main gauche, deux mains lentement, puis jusqu'au tempo">${icon('study')}<span class="menu-label">Parcours d'étude</span></button>
        <button id="weak-spot" type="button" class="menu-item" role="menuitem" title="Met en boucle les mesures les plus ratées de tes derniers passages et lance l'exercice">${icon('weak')}<span class="menu-label">Points faibles</span><kbd>W</kbd></button>
        <button id="replay" type="button" class="menu-item" role="menuitem" title="Réécouter ta dernière prise en mesure, avec le curseur, l'accompagnement et les couleurs">${icon('replay')}<span class="menu-label">Réécouter ma prise</span><kbd>R</kbd></button>
        <button id="loop-toggle" type="button" class="menu-item" role="menuitem" aria-expanded="false" title="Boucle, main jouée, exercice, métronome, touches de commande, tempo, son">${icon('settings')}<span class="menu-label">Réglages</span><kbd>B</kbd></button>
        <span class="menu-separator" role="separator"></span>
        <a class="menu-item" role="menuitem" href="${base}aide.html#partition">${icon('help')}<span class="menu-label">Aide</span><kbd>?</kbd></a>
      </span>
    </span>
    <span class="separator"></span>
    <button id="reset" type="button" class="icon-button" ${labelled('Début', 'Début (Origine)')}>${icon('first')}</button>
    <button id="prev" type="button" class="icon-button" ${labelled('Précédent', 'Précédent (←)')}>${icon('previous')}</button>
    <button id="next" type="button" class="icon-button" ${labelled('Suivant', 'Suivant (→ ou Espace)')}>${icon('next')}</button>
    <span class="separator"></span>
    <button id="zoom-out" type="button" class="icon-button" ${labelled('Zoom arrière', 'Zoom arrière (-)')}>${icon('zoomOut')}</button>
    <span id="zoom" class="value"></span>
    <button id="zoom-in" type="button" class="icon-button" ${labelled('Zoom avant', 'Zoom avant (+)')}>${icon('zoomIn')}</button>
    <span class="separator"></span>
    <button id="keyboard-toggle" type="button" class="icon-button" ${labelled('Clavier à l’écran', "Afficher ou masquer le clavier à l'écran, pour lire la partition sans aide (K)")} aria-pressed="true">${icon('keyboard')}</button>
    <button id="focus-toggle" type="button" class="icon-button" ${labelled('Mode concentration', 'Mode concentration : partition seule, sans barre ni clavier (F)')}>${icon('focus')}</button>
    <span class="separator"></span>
    <button id="practice" type="button" class="icon-button" ${labelled('Mode attente', 'Exercice : connecter le piano d’abord')} disabled>${icon('target')}</button>
    <button id="practice-measure" type="button" class="icon-button" ${labelled('En mesure', 'Exercice : connecter le piano d’abord')} disabled>${icon('metronome')}</button>
    <button id="play" type="button" class="icon-button" ${labelled('Lecture', 'Lecture automatique avec le son (P)')}>${icon('play')}</button>
    <span class="toolbar-status" role="status"><span id="status-timings" class="status-timings"></span><span id="status-position" class="status-position">Chargement…</span></span>
  </header>
  <div id="loop-panel" class="subbar" hidden>
    <span class="group">
      <span>Boucle : mesures</span>
      <input id="loop-from" type="number" inputmode="numeric" min="1" value="1" aria-label="Première mesure" />
      <button id="loop-from-cursor" type="button" title="Première mesure = mesure du curseur">A = curseur</button>
      <span>à</span>
      <input id="loop-to" type="number" inputmode="numeric" min="1" value="1" aria-label="Dernière mesure" />
      <button id="loop-to-cursor" type="button" title="Dernière mesure = mesure du curseur">B = curseur</button>
      <span id="loop-count" class="muted"></span>
      <button id="loop-apply" type="button">Activer</button>
    </span>
    <label class="group">Je joue :
      <select id="my-hands">
        <option value="both">les deux mains</option>
        <option value="right">main droite (l'app joue la gauche)</option>
        <option value="left">main gauche (l'app joue la droite)</option>
      </select>
    </label>
    <span class="group">
      <label>Exercice :
        <select id="exercise">
          <option value="attente">mode attente</option>
          <option value="mesure">en mesure</option>
        </select>
      </label>
      <label title="Tic sur chaque temps pendant le mode en mesure (le décompte d'une mesure a toujours lieu)">
        <input id="metronome" type="checkbox" checked /> métronome
      </label>
      <label title="Mode attente : après une fausse note, la partition revient au début de la mesure">
        <input id="restart-on-wrong" type="checkbox" /> reprendre la mesure après une faute
      </label>
      <label title="Compare la force de frappe aux nuances écrites (p, mf, f, crescendo…), si la partition en porte">
        <input id="dynamics" type="checkbox" checked /> juger les nuances
      </label>
      <label title="Réécoute d'une prise : les notes de la partition sonnent doucement sous ton jeu, pour entendre les écarts">
        <input id="replay-guide" type="checkbox" /> réécoute avec la partition en sourdine
      </label>
    </span>
    <span class="group">
      <label title="Tenir la touche de commande du piano, puis enfoncer une touche blanche au-dessus pour donner un ordre">
        <input id="piano-commands" type="checkbox" checked /> touches de commande
      </label>
      <button id="command-key" type="button" title="Choisir la touche de commande en l'enfonçant sur le piano"></button>
    </span>
    <span class="group">
      <label>Tempo : <input id="tempo" type="range" min="50" max="120" step="5" value="100" /></label>
      <span id="tempo-value" class="value"></span>
      <label title="En mesure, avec une boucle : le tempo monte d'un palier (5 %) après chaque passage réussi (90 % ou plus), redescend sous 70 %">
        <input id="ladder" type="checkbox" /> monter jusqu'à
      </label>
      <select id="ladder-target" aria-label="Tempo visé">
        ${[70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120].map((v) => `<option value="${v}">${v} %</option>`).join('')}
      </select>
    </span>
    <span class="group">Son : <span id="sound-label"></span></span>
    <p id="command-help" class="command-help muted"></p>
  </div>
  <div id="study-bar" class="study-bar" hidden>
    <ol id="study-steps" class="study-steps"></ol>
    <span id="study-text" class="study-text"></span>
    <button id="study-resume" type="button">Reprendre</button>
    <button id="study-skip" type="button" title="Passer à l'étape suivante sans la valider">Passer</button>
    <button id="study-quit" type="button" title="Quitter le parcours d'étude">Quitter</button>
  </div>
  <div id="routine-bar" hidden></div>
  <div id="exercise-bar" class="exercise-bar" hidden>
    <span id="exercise-modes" class="exercise-modes" role="group" aria-label="Mode de l'exercice">
      <button id="mode-attente" type="button">${icon('target')}Mode attente</button>
      <button id="mode-mesure" type="button">${icon('metronome')}En mesure</button>
    </span>
    <button id="exercise-connect" type="button" class="primary">${icon('plug')}<span>Connecter le piano</span></button>
    <button id="exercise-go" type="button" class="primary">${icon('play')}<span id="exercise-go-text">Commencer</span></button>
    <button id="exercise-restart" type="button">${icon('first')}Depuis le début</button>
    <button id="exercise-pause" type="button">${icon('pause')}<span id="exercise-pause-text">Pause</span></button>
    <span id="exercise-hint" class="exercise-hint"></span>
    <p id="practice-status" class="practice-status" role="status" hidden></p>
  </div>
  </div>
  <p id="status" class="status" role="status"></p>
  <p id="toast" class="toast" role="status" hidden></p>
  <button id="focus-exit" type="button" class="focus-exit" ${labelled('Quitter le mode concentration', 'Quitter le mode concentration (F ou Échap)')}>${icon('focusExit')}</button>
  <dialog id="report" class="report" aria-labelledby="report-title">
    <h2 id="report-title"></h2>
    <p id="report-accuracy" class="report-accuracy"></p>
    <p id="report-details" class="muted"></p>
    <p id="report-dynamics" class="report-dynamics" hidden></p>
    <p id="report-best" class="report-best"></p>
    <div id="report-measures"></div>
    <div class="report-actions">
      <button id="report-restart" type="button">Recommencer</button>
      <button id="report-weak" type="button" title="Met en boucle les mesures les plus ratées de tes derniers passages">${icon('weak')}Points faibles</button>
      <button id="report-replay" type="button" title="Réécouter ce que tu viens de jouer (R)">${icon('replay')}Réécouter</button>
      <button id="report-close" type="button">Fermer</button>
    </div>
  </dialog>
  <main id="score" class="score"></main>
  <footer id="keyboard" class="keyboard-dock"></footer>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const zoomLabel = $<HTMLSpanElement>('zoom');
const view = new ScoreView($<HTMLElement>('score'));
const midi = new MidiInput();
// Temps de pratique compté sur cette partition (notes jouées au piano).
trackPractice(midi, () => (scoreId ? { kind: 'score', id: scoreId } : undefined));
const connectButton = $<HTMLButtonElement>('connect');
// Deux boutons d'exercice : mode attente (cible) et en mesure (métronome), chacun devient « Arrêter » pendant le sien.
const practiceButton = $<HTMLButtonElement>('practice');
const measureButton = $<HTMLButtonElement>('practice-measure');
const practiceStatus = $<HTMLParagraphElement>('practice-status');
// Exercice choisi (mode attente ou en mesure), commun à toutes les partitions : lui seul écrit la ligne d'état.
const EXERCISE_KEY = 'pianoApp.exercise';
let exercise: ExerciseMode = pupilStorage.getItem(EXERCISE_KEY) === 'mesure' ? 'mesure' : 'attente';
const practice = new Practice(view, midi, showPractice);
const keyboard = new VirtualKeyboard($<HTMLElement>('keyboard'));
const sounds = new SoundChooser(midi);
practice.sound = () => sounds.current;
const playButton = $<HTMLButtonElement>('play');
const player = new Player(view, showPlayer);
const metronome = new Metronome();
// Écran gardé allumé (voir updateAwake) : déclaré tôt, les rappels du lecteur et des exercices s'en servent.
const AWAKE_IDLE_MS = 5 * 60_000;
const awake = new ScreenAwake();
let lastNoteAt = Date.now();
let wasExercising = false;
const tempo = new TempoPractice(view, midi, player, showTempo);

/**
 * Le lecteur prévient à chaque pas, chaque début et chaque fin de note : l'affichage (bouton, clavier, barre) est
 * redessiné au plus une fois par image, sinon la tablette saccadait pendant la lecture.
 */
let playerFrame = 0;
function showPlayer(state: PlayerState): void {
  if (!state.playing) tempo.playerStopped();
  updateAwake();
  if (playerFrame) return;
  playerFrame = requestAnimationFrame(() => {
    playerFrame = 0;
    // Pendant le mode en mesure, le lecteur tourne pour l'exercice : le bouton Lecture n'est pas « en pause ».
    const listening = player.state.playing && !tempo.state.active;
    setIcon(playButton, listening ? 'pause' : 'play', listening ? 'Pause' : 'Lecture', listening ? 'Pause (P)' : 'Lecture automatique avec le son (P)');
    playButton.classList.toggle('active', listening);
    showStatus();
  });
}

/** Écrit un texte seulement s'il change : une écriture identique refait quand même la mise en page de la barre. */
function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

async function togglePlay(): Promise<void> {
  if (tempo.state.active) {
    tempo.stop();
    return;
  }
  if (player.state.playing) {
    player.pause();
    return;
  }
  if (practice.state.active) practice.stop();
  player.start(await sounds.prepare()); // préparer le son dans le geste de l'utilisateur (clic, touche)
}
playButton.addEventListener('click', () => void togglePlay());

// Mains jouées par l'utilisateur et tempo, propres à chaque partition (gardés dans la bibliothèque).
const myHandsSelect = $<HTMLSelectElement>('my-hands');
const tempoInput = $<HTMLInputElement>('tempo');
function applyMyHands(hands: MyHands): void {
  myHandsSelect.value = hands;
  player.myHands = practice.myHands = tempo.myHands = hands;
  practice.syncToCursor();
}
function applyTempo(percent: number): void {
  tempoInput.value = String(percent);
  player.tempoFactor = practice.tempoFactor = percent / 100;
  showStatus();
}
myHandsSelect.addEventListener('change', () => applyMyHands(myHandsSelect.value as MyHands));
tempoInput.addEventListener('input', () => applyTempo(Number(tempoInput.value)));

// Montée de tempo en boucle (mode en mesure) : réglage commun à toutes les partitions.
const LADDER_KEY = 'pianoApp.tempoLadder';
const ladderBox = $<HTMLInputElement>('ladder');
const ladderTarget = $<HTMLSelectElement>('ladder-target');
{
  const saved = JSON.parse(pupilStorage.getItem(LADDER_KEY) ?? '{}') as { on?: boolean; target?: number };
  ladderBox.checked = !!saved.on;
  ladderTarget.value = String(saved.target ?? DEFAULT_LADDER.target);
}
function saveLadder(): void {
  pupilStorage.setItem(LADDER_KEY, JSON.stringify({ on: ladderBox.checked, target: Number(ladderTarget.value) }));
}
ladderBox.addEventListener('change', saveLadder);
ladderTarget.addEventListener('change', saveLadder);
let ladderPass = 0;
/** Fin d'un passage de boucle en mesure : tempo du passage suivant selon sa justesse. */
function climbTempo(state: TempoState): void {
  if (state.replaying) return; // une réécoute rejoue les tempos de la prise
  if (!state.active || !state.loopPass || state.loopPass <= 1) {
    ladderPass = state.loopPass ?? 0;
    return;
  }
  if (state.loopPass === ladderPass || state.lastPassAccuracy === undefined) return;
  ladderPass = state.loopPass;
  if (study) return studyLoopPass(state.lastPassAccuracy);
  if (!ladderBox.checked) return;
  const current = Math.round(player.tempoFactor * 100);
  const { tempo: next, change } = nextTempo(current, state.lastPassAccuracy, {
    ...DEFAULT_LADDER,
    target: Number(ladderTarget.value),
  });
  if (change === 'same') return;
  if (next !== current) applyTempo(next);
  showToast(
    change === 'goal'
      ? `Passage à ${state.lastPassAccuracy} % au tempo visé (${current} %) : bravo !`
      : `Passage à ${state.lastPassAccuracy} % : tempo ${current} → ${next} %`,
  );
}

// Noms des notes : non → do ré mi → C D E, choix gardé d'une visite à l'autre.
const NAMES_KEY = 'pianoApp.noteNames';
const NAMES_CYCLE: NoteNames[] = ['off', 'fr', 'en'];
const NAMES_LABELS: Record<NoteNames, string> = { off: 'aucun', fr: 'do ré mi', en: 'C D E' };
const namesButton = $<HTMLButtonElement>('names');
/** Libellé d'une entrée du menu ☰. */
const menuLabel = (item: HTMLElement) => item.querySelector<HTMLSpanElement>('.menu-label')!;
function applyNoteNames(names: NoteNames): void {
  view.setNoteNames(names);
  menuLabel(namesButton).textContent = `Noms des notes : ${NAMES_LABELS[names]}`;
  pupilStorage.setItem(NAMES_KEY, names);
}
function cycleNoteNames(): void {
  applyNoteNames(NAMES_CYCLE[(NAMES_CYCLE.indexOf(view.noteNamesMode) + 1) % NAMES_CYCLE.length]);
}
namesButton.addEventListener('click', cycleNoteNames);

// Couleur par main, choix gardé d'une visite à l'autre.
const HANDS_KEY = 'pianoApp.handColors';
const handsButton = $<HTMLButtonElement>('hands');
function applyHandColors(on: boolean): void {
  view.setHandColors(on);
  handsButton.setAttribute('aria-checked', String(on));
  pupilStorage.setItem(HANDS_KEY, on ? 'on' : 'off');
  refreshKeyboard();
}
const toggleHandColors = () => applyHandColors(!view.handColorsOn);

// Clavier à l'écran : masqué pour travailler la lecture de la partition (choix gardé d'une visite à l'autre).
const KEYBOARD_KEY = 'pianoApp.showKeyboard';
const keyboardButton = $<HTMLButtonElement>('keyboard-toggle');
function applyKeyboard(shown: boolean): void {
  document.body.classList.toggle('keyboard-hidden', !shown);
  keyboardButton.classList.toggle('active', shown);
  keyboardButton.setAttribute('aria-pressed', String(shown));
  pupilStorage.setItem(KEYBOARD_KEY, shown ? 'on' : 'off');
}
function toggleKeyboard(): void {
  const shown = document.body.classList.contains('keyboard-hidden');
  applyKeyboard(shown);
  showToast(shown ? 'Clavier affiché' : 'Clavier masqué : lecture de la partition seule');
}
keyboardButton.addEventListener('click', toggleKeyboard);
applyKeyboard(pupilStorage.getItem(KEYBOARD_KEY) !== 'off');

// Mode concentration : partition seule (barre, lignes d'état et clavier masqués), pour lire et jouer sans rien
// d'autre à l'écran ; les touches de commande du piano restent actives, le bouton discret en haut à droite en sort.
// Le réglage du clavier n'est pas touché : il revient tel quel en sortant. Pas gardé d'une visite à l'autre.
function toggleFocus(): void {
  const on = document.body.classList.toggle('focus-mode');
  closeMenu();
  showToast(on ? 'Mode concentration : F, Échap ou le bouton en haut à droite pour en sortir' : 'Mode concentration terminé');
}
$('focus-toggle').addEventListener('click', toggleFocus);
$('focus-exit').addEventListener('click', toggleFocus);

// Menu ☰ : ce qui sert moins souvent (bibliothèque, piano, noms des notes, couleur par main, réglages, aide).
const menuToggle = $<HTMLButtonElement>('menu-toggle');
const menu = $<HTMLElement>('menu');
function closeMenu(): void {
  menu.hidden = true;
  menuToggle.setAttribute('aria-expanded', 'false');
}
menuToggle.addEventListener('click', () => {
  menu.hidden = !menu.hidden;
  menuToggle.setAttribute('aria-expanded', String(!menu.hidden));
  if (!menu.hidden) menu.querySelector<HTMLElement>('.menu-item')?.focus();
});
// Un choix referme le menu (sauf la couleur et les noms, pour enchaîner) ; un toucher ailleurs aussi.
menu.addEventListener('click', (event) => {
  const item = (event.target as HTMLElement).closest('.menu-item');
  if (item && item !== namesButton && item !== handsButton) closeMenu();
});
document.addEventListener('pointerdown', (event) => {
  if (!menu.hidden && !(event.target as HTMLElement).closest('.menu-anchor')) closeMenu();
});

// Boucle sur un passage : panneau sous la barre d'outils.
const loopToggle = $<HTMLButtonElement>('loop-toggle');
const loopPanel = $<HTMLDivElement>('loop-panel');
const loopFrom = $<HTMLInputElement>('loop-from');
const loopTo = $<HTMLInputElement>('loop-to');
const loopApply = $<HTMLButtonElement>('loop-apply');

function showLoop(): void {
  const loop = view.loop;
  // Boucle active : dite dans le menu, et ses mesures en petit à côté de l'icône ☰.
  menuLabel(loopToggle).textContent = loop ? `Réglages · boucle ${loop.from}–${loop.to}` : 'Réglages';
  const badge = $('menu-badge');
  badge.hidden = !loop;
  badge.textContent = loop ? `${loop.from}–${loop.to}` : '';
  $('menu-toggle').setAttribute('aria-label', loop ? `Menu, boucle mesures ${loop.from} à ${loop.to}` : 'Menu');
  loopApply.textContent = loop ? 'Désactiver' : 'Activer';
  loopApply.classList.toggle('active', !!loop);
  const { first, last } = view.measureRange;
  loopFrom.min = loopTo.min = String(first);
  loopFrom.max = loopTo.max = String(last);
  $('loop-count').textContent = `(${first} à ${last})`;
  if (loop) {
    loopFrom.value = String(loop.from);
    loopTo.value = String(loop.to);
  }
}

function toggleLoopPanel(): void {
  loopPanel.hidden = !loopPanel.hidden;
  loopToggle.setAttribute('aria-expanded', String(!loopPanel.hidden));
  if (!loopPanel.hidden && !view.loop) {
    // Proposition par défaut : 4 mesures à partir de celle du curseur.
    const from = view.currentMeasure;
    loopFrom.value = String(from);
    loopTo.value = String(Math.min(from + 3, view.measureRange.last));
  }
  showLoop();
}

function changeLoop(range: { from: number; to: number } | undefined): void {
  // Boucle changée à la main pendant un parcours : il ne vaut plus pour ce passage.
  if (study && !studySettingLoop && (range?.from !== study.from || range?.to !== study.to)) {
    finishStudy();
    showToast('Boucle changée : parcours d’étude arrêté', 2500);
  }
  tempo.stop();
  view.setLoop(range);
  if (practice.state.active) practice.restartLoop();
  else if (range) view.goToMeasure(view.loop!.from);
  showLoop();
  showStatus();
}

loopToggle.addEventListener('click', toggleLoopPanel);
$('loop-from-cursor').addEventListener('click', () => {
  loopFrom.value = String(view.currentMeasure);
  if (view.loop) changeLoop({ from: view.currentMeasure, to: view.loop.to });
});
$('loop-to-cursor').addEventListener('click', () => {
  loopTo.value = String(view.currentMeasure);
  if (view.loop) changeLoop({ from: view.loop.from, to: view.currentMeasure });
});
loopApply.addEventListener('click', () => {
  changeLoop(view.loop ? undefined : { from: Number(loopFrom.value), to: Number(loopTo.value) });
});
// Bornes modifiées pendant que la boucle est active : appliquées tout de suite.
for (const input of [loopFrom, loopTo]) {
  input.addEventListener('change', () => {
    if (view.loop) changeLoop({ from: Number(loopFrom.value), to: Number(loopTo.value) });
  });
}
handsButton.addEventListener('click', toggleHandColors);
applyHandColors(pupilStorage.getItem(HANDS_KEY) === 'on');
const savedNames = pupilStorage.getItem(NAMES_KEY) as NoteNames | null;
applyNoteNames(savedNames && NAMES_CYCLE.includes(savedNames) ? savedNames : 'off');

/**
 * Touches à jouer : en mode attente, celles qui restent à trouver, une touche enfoncée étant juste si elle fait partie
 * du pas en cours ; sinon les notes sous le curseur.
 */
function refreshKeyboard(): void {
  const tempoState = tempo.state;
  if (tempoState.active) {
    // En mesure : touches attendues dans leur fenêtre de jeu ; touche enfoncée verte si elle vient d'être jugée juste.
    const pressed = tempoState.replaying ? tempo.replayPressed : midi.pressedNotes;
    const { notes, hands } = tempo.expectedNow();
    keyboard.update({
      expected: notes,
      hands: view.handColorsOn ? hands : undefined,
      pressed,
      isCorrect: (note) => tempo.wasHit(note),
    });
    return;
  }
  if (player.state.playing) {
    // Couleur par main : chaque note qui sonne prend la couleur de la main qui la joue.
    const { sounding, hands } = player.state;
    keyboard.update({ expected: sounding, hands: view.handColorsOn ? hands : undefined, pressed: midi.pressedNotes });
    return;
  }
  const state = practice.state;
  const step = view.currentStep();
  // Couleur par main : chaque touche à jouer prend la couleur de la main qui la joue.
  const hands = view.handColorsOn
    ? new Map(step.flatMap((note) => (note.hand ? [[note.midi, note.hand] as const] : [])))
    : undefined;
  if (state.active && !state.finished) {
    const inStep = new Set(state.stepNotes);
    keyboard.update({ expected: state.remaining, hands, pressed: midi.pressedNotes, isCorrect: (note) => inStep.has(note) });
  } else {
    keyboard.update({ expected: step.map((note) => note.midi), hands, pressed: midi.pressedNotes });
  }
}
midi.onEvent(refreshKeyboard);

/**
 * Écran gardé allumé pendant la lecture et pendant un exercice (mode attente, en mesure), mais pas pour un exercice
 * laissé en plan : sans note jouée depuis AWAKE_IDLE_MS, la tablette suit à nouveau son réglage de veille (reliée au
 * piano, elle ne charge pas).
 */
function updateAwake(): void {
  const active = practice.state.active || tempo.state.active;
  // Un exercice qui démarre compte comme une activité : les 5 minutes partent de là.
  if (active && !wasExercising) lastNoteAt = Date.now();
  wasExercising = active;
  const exercising = active && Date.now() - lastNoteAt < AWAKE_IDLE_MS;
  awake.set(player.state.playing || exercising);
}
midi.onEvent((event) => {
  if (event.kind === 'note-on') lastNoteAt = Date.now();
  updateAwake();
});
window.setInterval(updateAwake, 30_000);

let timingsText = '';

function showStatus(): void {
  refreshKeyboard();
  const percent = Math.round(player.tempoFactor * 100);
  setText($('tempo-value'), `${percent} % (♩ = ${Math.round(view.currentBpm * player.tempoFactor)})`);
  setText($('sound-label'), sounds.label);
  setText(zoomLabel, `${Math.round(view.zoom * 100)} %`);
  if (!view.isLoaded) return;
  scheduleSave();
  // Dans la barre du haut, à droite : temps mesurés (cachés si la barre est étroite) et mesure du curseur.
  showExerciseBar();
  setText($('status-timings'), timingsText);
  setText($('status-position'), view.atEnd ? 'fin de la partition' : `mesure ${view.currentMeasure}`);
}

const reportDialog = $<HTMLDialogElement>('report');
let reportShown = false;

const formatDuration = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
};

/** « 1 fausse note », « 2 fausses notes » : pluriel donné quand il ne suffit pas d'ajouter un s. */
const plural = (count: number, word: string, words = `${word}s`) => `${count} ${count > 1 ? words : word}`;

/**
 * Fenêtre de fin de morceau : pourcentage, détails et mesures à retravailler (chacune mise en boucle d'un clic, qui
 * relance l'exercice).
 */
function openReport(options: {
  mode: ExerciseMode;
  accuracy: number;
  details: string[];
  measures: { measure: number; label: string }[];
  dynamics?: DynamicsSummary;
}): void {
  const { accuracy } = options;
  $('report-title').textContent = accuracy >= 95 ? 'Excellent !' : accuracy >= 80 ? 'Bien joué !' : 'Morceau terminé';
  $('report-accuracy').textContent = `${accuracy} %`;
  const details = $('report-details');
  details.replaceChildren(
    ...options.details.flatMap((line, index) => (index ? [document.createElement('br'), line] : [line])),
  );
  const dynamics = $('report-dynamics');
  dynamics.hidden = !options.dynamics;
  dynamics.textContent = options.dynamics ? describeDynamics(options.dynamics) : '';
  const measures = $('report-measures');
  measures.innerHTML = '';
  if (options.measures.length === 0) {
    measures.innerHTML = '<p>Aucune mesure à retravailler.</p>';
  } else {
    const intro = document.createElement('p');
    intro.textContent = 'Mesures à retravailler (un clic pour les mettre en boucle) :';
    measures.append(intro);
    for (const { measure, label } of options.measures.slice(0, 5)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rework';
      button.textContent = `Mesure ${measure} — ${label}`;
      button.addEventListener('click', () => {
        reportDialog.close();
        changeLoop({ from: measure, to: measure });
        void startExercise(options.mode);
      });
      measures.append(button);
    }
  }
  $('report-best').textContent = '';
  $('report-replay').hidden = options.mode !== 'mesure'; // seul le mode en mesure enregistre une prise
  reportMode = options.mode;
  reportDialog.showModal();
}

let reportMode: ExerciseMode = 'attente';
const PARTIAL_TEXT = 'Commencé en cours de partition : non enregistré.';

const VERDICT_TEXT = { ok: '✓', soft: 'trop doux', loud: 'trop fort' } as const;

/** Bilan des nuances : « Nuances : 78 % à la bonne force · p 58 (visé 50) trop fort · f 86 ✓ … ». */
function describeDynamics(summary: DynamicsSummary): string {
  const levels = summary.levels.map(({ label, mean, target, verdict }) =>
    verdict === 'ok' ? `${label} ${mean} ✓` : `${label} ${mean} (visé ${target}) ${VERDICT_TEXT[verdict]}`,
  );
  const flat = summary.flat.map(([soft, loud]) => ` Pas de différence nette entre ${soft} et ${loud} : creuse le contraste.`);
  return `Nuances : ${summary.okPercent} % des notes à la bonne force · ${levels.join(' · ')}.${flat.join('')}`;
}

/** Nuance de la dernière note pour la ligne d'état : « · nuance p ✓ », « · nuance f : trop doux (62) ». */
function describeDynamic(last: DynamicJudgement | undefined): string {
  if (!last) return '';
  return last.verdict === 'ok'
    ? ` · nuance ${last.label} ✓`
    : ` · nuance ${last.label} : ${VERDICT_TEXT[last.verdict]} (${last.velocity})`;
}

function showReport(report: PracticeReport): void {
  openReport({
    mode: 'attente',
    accuracy: report.accuracy,
    details: [
      `justes du premier coup · ${plural(report.notes, 'note')}, ${plural(report.wrongs, 'fausse note', 'fausses notes')}, en ${formatDuration(report.durationMs)}`,
    ],
    measures: report.measuresToRework.map(({ measure, wrongs }) => ({ measure, label: plural(wrongs, 'fausse note', 'fausses notes') })),
    dynamics: report.dynamics,
  });
  if (report.partial) {
    $('report-best').textContent = PARTIAL_TEXT;
    return;
  }
  const { partial: _, ...result } = report;
  void recordResult('attente', {
    ...result,
    dynamics: report.dynamics?.okPercent,
    measures: report.measuresToRework.map(({ measure, wrongs }) => ({ measure, errors: wrongs })),
  });
}

/** Écart moyen en mots : « en avance de 40 ms en moyenne », « bien centré ». */
function tendency(meanOffset: number): string {
  if (Math.abs(meanOffset) < 20) return 'bien centré en moyenne';
  return `${meanOffset < 0 ? 'en avance' : 'en retard'} de ${Math.abs(meanOffset)} ms en moyenne`;
}

function showTempoReport(report: TempoReport): void {
  const { stats } = report;
  openReport({
    mode: 'mesure',
    accuracy: report.accuracy,
    details: [
      `notes justes · ${plural(stats.missed, 'manquée')}, ${plural(stats.wrongs, 'fausse note', 'fausses notes')}, en ${formatDuration(report.durationMs)}`,
      `${report.onTimePercent} % à temps (${stats.onTime}) · en avance ${stats.early} · en retard ${stats.late}`,
      `${tendency(report.meanOffset)} · régularité ± ${report.spread} ms`,
    ],
    measures: report.measuresToRework.map(({ measure, problems }) => ({ measure, label: plural(problems, 'erreur') })),
    dynamics: report.dynamics,
  });
  if (report.partial) {
    $('report-best').textContent = PARTIAL_TEXT;
    return;
  }
  void recordResult('mesure', {
    accuracy: report.accuracy,
    notes: stats.onTime + stats.early + stats.late,
    wrongs: stats.wrongs,
    durationMs: report.durationMs,
    onTimePercent: report.onTimePercent,
    bpm: report.bpm,
    hands: report.hands,
    measures: report.measuresToRework.map(({ measure, problems }) => ({ measure, errors: problems })),
    dynamics: report.dynamics?.okPercent,
  });
}

/** Garde le score du passage dans la fiche de la partition, et dit s'il bat le meilleur précédent du même exercice. */
async function recordResult(
  mode: ExerciseMode,
  report: Omit<ScoreResult, 'date' | 'mode'>,
): Promise<void> {
  let previousBest: number | undefined;
  let courseLine = '';
  const entry = await updateScore(scoreId, (entry) => {
    previousBest = bestAccuracy(entry, mode);
    // Exercice du parcours par niveaux : dit s'il vient d'être acquis, ou ce qu'il manque.
    const course = mode === 'mesure' ? courseStepOf(entry) : undefined;
    if (course && !entry.results.some((result) => meetsGoal(course.step, result))) {
      courseLine = meetsGoal(course.step, { ...report, mode })
        ? ` Exercice acquis (parcours, niveau ${course.level.difficulty}) !`
        : ` ${missingForGoal(course.step, report)}`;
    }
    entry.results.push({
      date: new Date().toISOString(),
      accuracy: report.accuracy,
      notes: report.notes,
      wrongs: report.wrongs,
      durationMs: report.durationMs,
      mode,
      onTimePercent: report.onTimePercent,
      bpm: report.bpm,
      hands: report.hands,
      measures: report.measures,
      dynamics: report.dynamics,
    });
  });
  if (!entry) return;
  $('report-best').textContent =
    previousBest === undefined
      ? 'Premier passage enregistré.'
      : report.accuracy > previousBest
        ? `Nouveau record ! (précédent : ${previousBest} %)`
        : `Meilleur score : ${previousBest} %.`;
  $('report-best').textContent += courseLine;
  void routineBar.then((bar) => bar?.refresh()); // passage complet : l'étape « en entier » est faite
}

$('report-restart').addEventListener('click', () => {
  reportDialog.close();
  void startExercise(reportMode);
});
$('report-close').addEventListener('click', () => reportDialog.close());

/** Points faibles : met en boucle les mesures les plus ratées des derniers passages, et lance l'exercice si le piano est là. */
async function workWeakSpot(): Promise<void> {
  const entry = await getScore(scoreId);
  const spot = entry && weakSpot(entry.results);
  if (!spot) {
    showToast('Pas encore de points faibles : joue le morceau en entier une fois (mode attente ou en mesure).', 4000);
    return;
  }
  reportDialog.close();
  changeLoop({ from: spot.from, to: spot.to });
  // Avec la montée de tempo en mesure, le passage repart lentement.
  if (ladderBox.checked && exercise === 'mesure' && player.tempoFactor * 100 > 70) applyTempo(70);
  const where = spot.from === spot.to ? `mesure ${spot.from}` : `mesures ${spot.from}–${spot.to}`;
  showToast(`Points faibles : ${where} (${plural(spot.errors, 'erreur')} sur ${plural(spot.runs, 'passage')})`, 3000);
  if (!practiceButton.disabled) await startExercise(exercise);
}
$('weak-spot').addEventListener('click', () => void workWeakSpot());

// Parcours d'étude d'un passage (src/study-path.ts) : mains séparées puis ensemble, lentement puis au tempo.
let study: StudyState | undefined;
let studySettingLoop = false;
let studyTimer: number | undefined;
const studyBar = $<HTMLDivElement>('study-bar');

function showStudy(): void {
  studyBar.hidden = !study;
  if (view.isLoaded) showExerciseBar(); // ses boutons laissent la place à ceux du parcours, et reviennent après
  if (!study) return;
  const current = study.step;
  $('study-steps').innerHTML = STUDY_STEPS.map(
    (step, index) =>
      `<li class="${index < current ? 'done' : index === current ? 'current' : ''}">${index < current ? '✓' : index + 1} ${step.short}</li>`,
  ).join('');
  const step = STUDY_STEPS[current];
  const progress =
    step.tempo === 'climb'
      ? `tempo ${Math.round(player.tempoFactor * 100)} % → ${study.target} %`
      : `réussis ${study.streak}/${REQUIRED_STREAK}`;
  $('study-text').textContent = `${study.from === study.to ? `m. ${study.from}` : `m. ${study.from}–${study.to}`} · ${progress}`;
  $('study-resume').hidden = tempo.state.active;
}

/** Règle et lance l'étape en cours ; `entering` : début de l'étape (tempo de départ), sinon reprise au tempo atteint. */
async function runStudyStep(entering: boolean): Promise<void> {
  if (!study) return;
  clearTimeout(studyTimer);
  const step = STUDY_STEPS[study.step];
  if (!view.loop || view.loop.from !== study.from || view.loop.to !== study.to) {
    studySettingLoop = true;
    changeLoop({ from: study.from, to: study.to });
    studySettingLoop = false;
  }
  applyMyHands(step.hands);
  if (entering || step.tempo !== 'climb') applyTempo(stepTempo(step));
  showStudy();
  scheduleSave();
  if (practiceButton.disabled) {
    showToast('Connecte le piano (menu ☰) puis « Reprendre »', 3000);
    return;
  }
  await startExercise('mesure');
  showStudy();
}

async function startStudyFlow(): Promise<void> {
  closeMenu();
  if (study) return runStudyStep(false);
  const { last } = view.measureRange;
  const range = view.loop ?? { from: view.currentMeasure, to: Math.min(view.currentMeasure + 3, last) };
  study = startStudy(range.from, range.to, Number(ladderTarget.value), player.myHands);
  showToast(`Parcours d'étude, mesures ${range.from}–${range.to} : étape 1, ${STUDY_STEPS[0].label}`, 3500);
  await runStudyStep(true);
}

/** Bilan d'un passage de boucle pendant le parcours. */
function studyLoopPass(accuracy: number): void {
  if (!study) return;
  const current = Math.round(player.tempoFactor * 100);
  const { state, action } = studyPass(study, accuracy, current);
  study = state;
  if (action.kind === 'tempo') {
    applyTempo(action.tempo);
    showToast(`Passage à ${accuracy} % : tempo ${current} → ${action.tempo} %`);
  } else if (action.kind === 'next') {
    tempo.stop();
    const step = STUDY_STEPS[study.step];
    showToast(`Étape validée ! Étape ${study.step + 1} : ${step.label}`, 3500);
    studyTimer = window.setTimeout(() => void runStudyStep(true), 2500);
  } else if (action.kind === 'done') {
    tempo.stop();
    const { from, to } = study;
    finishStudy();
    showToast(`Passage maîtrisé ! Mesures ${from}–${to} au tempo de ${current} %`, 5000);
  } else {
    showToast(`Passage à ${accuracy} %${accuracy >= DEFAULT_LADDER.success ? ' ✓' : ''}`);
  }
  showStudy();
  scheduleSave();
}

/** Fin du parcours (réussi ou abandonné) : la main jouée d'avant revient. */
function finishStudy(): void {
  clearTimeout(studyTimer);
  const before = study?.handsBefore;
  study = undefined;
  if (before) applyMyHands(before);
  showStudy();
  scheduleSave();
}

$('study').addEventListener('click', () => void startStudyFlow());
$('study-resume').addEventListener('click', () => void runStudyStep(false));
$('study-skip').addEventListener('click', () => {
  if (!study) return;
  tempo.stop();
  const next = skipStep(study);
  if (!next) {
    finishStudy();
    showToast('Parcours d’étude terminé');
    return;
  }
  study = next;
  showToast(`Étape ${study.step + 1} : ${STUDY_STEPS[study.step].label}`, 3000);
  void runStudyStep(true);
});
$('study-quit').addEventListener('click', () => {
  tempo.stop();
  finishStudy();
  showToast('Parcours d’étude quitté');
});
$('report-weak').addEventListener('click', () => void workWeakSpot());

function showPractice(state: PracticeState): void {
  updateAwake();
  // La fenêtre de fin s'ouvre une seule fois par morceau terminé.
  if (state.finished && state.report && !reportShown) {
    reportShown = true;
    showReport(state.report);
  } else if (!state.finished) {
    reportShown = false;
  }
  showPracticeButton();
  if (exercise !== 'attente') return showStatus();
  practiceStatus.hidden = !state.active && state.stats.hits + state.stats.lateHits + state.stats.wrongs === 0;
  const { hits, lateHits, wrongs } = state.stats;
  const lastPass = state.lastPassAccuracy === undefined ? '' : ` (précédent : ${state.lastPassAccuracy} %)`;
  const loop = view.loop ? `Boucle ${view.loop.from}–${view.loop.to}, passage ${state.loopPass}${lastPass} · ` : '';
  const counters = `${loop}justes ${hits} · après erreur ${lateHits} · fausses notes ${wrongs}`;
  if (state.finished) {
    practiceStatus.textContent = `Terminé ! ${state.report ? `${state.report.accuracy} % · ` : ''}${counters}`;
  } else if (state.active) {
    const toPlay = state.remaining.map(frenchNoteName).join(' ');
    const wrong = state.lastWrong === undefined ? '' : ` · fausse note : ${frenchNoteName(state.lastWrong)}`;
    practiceStatus.textContent = `À jouer : ${toPlay}${wrong} · ${counters}${describeDynamic(state.lastDynamic)}`;
  } else {
    practiceStatus.textContent = `En pause · ${counters}`;
  }
  showStatus();
}

// Mode « en mesure ».
let tempoReportShown = false;

function describeLast(last: TempoState['last']): string {
  if (!last) return '';
  const name = frenchNoteName(last.midi);
  const texts = {
    onTime: `${name} à temps`,
    early: `${name} en avance de ${Math.abs(last.offset ?? 0)} ms`,
    late: `${name} en retard de ${last.offset ?? 0} ms`,
    missed: `${name} manquée`,
    wrong: `fausse note : ${name}`,
  };
  return ` · ${texts[last.kind]}`;
}

function showTempo(state: TempoState): void {
  updateAwake();
  if (!state.active && restoreAfterReplay) {
    const restore = restoreAfterReplay;
    restoreAfterReplay = undefined;
    restore();
    showToast(state.report?.replay ? `Fin de la réécoute (${state.report.accuracy} %)` : 'Fin de la réécoute', 2500);
  }
  climbTempo(state);
  if (study) showStudy(); // bouton « Reprendre » quand l'exercice s'arrête
  if (state.finished && state.report?.replay) {
    tempoReportShown = true; // pas de fenêtre de fin ni d'enregistrement pour une réécoute
  } else if (state.finished && state.report && !tempoReportShown) {
    tempoReportShown = true;
    showTempoReport(state.report);
  } else if (!state.finished) {
    tempoReportShown = false;
  }
  showPracticeButton();
  if (exercise !== 'mesure') return showStatus();
  const { onTime, early, late, missed, wrongs } = state.stats;
  const any = onTime + early + late + missed + wrongs > 0;
  practiceStatus.hidden = !state.active && !any;
  if (state.active || any) {
    const lastPass = state.lastPassAccuracy === undefined ? '' : ` (précédent : ${state.lastPassAccuracy} %)`;
    // La boucle peut avoir changé depuis (réglages remis après une réécoute) : celle d'en ce moment fait foi.
    const loop = state.loopPass && view.loop ? `Boucle ${view.loop.from}–${view.loop.to}, passage ${state.loopPass}${lastPass} · ` : '';
    const counters = `${loop}à temps ${onTime} · en avance ${early} · en retard ${late} · manquées ${missed} · fausses ${wrongs}`;
    const prefix = state.countingIn
      ? 'Décompte… · '
      : state.finished
        ? 'Terminé ! · '
        : state.replaying
          ? 'Réécoute · '
          : state.active
            ? 'En mesure · '
            : 'En pause · ';
    practiceStatus.textContent = `${prefix}${counters}${state.active ? describeLast(state.last) + describeDynamic(state.lastDynamic) : ''}`;
  }
  showStatus();
}

// Nuances : jugées si la partition en porte et si le réglage est coché (commun à toutes les partitions).
const DYNAMICS_KEY = 'pianoApp.dynamics';
const dynamicsBox = $<HTMLInputElement>('dynamics');
dynamicsBox.checked = pupilStorage.getItem(DYNAMICS_KEY) !== 'off';
dynamicsBox.addEventListener('change', () => pupilStorage.setItem(DYNAMICS_KEY, dynamicsBox.checked ? 'on' : 'off'));
practice.dynamicsOf = tempo.dynamicsOf = (note) => (dynamicsBox.checked ? view.dynamicOf(note) : undefined);

// Prises : la dernière de chaque partition est gardée ; la réécoute la rejoue en phase avec la partition.
const REPLAY_GUIDE_KEY = 'pianoApp.replayGuide';
const replayGuideBox = $<HTMLInputElement>('replay-guide');
replayGuideBox.checked = pupilStorage.getItem(REPLAY_GUIDE_KEY) === 'on';
replayGuideBox.addEventListener('change', () => pupilStorage.setItem(REPLAY_GUIDE_KEY, replayGuideBox.checked ? 'on' : 'off'));
let lastTake: Take | undefined = scoreId ? loadTake(scoreId) : undefined;
/** Remet la boucle, les mains et le tempo d'avant la réécoute (ceux de la prise ont servi le temps de la réécoute). */
let restoreAfterReplay: (() => void) | undefined;
tempo.onTake = (take) => {
  lastTake = take;
  if (scoreId) saveTake(scoreId, take);
};

/** Réécoute la dernière prise : notes, tempo, boucle et mains de la prise, couleurs et clavier comme en direct. */
async function replayTake(): Promise<void> {
  if (!view.isLoaded) return;
  if (reportDialog.open) reportDialog.close();
  practice.stop();
  tempo.stop(); // un exercice en cours devient la dernière prise
  player.pause();
  const take = lastTake;
  if (!take) {
    showToast('Aucune prise : joue d’abord un exercice en mesure', 2500);
    return;
  }
  const before = { loop: view.loop, hands: player.myHands, tempo: Math.round(player.tempoFactor * 100) };
  const sound = await sounds.prepare(); // dans le geste de l'utilisateur : son autorisé
  await metronome.resume();
  view.setLoop(take.loop);
  showLoop();
  restoreAfterReplay = () => {
    view.setLoop(before.loop);
    showLoop();
    applyMyHands(before.hands);
    applyTempo(before.tempo);
  };
  if (exercise !== 'mesure') {
    exercise = 'mesure'; // la ligne d'état suit le mode en mesure le temps de la réécoute
    exerciseSelect.value = 'mesure';
    pupilStorage.setItem(EXERCISE_KEY, 'mesure');
  }
  tempo.replay(take, sound, metronome, replayGuideBox.checked);
  showToast(replayGuideBox.checked ? 'Réécoute, partition en sourdine…' : 'Réécoute de ta prise…');
}
$('report-replay').addEventListener('click', () => void replayTake());
$('replay').addEventListener('click', () => void replayTake());

// Choix de l'exercice et du métronome, communs à toutes les partitions.
const METRONOME_KEY = 'pianoApp.metronome';
const exerciseSelect = $<HTMLSelectElement>('exercise');
const metronomeBox = $<HTMLInputElement>('metronome');
exerciseSelect.value = exercise;
showPracticeButton(); // icône et nom de l'exercice gardé (en mesure ou mode attente) dès l'ouverture
metronomeBox.checked = tempo.metronomeOn = pupilStorage.getItem(METRONOME_KEY) !== 'off';
/** Choisit l'exercice sans le lancer (celui qui tourne s'arrête). */
function chooseExercise(mode: ExerciseMode): void {
  practice.stop();
  tempo.stop();
  exercise = exerciseSelect.value = mode;
  pupilStorage.setItem(EXERCISE_KEY, mode);
  practiceStatus.hidden = true;
  showPracticeButton();
  showStatus();
}
exerciseSelect.addEventListener('change', () => chooseExercise(exerciseSelect.value as ExerciseMode));
metronomeBox.addEventListener('change', () => {
  tempo.metronomeOn = metronomeBox.checked;
  pupilStorage.setItem(METRONOME_KEY, metronomeBox.checked ? 'on' : 'off');
});

function showPracticeButton(): void {
  const waiting = practice.state.active && !practice.state.finished;
  const measuring = tempo.state.active;
  setIcon(
    practiceButton,
    waiting ? 'pause' : 'target',
    waiting ? 'Pause' : 'Mode attente',
    waiting ? "Mettre l'exercice en pause" : 'Mode attente : la partition attend que chaque note soit jouée',
  );
  practiceButton.classList.toggle('active', waiting);
  setIcon(
    measureButton,
    measuring ? 'pause' : 'metronome',
    measuring ? 'Pause' : 'En mesure',
    measuring
      ? "Mettre l'exercice en pause"
      : 'En mesure : la partition défile au tempo après une mesure de décompte ; chaque note est jugée juste et à temps',
  );
  measureButton.classList.toggle('active', measuring);
}

/** Démarre un exercice (mode attente ou en mesure), en arrêtant ce qui tourne. */
async function startExercise(mode: ExerciseMode, fromCursor = false): Promise<void> {
  if (mode !== exercise) {
    exercise = mode;
    exerciseSelect.value = mode;
    pupilStorage.setItem(EXERCISE_KEY, mode);
  }
  practice.stop();
  tempo.stop();
  player.pause();
  if (mode === 'mesure') {
    const sound = await sounds.prepare(); // dans le geste de l'utilisateur : son et métronome autorisés
    await metronome.resume();
    // En cours de partition : depuis le début de la mesure du curseur (la première : passage complet).
    if (fromCursor) view.moveMeasure(0);
    tempo.start(sound, metronome, { fromCursor: fromCursor && (!!view.loop || view.playedTime > 1e-6) });
  } else {
    if (practice.myHands !== 'both') await sounds.prepare(); // l'accompagnement a besoin du son
    practice.start({ fromCursor });
  }
}

/** Un exercice tourne (un morceau terminé en mode attente ne compte plus). */
const exerciseRunning = () => tempo.state.active || (practice.state.active && !practice.state.finished);

/** Début de la partition ou de la boucle : là où un exercice commence quand il n'y a rien à reprendre. */
const nothingToResume = () => !!study || !!view.loop || view.atEnd || view.playedTime < 1e-6;

/** Lance l'exercice à la mesure du curseur : après une pause, un changement de mode ou un déplacement. */
async function startHere(mode: ExerciseMode): Promise<void> {
  // Tout s'arrête d'abord : la fin d'une réécoute remet la boucle d'avant.
  practice.stop();
  tempo.stop();
  player.pause();
  await startExercise(mode, !nothingToResume());
}

const MODE_HINTS: Record<ExerciseMode, string> = {
  attente: 'La partition attend que tu joues la bonne note : pour apprendre, sans se presser.',
  mesure: 'Une mesure de décompte, puis la partition avance au tempo : pour jouer en rythme.',
};

/** Ligne sous la barre : mode en toutes lettres, et ce qu'on peut faire maintenant (connecter, commencer, reprendre, pause). */
function showExerciseBar(): void {
  const running = exerciseRunning();
  const connected = midi.devices.some((device) => device.connected);
  const ready = connected && !running && !study; // le parcours d'étude a ses propres boutons
  $('exercise-bar').hidden = !!study && connected && !running && practiceStatus.hidden;
  $('exercise-modes').hidden = !!study;
  for (const mode of ['attente', 'mesure'] as const) {
    const button = $(`mode-${mode}`);
    button.classList.toggle('active', exercise === mode);
    button.setAttribute('aria-pressed', String(exercise === mode));
  }
  $('exercise-connect').hidden = connected;
  $('exercise-go').hidden = !ready;
  $('exercise-restart').hidden = !ready || nothingToResume();
  $('exercise-pause').hidden = !running;
  setText($('exercise-pause-text'), tempo.state.replaying ? 'Arrêter la réécoute' : 'Pause');
  setText(
    $('exercise-go-text'),
    view.loop ? 'Commencer la boucle' : nothingToResume() ? 'Commencer' : `Reprendre mesure ${view.currentMeasure}`,
  );
  // Un seul texte à la fois : l'état de l'exercice, sinon ce qu'il faut savoir avant de le lancer.
  $('exercise-hint').hidden = !practiceStatus.hidden;
  setText(
    $('exercise-hint'),
    connected || practiceButton.disabled ? MODE_HINTS[exercise] : 'Piano non détecté : vérifie qu’il est allumé et que le câble est branché.',
  );
}

function formatTimings({ loadMs, renderMs }: RenderTimings): string {
  return `Chargement ${loadMs.toFixed(0)} ms, affichage ${renderMs.toFixed(0)} ms`;
}

function showError(message: string): void {
  status.textContent = message;
  status.classList.add('error');
}

/** Ouvre la partition de la bibliothèque et lui rend ses réglages (mesure, zoom, boucle, tempo, mains jouées). */
async function openFromLibrary(): Promise<void> {
  const entry = scoreId ? await getScore(scoreId) : undefined;
  const file = entry && (await getFile(entry.id));
  if (!entry || !file) {
    status.innerHTML = `Partition introuvable dans la bibliothèque. <a href="${base}">Retour à la bibliothèque</a>`;
    status.classList.add('error');
    return;
  }
  document.title = `${entry.title} — pianoApp`;
  const settings = entry.settings;
  if (settings.zoom) view.setZoom(settings.zoom); // avant le chargement : un seul rendu
  applyMyHands(settings.myHands ?? 'both');
  applyTempo(settings.tempo ?? 100);
  try {
    timingsText = formatTimings(await view.load(file, entry.fileName));
  } catch (error) {
    showError(`Impossible d'ouvrir la partition : ${error instanceof Error ? error.message : String(error)}`);
    return;
  }
  const { last } = view.measureRange;
  if (settings.loop && settings.loop.to <= last) view.setLoop(settings.loop);
  // Un exercice du parcours se joue en entier : il s'ouvre à son début, sauf boucle en cours.
  if (settings.measure !== undefined && settings.measure <= last && (view.loop || !courseStepOf(entry))) view.goToMeasure(settings.measure);
  // Parcours d'étude en cours : repris en pause, sur son passage.
  if (settings.study && settings.study.to <= last && STUDY_STEPS[settings.study.step]) {
    study = settings.study;
    if (!view.loop || view.loop.from !== study.from || view.loop.to !== study.to) view.setLoop({ from: study.from, to: study.to });
  }
  showStudy();
  lastSaved = JSON.stringify(currentSettings());
  showLoop();
  showStatus();
  void updateScore(entry.id, (saved) => {
    saved.openedAt = new Date().toISOString();
  });
}

/**
 * Étape de la routine : les points faibles mis en boucle, ou la boucle retirée pour jouer en entier. L'exercice n'est
 * pas lancé : le son demande un geste de l'utilisateur.
 */
async function prepareRoutineStep(): Promise<void> {
  const step = activeStep(scoreId);
  if (!view.isLoaded || (step !== 'weak' && step !== 'piece')) return;
  if (study) {
    showToast('Parcours d’étude en cours sur ce morceau : gardé tel quel.', 3000);
    return;
  }
  if (step === 'piece') {
    if (view.loop) {
      changeLoop(undefined);
      showToast('Boucle retirée : le morceau en entier.', 2500);
    }
    view.restart(); // en entier : depuis le début, pas de la mesure de la dernière visite
    showStatus();
    return;
  }
  const entry = await getScore(scoreId);
  const spot = entry && weakSpot(entry.results);
  if (!spot) return;
  changeLoop({ from: spot.from, to: spot.to });
  showToast(`Points faibles en boucle : ${spot.from === spot.to ? `mesure ${spot.from}` : `mesures ${spot.from}–${spot.to}`}`, 3000);
}

// Réglages de la partition, enregistrés peu après chaque changement (et en quittant la page).
let lastSaved = '';
let saveTimer: number | undefined;

function currentSettings(): ScoreSettings {
  return {
    measure: view.atEnd ? undefined : view.currentMeasure,
    zoom: view.zoom,
    loop: view.loop ? { from: view.loop.from, to: view.loop.to } : undefined,
    tempo: Math.round(player.tempoFactor * 100),
    myHands: player.myHands,
    study,
  };
}

function saveSettings(): void {
  clearTimeout(saveTimer);
  if (!view.isLoaded) return;
  const settings = currentSettings();
  const json = JSON.stringify(settings);
  if (json === lastSaved) return;
  lastSaved = json;
  void updateScore(scoreId, (entry) => {
    entry.settings = settings;
  });
}

function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveSettings, 800);
}
window.addEventListener('pagehide', saveSettings);

async function connectPiano(): Promise<void> {
  connectButton.disabled = true;
  try {
    await midi.connect();
    practiceButton.disabled = false;
    measureButton.disabled = false;
    showPiano(midi.devices.filter((device) => device.connected));
  } catch (error) {
    showError(error instanceof MidiUnavailableError ? error.message : String(error));
    connectButton.disabled = false;
  }
}
connectButton.addEventListener('click', () => void connectPiano());
midi.onDevicesChange((devices) => showPiano(devices.filter((device) => device.connected)));

function showPiano(connected: { name: string }[]): void {
  menuLabel(connectButton).textContent = connected.length ? `Piano connecté : ${connected[0].name}` : 'Aucun piano : réessayer';
  connectButton.title = connected.length ? '' : 'Aucun appareil MIDI détecté : vérifier le câble et que le piano est allumé';
  connectButton.classList.toggle('connected', connected.length > 0);
  connectButton.disabled = connected.length > 0;
  showStatus(); // la source du son peut changer (piano branché ou débranché)
}

/** Lance l'exercice `mode` à la mesure du curseur, en remplaçant l'autre s'il tourne ; le met en pause s'il tourne déjà. */
function toggleExercise(mode: ExerciseMode): void {
  if (exerciseRunning() && exercise === mode) {
    practice.stop();
    tempo.stop();
    return;
  }
  void startHere(mode);
}

/** Change de mode : l'exercice en cours continue dans l'autre mode, à la même mesure ; à l'arrêt, simple choix. */
function switchExercise(mode: ExerciseMode): void {
  if (mode === exercise) return;
  if (exerciseRunning()) void startHere(mode);
  else chooseExercise(mode);
}
$('mode-attente').addEventListener('click', () => switchExercise('attente'));
$('mode-mesure').addEventListener('click', () => switchExercise('mesure'));
$('exercise-connect').addEventListener('click', () => void connectPiano());
$('exercise-go').addEventListener('click', () => void startHere(exercise));
$('exercise-restart').addEventListener('click', () => void startExercise(exercise));
$('exercise-pause').addEventListener('click', () => toggleExercise(exercise));
practiceButton.addEventListener('click', () => toggleExercise('attente'));
measureButton.addEventListener('click', () => toggleExercise('mesure'));

/** Déplacements du curseur : le mode attente reprend à la nouvelle position. */
const moveCursor = (move: () => void) => () => {
  tempo.stop(); // en mesure, le curseur suit le tempo : le déplacer arrête l'exercice
  move();
  practice.syncToCursor();
  showStatus();
};
/** Zoom : la partition est redessinée, le pas en cours du mode attente continue (fausses notes comprises). */
const zoom = (change: () => void) => () => {
  change();
  showStatus();
};

// Touches de commande du piano : tenir la touche de commande (la0 par défaut), puis une touche blanche au-dessus.
const COMMANDS_KEY = 'pianoApp.pianoCommands';
const COMMAND_KEY_KEY = COMMAND_KEY_STORAGE;
const RESTART_KEY = 'pianoApp.restartOnWrong';
const commands = new PianoCommands(midi, (command) => void runCommand(command));
const commandsBox = $<HTMLInputElement>('piano-commands');
const commandKeyButton = $<HTMLButtonElement>('command-key');
const restartBox = $<HTMLInputElement>('restart-on-wrong');
commands.enabled = commandsBox.checked = localStorage.getItem(COMMANDS_KEY) !== 'off';
commands.commandKey = savedCommandKey();
practice.restartOnWrong = restartBox.checked = pupilStorage.getItem(RESTART_KEY) === 'on';

function showCommands(): void {
  const key = commands.commandKey;
  commandKeyButton.textContent = commands.isLearning ? 'Enfoncer une touche du piano…' : `Touche : ${frenchNoteName(key)}`;
  commandKeyButton.classList.toggle('active', commands.isLearning);
  const help = $('command-help');
  help.hidden = !commands.enabled;
  // Miniature du clavier : la touche à tenir et les touches numérotées, avec leur commande.
  const legend = COMMANDS.map(({ short }, index) => `<b>${index + 1}</b> ${short}`).join(' · ');
  help.innerHTML = `${commandKeyboardSvg(key, { labels: false })}<span>Tenir <strong>${frenchNoteName(key)}</strong> (en orange) puis la touche numérotée :<br>${legend}</span>`;
}
commandsBox.addEventListener('change', () => {
  commands.enabled = commandsBox.checked;
  localStorage.setItem(COMMANDS_KEY, commandsBox.checked ? 'on' : 'off');
  showCommands();
});
commandKeyButton.addEventListener('click', () => {
  if (commands.isLearning) commands.cancelLearning();
  else
    commands.learn((key) => {
      localStorage.setItem(COMMAND_KEY_KEY, String(key));
      showCommands();
      showToast(`Touche de commande : ${frenchNoteName(key)}`);
    });
  showCommands();
});
restartBox.addEventListener('change', () => {
  practice.restartOnWrong = restartBox.checked;
  pupilStorage.setItem(RESTART_KEY, restartBox.checked ? 'on' : 'off');
});
showCommands();

/** Bulle brève au milieu de l'écran : confirme une commande donnée depuis le piano. */
const toast = $('toast');
let toastTimer: number | undefined;
function showToast(text: string, ms = 1500): void {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), ms);
}

/**
 * Saut de mesure (précédente, suivante) ou retour au début, sans casser ce qui tourne : le mode attente reprend à la
 * nouvelle position, le mode en mesure repart de là après un décompte, la lecture continue de là.
 */
function jump(command: 'previous' | 'next' | 'restart'): void {
  const tempoRunning = tempo.state.active;
  const playing = player.state.playing && !tempoRunning;
  if (playing) player.pause();
  tempo.stop();
  if (command === 'restart') view.restart();
  else view.moveMeasure(command === 'previous' ? -1 : 1);
  if (command === 'restart' && practice.state.active) practice.start();
  else practice.syncToCursor();
  if (tempoRunning) void startExercise('mesure', command !== 'restart');
  if (playing) player.start(sounds.current);
  const where = view.atEnd ? 'fin' : `mesure ${view.currentMeasure}`;
  showToast(command === 'restart' ? `⏮ ${where}` : command === 'previous' ? `◀ ${where}` : `▶ ${where}`);
  showStatus();
}

async function runCommand(command: PianoCommand): Promise<void> {
  if (!view.isLoaded) return;
  switch (command) {
    case 'previous':
    case 'next':
    case 'restart':
      jump(command);
      return;
    case 'exercise': {
      const running = exerciseRunning();
      if (!practiceButton.disabled) toggleExercise(exercise); // le dernier exercice choisi
      showToast(running ? `Pause, mesure ${view.currentMeasure}` : exercise === 'mesure' ? 'En mesure : décompte…' : 'Mode attente');
      return;
    }
    case 'mode':
      switchExercise(exercise === 'mesure' ? 'attente' : 'mesure');
      showToast(exercise === 'mesure' ? 'En mesure' : 'Mode attente');
      return;
    case 'play':
      await togglePlay();
      showToast(player.state.playing && !tempo.state.active ? '▶ Lecture' : '⏸ Pause');
      return;
    case 'loop': {
      const tempoRunning = tempo.state.active;
      const measure = view.currentMeasure;
      changeLoop(view.loop ? undefined : { from: measure, to: measure });
      if (tempoRunning) void startExercise('mesure');
      showToast(view.loop ? `Boucle sur la mesure ${measure}` : 'Boucle retirée');
      return;
    }
    case 'keyboard':
      toggleKeyboard();
      return;
    case 'focus':
      toggleFocus();
      return;
    case 'weak':
      await workWeakSpot();
      return;
  }
}

const actions: Record<string, () => void> = {
  reset: moveCursor(() => view.reset()),
  prev: moveCursor(() => view.previous()),
  next: moveCursor(() => view.next()),
  'zoom-in': zoom(() => view.zoomIn()),
  'zoom-out': zoom(() => view.zoomOut()),
};
for (const [id, action] of Object.entries(actions)) $(id).addEventListener('click', action);

const keys: Record<string, () => void> = {
  ArrowRight: actions.next,
  ' ': actions.next,
  ArrowLeft: actions.prev,
  PageUp: () => jump('previous'),
  PageDown: () => jump('next'),
  Home: actions.reset,
  '+': actions['zoom-in'],
  '-': actions['zoom-out'],
  n: cycleNoteNames,
  N: cycleNoteNames,
  m: toggleHandColors,
  M: toggleHandColors,
  b: toggleLoopPanel,
  B: toggleLoopPanel,
  p: () => void togglePlay(),
  P: () => void togglePlay(),
  k: toggleKeyboard,
  K: toggleKeyboard,
  f: toggleFocus,
  r: () => void replayTake(),
  R: () => void replayTake(),
  w: () => void workWeakSpot(),
  W: () => void workWeakSpot(),
  F: toggleFocus,
  '?': () => location.assign(`${base}aide.html#partition`),
  F1: () => location.assign(`${base}aide.html#partition`),
};
// Échap : ferme le menu, sinon sort du mode concentration ; laissé aux fenêtres ouvertes (fin de morceau).
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (!menu.hidden) closeMenu();
  else if (document.body.classList.contains('focus-mode')) toggleFocus();
  else return;
  event.preventDefault();
});
document.addEventListener('keydown', (event) => {
  const action = keys[event.key];
  if (!action || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  event.preventDefault();
  action();
});

showStatus();
// Page ouverte par la routine du jour : son bandeau, et la boucle qui va avec l'étape.
const routineBar = showRoutineBar($('routine-bar'), scoreId);
void openFromLibrary().then(prepareRoutineStep);
// Piano déjà autorisé (une page précédente l'a connecté) : reconnecté sans clic.
void MidiInput.isAllowed().then((allowed) => (allowed ? connectPiano() : undefined));
