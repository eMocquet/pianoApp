import { homeLink, icon, labelled } from '../../ui/icons';
import { urlOf } from '../../views';

/** Gabarit de l'écran Partition : barre d'outils, menu, réglages, ligne d'exercice, fenêtre de fin. */
export const scoreTemplate = () => `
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
        <a id="correct" class="menu-item" role="menuitem" href="#" title="Corriger les notes de cette partition, à partir de la mesure en cours">${icon('pencil')}<span class="menu-label">Corriger la partition</span></a>
        <button id="loop-toggle" type="button" class="menu-item" role="menuitem" aria-expanded="false" title="Boucle, main jouée, exercice, métronome, touches de commande, tempo, son">${icon('settings')}<span class="menu-label">Réglages</span><kbd>B</kbd></button>
        <span class="menu-separator" role="separator"></span>
        <a class="menu-item" role="menuitem" href="${urlOf('aide', { hash: 'partition' })}">${icon('help')}<span class="menu-label">Aide</span><kbd>?</kbd></a>
      </span>
    </span>
    <span class="separator"></span>
    <button id="reset" type="button" class="icon-button" ${labelled('Début', 'Début de la partition, ou de la boucle (Origine)')}>${icon('first')}</button>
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
      <label id="steady-tempo-label" title="Garder le tempo du début partout, sans les ralentis ni les accélérations de la partition" hidden>
        <input id="steady-tempo" type="checkbox" /> tempo constant
      </label>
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
  <div id="session-panel" class="session-panel" role="group" aria-labelledby="session-title" hidden></div>
  <div id="exercise-bar" class="exercise-bar" hidden>
    <span id="exercise-modes" class="exercise-modes" role="group" aria-label="Mode de l'exercice">
      <button id="mode-attente" type="button">${icon('target')}Mode attente</button>
      <button id="mode-mesure" type="button">${icon('metronome')}En mesure</button>
    </span>
    <button id="exercise-connect" type="button" class="primary">${icon('plug')}<span>Connecter le piano</span></button>
    <button id="exercise-go" type="button" class="primary">${icon('play')}<span id="exercise-go-text">Commencer</span></button>
    <button id="exercise-prepare" type="button" title="Choisir pas à pas : but, passage, main, tempo">${icon('settings')}Préparer</button>
    <button id="loop-clear" type="button" title="Retirer la boucle : lecture et exercices reprennent sur toute la partition" hidden></button>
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
