import { DIFFICULTIES, DIFFICULTY_LABELS, stars } from '../../storage/score-entry';
import { SCORE_EXTENSIONS } from '../../storage/library';
import { base } from '../../ui/dom';
import { icon, labelled } from '../../ui/icons';
import { urlOf } from '../../views';

const difficultyOptions = DIFFICULTIES.map(
  (level) => `<option value="${level}">${stars(level)} ${DIFFICULTY_LABELS[level]}</option>`,
).join('');

/** Gabarit de la Bibliothèque : barre d'outils, filtres, liste et fenêtres. */
export const libraryTemplate = () => `
  <div class="topbar">
    <header class="toolbar">
      <img class="app-icon" src="${base}icon.svg" alt="" />
      <h1 class="library-title">Bibliothèque</h1>
      <button id="pupil" type="button"></button>
      <a class="button icon-button" href="${urlOf('entrainement')}" ${labelled('Accords', 'Entraînement aux accords')}>${icon('chords')}</a>
      <a class="button icon-button" href="${urlOf('lecture')}" ${labelled('Lecture de notes', 'Entraînement à la lecture de notes : une note sur la portée, à trouver au piano')}>${icon('reading')}</a>
      <a class="button icon-button" href="${urlOf('gammes')}" ${labelled('Gammes et arpèges', 'Gammes et arpèges : exercice généré dans toutes les tonalités, avec les doigtés')}>${icon('scales')}</a>
      <a class="button icon-button" href="${urlOf('oreille')}" ${labelled('Écoute et répète', 'Écoute et répète : l’app joue une courte phrase, tu la rejoues d’oreille')}>${icon('ear')}</a>
      <a class="button icon-button" href="${urlOf('pratique')}" ${labelled('Suivi de pratique', 'Suivi de pratique : temps joué par jour, jours d’affilée, progression par partition')}>${icon('stats')}</a>
      <span class="separator"></span>
      <span class="menu-anchor">
        <button id="scores-toggle" type="button" class="icon-button" ${labelled('Partitions', 'Partitions : importer, exporter, restaurer, dossier de l’appareil')} aria-haspopup="menu" aria-expanded="false" aria-controls="scores-menu">${icon('folder')}<span class="menu-name">Partitions</span> ▾</button>
        <span id="scores-menu" class="menu-panel" role="menu" hidden>
          <span class="menu-heading" role="presentation">Ajouter</span>
          <button id="import-open" type="button" class="menu-item" role="menuitem" title="${SCORE_EXTENSIONS.join(', ')} ; sur PC, on peut aussi glisser les fichiers dans la page">${icon('importFile')}<span class="menu-label">Importer des partitions…</span></button>
          <button id="import-folder-open" type="button" class="menu-item" role="menuitem" title="Toutes les partitions d'un dossier et de ses sous-dossiers (les autres fichiers sont ignorés)">${icon('importFolder')}<span class="menu-label">Importer un dossier…</span></button>
          <span class="menu-separator" role="separator"></span>
          <span class="menu-heading" role="presentation">Sauvegarder</span>
          <button id="export" type="button" class="menu-item" role="menuitem" title="Enregistrer toute la bibliothèque dans un fichier de sauvegarde">${icon('exportFile')}<span class="menu-label">Exporter la bibliothèque</span></button>
          <button id="restore-open" type="button" class="menu-item" role="menuitem" title="Ajouter les partitions d'une sauvegarde (fichier .json exporté)">${icon('restore')}<span class="menu-label">Restaurer une sauvegarde…</span></button>
          <button id="storage-open" type="button" class="menu-item" role="menuitem" title="Garder la bibliothèque dans un dossier de l'appareil, en vrais fichiers">${icon('storage')}<span class="menu-label">Dossier de l’appareil…</span></button>
        </span>
      </span>
      <input id="import" type="file" accept="${SCORE_EXTENSIONS.join(',')}" multiple hidden />
      <input id="import-folder" type="file" webkitdirectory multiple hidden />
      <input id="restore" type="file" accept=".json,application/json" hidden />
      <a class="button icon-button" href="${urlOf('midi-test')}" ${labelled('Test MIDI', 'Test de la liaison MIDI avec le piano')}>${icon('pulse')}</a>
      <a class="button icon-button" href="${urlOf('aide')}" ${labelled('Aide', "Aide : écrans, imports, sauvegarde, raccourcis, touches de commande (?)")}>${icon('help')}</a>
    </header>
    <nav class="shelf-tabs" role="tablist" aria-label="Bibliothèques">
      <button id="shelf-morceaux" type="button" role="tab" data-shelf="morceaux" title="Vrais morceaux : partitions importées ou saisies">Morceaux <span class="shelf-count"></span></button>
      <button id="shelf-exercices" type="button" role="tab" data-shelf="exercices" title="Exercices académiques : gammes et arpèges générés, études, exemples">Exercices <span class="shelf-count"></span></button>
    </nav>
    <div class="subbar">
      <input id="search" type="search" placeholder="Rechercher un titre, une œuvre, un compositeur, une étiquette" aria-label="Rechercher" />
      <label>Grouper :
        <select id="group">
          <option value="">non</option>
          <option value="work">par œuvre</option>
          <option value="genre">par genre</option>
          <option value="composer">par compositeur</option>
          <option value="arranger">par arrangeur</option>
          <option value="difficulty">par difficulté</option>
          <option value="conformity">par conformité</option>
          <option value="tag">par étiquette</option>
        </select>
      </label>
      <button id="fold-all" type="button" hidden>Tout déplier</button>
      <label>Tri :
        <select id="sort">
          <option value="recent">dernières ouvertes</option>
          <option value="title">titre</option>
          <option value="work">œuvre</option>
          <option value="genre">genre</option>
          <option value="composer">compositeur</option>
          <option value="conformity">conformité (à relire d'abord)</option>
          <option value="difficulty">difficulté</option>
          <option value="liked">j'aime d'abord</option>
        </select>
      </label>
      <label>Genre :
        <select id="genre">
          <option value="">tous</option>
        </select>
      </label>
      <label>Conformité :
        <select id="conformity">
          <option value="">toutes</option>
          <option value="a-relire">à relire</option>
          <option value="a-verifier">à vérifier</option>
          <option value="fiable">fiables</option>
          <option value="relue">relues</option>
          <option value="aucune">non évaluées</option>
        </select>
      </label>
      <label>Difficulté :
        <select id="level">
          <option value="">toutes</option>
          ${difficultyOptions}
          <option value="none">non notées</option>
        </select>
      </label>
      <label>J'aime :
        <select id="liked">
          <option value="">toutes</option>
          <option value="yes">♥ aimées</option>
          <option value="none">♡ sans avis</option>
          <option value="no">écartées (cœur barré)</option>
        </select>
      </label>
    </div>
  </div>
  <p id="status" class="status" role="status"></p>
  <main class="library">
    <section id="welcome" aria-label="Accueil" hidden></section>
    <section id="routine" aria-label="Routine du jour"></section>
    <section id="course" aria-label="Parcours par niveaux" hidden></section>
    <ul id="list" class="score-list"></ul>
    <div id="empty" class="library-empty" hidden>
      <p id="empty-text"></p>
      <button id="empty-import" type="button" class="primary">Importer des partitions…</button>
    </div>
  </main>
  <p class="status storage"><span id="storage"></span> <span id="folder-line"></span></p>
  <p class="status storage">Version ${__APP_VERSION__}</p>
  <dialog id="folder" class="edit-dialog wide" aria-labelledby="folder-heading">
    <form method="dialog">
      <h2 id="folder-heading">Dossier de la bibliothèque sur l'appareil</h2>
      <p>
        Les partitions sont gardées dans un dossier de l'appareil que tu choisis (par exemple Documents/pianoApp) :
        un fichier MusicXML par partition, et les fiches (titre, œuvre, réglages, scores). L'app y recopie les
        modifications. Si Chrome efface ses données, relier de nouveau ce dossier recharge toute la bibliothèque.
      </p>
      <p>
        Pour la même bibliothèque sur le PC et la tablette : garder leurs deux dossiers identiques avec Syncthing. L'app
        réunit les deux à l'ouverture de la Bibliothèque, ou avec « Synchroniser ».
      </p>
      <p id="folder-state" class="folder-state"></p>
      <p id="folder-devices" hidden></p>
      <div class="folder-actions">
        <button id="folder-choose" type="button" class="primary">Choisir un dossier…</button>
        <button id="folder-reconnect" type="button" class="primary">Reprendre l'accès</button>
        <button id="folder-sync" type="button">Synchroniser</button>
        <button id="folder-forget" type="button">Ne plus utiliser</button>
      </div>
      <div class="dialog-actions">
        <button value="close" type="submit">Fermer</button>
      </div>
    </form>
  </dialog>
  <dialog id="edit" class="edit-dialog" aria-labelledby="edit-heading">
    <form method="dialog">
      <h2 id="edit-heading">Modifier la partition</h2>
      <label>Titre <input id="edit-title" required /></label>
      <label>Œuvre (film, jeu, série…) <input id="edit-work" list="works" /></label>
      <label>Genre <input id="edit-genre" list="genres" /></label>
      <label>Compositeur <input id="edit-composer" list="composers" /></label>
      <label>Arrangeur <input id="edit-arranger" list="arrangers" /></label>
      <label>Étiquettes (séparées par des virgules) <input id="edit-tags" placeholder="medley, à apprendre" /></label>
      <label>Bibliothèque
        <select id="edit-shelf">
          <option value="morceaux">Morceaux</option>
          <option value="exercices">Exercices</option>
        </select>
      </label>
      <label>Difficulté
        <select id="edit-difficulty">
          <option value="">non notée</option>
          ${difficultyOptions}
        </select>
      </label>
      <label>Conformité
        <select id="edit-review">
          <option value="">automatique (d'après la conversion)</option>
          <option value="a-relire">à relire</option>
          <option value="relue">relue et corrigée</option>
        </select>
      </label>
      <div id="edit-quality" class="quality-detail" hidden></div>
      <p class="muted" id="edit-file"></p>
      <div id="edit-conversion" class="conversion" hidden></div>
      <div class="dialog-actions">
        <button value="delete" type="submit" class="danger push-left" formnovalidate>Supprimer…</button>
        <button value="cancel" type="submit" formnovalidate>Annuler</button>
        <button value="save" type="submit" class="primary">Enregistrer</button>
      </div>
    </form>
  </dialog>
  <dialog id="group-edit" class="edit-dialog" aria-labelledby="group-heading">
    <form method="dialog">
      <h2 id="group-heading">Modifier le groupe</h2>
      <p id="group-text" class="muted"></p>
      <label>Œuvre <input id="group-work" list="works" /></label>
      <label>Genre <input id="group-genre" list="genres" /></label>
      <label>Compositeur <input id="group-composer" list="composers" /></label>
      <label>Arrangeur <input id="group-arranger" list="arrangers" /></label>
      <label>Ajouter l'étiquette <input id="group-tag" /></label>
      <label>Conformité
        <select id="group-review">
          <option value="">inchangée</option>
          <option value="relue">relue et corrigée</option>
          <option value="a-relire">à relire</option>
          <option value="auto">automatique (d'après la conversion)</option>
        </select>
      </label>
      <label>Difficulté
        <select id="group-difficulty">
          <option value="">inchangée</option>
          ${difficultyOptions}
        </select>
      </label>
      <label>Bibliothèque
        <select id="group-shelf">
          <option value="">inchangée</option>
          <option value="morceaux">Morceaux</option>
          <option value="exercices">Exercices</option>
        </select>
      </label>
      <div class="dialog-actions">
        <button value="cancel" type="submit" formnovalidate>Annuler</button>
        <button value="save" type="submit" class="primary">Appliquer</button>
      </div>
    </form>
  </dialog>
  <datalist id="works"></datalist>
  <datalist id="genres"></datalist>
  <datalist id="composers"></datalist>
  <datalist id="arrangers"></datalist>
  <dialog id="midi-report" class="edit-dialog wide" aria-labelledby="midi-heading">
    <form method="dialog">
      <h2 id="midi-heading">Partition convertie depuis un fichier MIDI</h2>
      <p>
        Un fichier MIDI dit quelles touches sont jouées et quand, pas comment c'est écrit : la partition a été devinée.
        Elle est jouable, mais à vérifier. Pour une partition propre : ouvrir le fichier MIDI dans MuseScore sur PC,
        corriger, exporter en MusicXML, puis importer ce fichier.
      </p>
      <div id="midi-details"></div>
      <div class="dialog-actions">
        <button value="ok" type="submit" class="primary">Compris</button>
      </div>
    </form>
  </dialog>
  <dialog id="conflict" class="edit-dialog" aria-labelledby="conflict-heading">
    <form method="dialog">
      <h2 id="conflict-heading">Quelle version garder ?</h2>
      <p id="conflict-text"></p>
      <p id="conflict-mine"></p>
      <p id="conflict-theirs"></p>
      <div class="dialog-actions">
        <button value="" type="submit">Plus tard</button>
        <button value="mine" type="submit">Garder celle d'ici</button>
        <button value="theirs" type="submit">Prendre l'autre</button>
      </div>
    </form>
  </dialog>
  <dialog id="confirm" class="edit-dialog" aria-labelledby="confirm-heading">
    <form method="dialog">
      <h2 id="confirm-heading">Supprimer la partition ?</h2>
      <p id="confirm-text"></p>
      <div class="dialog-actions">
        <button value="cancel" type="submit">Annuler</button>
        <button value="delete" type="submit" class="danger">Supprimer</button>
      </div>
    </form>
  </dialog>
`;
