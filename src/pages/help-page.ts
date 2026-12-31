import { homeLink, icon, type IconName } from '../ui/icons';
import { frenchNoteName } from '../midi/midi';
import { COMMANDS, DEFAULT_COMMAND_KEY, keyFor, savedCommandKey } from '../midi/piano-commands';
import { commandKeyboardSvg } from '../ui/command-keyboard';
import { appRoot, base } from '../ui/dom';
import { glossaryHtml, setupGlossary } from './help-glossary';

/**
 * Aide de l'app (?vue=aide) : mode d'emploi de chaque écran, des imports et exports, des raccourcis clavier et des
 * touches de commande du piano. Le tableau des touches de commande est tiré du code, pour rester juste.
 */

const app = appRoot();

// Touche de commande choisie dans les réglages (la0 par défaut) : la miniature et le tableau la suivent.
const myKey = savedCommandKey();
const commandKey = frenchNoteName(myKey);
const defaultKey = frenchNoteName(DEFAULT_COMMAND_KEY);
const ordinal = (rank: number) => `${rank}<sup>${rank === 1 ? 're' : 'e'}</sup>`;
const commandRows = COMMANDS.map(
  ({ command, label }, index) =>
    `<tr><td>${ordinal(index + 1)} blanche au-dessus</td><td><kbd>${commandKey}</kbd> + <kbd>${frenchNoteName(keyFor(myKey, command))}</kbd></td><td>${label}</td></tr>`,
).join('');

const keys = (rows: [string, string][]) =>
  `<table class="help-table"><tbody>${rows.map(([key, what]) => `<tr><td>${key}</td><td>${what}</td></tr>`).join('')}</tbody></table>`;
/** Icône d'un bouton suivie de son nom, dans un tableau de l'aide. */
const ic = (name: IconName, label: string) => `${icon(name)}${label}`;
const k = (...names: string[]) => names.map((name) => `<kbd>${name}</kbd>`).join(' ou ');

app.innerHTML = `
  <header class="toolbar">
    ${homeLink()}
    <h1>Aide</h1>
  </header>
  <main class="help">
    <nav class="help-toc" aria-label="Sommaire">
      <a href="#demarrer">Démarrer</a>
      <a href="#bibliotheque">Bibliothèque</a>
      <a href="#import">Importer</a>
      <a href="#conformite">Conformité</a>
      <a href="#stockage">Stockage et sauvegarde</a>
      <a href="#partition">Écran Partition</a>
      <a href="#exercices">Exercices</a>
      <a href="#commandes">Touches de commande du piano</a>
      <a href="#raccourcis">Raccourcis clavier</a>
      <a href="#saisie">Saisie au piano</a>
      <a href="#corriger">Corriger une partition</a>
      <a href="#pdf">PDF et impression</a>
      <a href="#accords">Entraînement aux accords</a>
      <a href="#lecture">Lecture de notes</a>
      <a href="#glossaire">Glossaire des notes et signes</a>
      <a href="#gammes">Gammes et arpèges</a>
      <a href="#oreille">Écoute et répète</a>
      <a href="#eleves">Élèves</a>
      <a href="#pratique">Suivi de pratique</a>
      <a href="#depannage">En cas de souci</a>
    </nav>
    <div class="help-content">
    <section id="demarrer">
      <h2>Démarrer</h2>
      <p>À sa première visite, chaque élève trouve en haut de la Bibliothèque un accueil en trois étapes : connecter le piano, essayer une touche, jouer le premier exercice. Il disparaît dès que l'élève a joué, ou avec « Passer l'accueil ». <a href="${base}?accueil">Revoir l'accueil</a></p>
      <ol>
        <li><strong>Brancher le piano</strong> : câble USB entre la prise <em>USB TO HOST</em> du piano et la tablette (USB‑C, câble ou adaptateur OTG) ou le PC. Allumer le piano.</li>
        <li><strong>Ouvrir l'app dans Chrome</strong> puis, sur la tablette, menu ⋮ › « Ajouter à l'écran d'accueil » : elle s'ouvre alors en plein écran et marche hors connexion.</li>
        <li><strong>Connecter le piano</strong> : entrée ${ic('plug', 'Piano')} du menu ${ic('menu', '')} de l'écran Partition (ou « Connecter le piano » de l'entraînement), puis accepter la demande de Chrome. Ensuite, le piano est reconnecté tout seul.</li>
        <li><strong>Ajouter des partitions</strong> : menu ${ic('folder', 'Partitions')} de la Bibliothèque, « Importer des partitions… » ou « Importer un dossier… » (voir <a href="#import">Importer</a>).</li>
        <li><strong>Relier un dossier de l'appareil</strong> (menu ${ic('folder', 'Partitions')} › ${ic('storage', 'Dossier de l’appareil…')}) pour ne pas dépendre de la mémoire du navigateur (voir <a href="#stockage">Stockage</a>).</li>
      </ol>
      <p>Une partition te semble pleine de signes inconnus ? Voir le <a href="#glossaire">glossaire des notes et des signes</a>.</p>
    </section>

    <section id="bibliotheque">
      <h2>Bibliothèque (écran d'accueil)</h2>
      <p>Deux bibliothèques, en onglets sous la barre : <strong>Morceaux</strong> (les vrais morceaux) et <strong>Exercices</strong> (gammes et arpèges générés, études, exemples fournis). Le nombre de partitions de chacune est entre parenthèses. L'onglet ouvert est gardé, et ce qu'on importe y est rangé. Pour changer une partition de bibliothèque : « Modifier », champ « Bibliothèque » ; pour tout un groupe : « Modifier le groupe… ».</p>
      <h3>Barre du haut</h3>
      <p>Les boutons sont des icônes : sur PC, laisser la souris dessus affiche leur nom.</p>
      ${keys([
        [ic('chords', 'Accords'), 'entraînement aux accords'],
        [ic('reading', 'Lecture de notes'), 'entraînement à la lecture de notes (voir <a href="#lecture">Lecture de notes</a>)'],
        [ic('scales', 'Gammes et arpèges'), 'exercice de gamme ou d’arpège dans toutes les tonalités, avec les doigtés (voir <a href="#gammes">Gammes et arpèges</a>)'],
        [ic('ear', 'Écoute et répète'), 'l’app joue une courte phrase, tu la rejoues d’oreille (voir <a href="#oreille">Écoute et répète</a>)'],
        [ic('stats', 'Suivi de pratique'), 'temps joué par jour, jours d’affilée, progression par partition (voir <a href="#pratique">Suivi de pratique</a>)'],
        [ic('folder', 'Partitions ▾'), 'menu des imports et de la sauvegarde (ci-dessous)'],
        [ic('pulse', 'Test MIDI'), 'test de la liaison avec le piano'],
        [ic('help', 'Aide'), 'cette page'],
      ])}
      <h3>Menu Partitions</h3>
      ${keys([
        [ic('importFile', 'Importer des partitions…'), 'ajouter une ou plusieurs partitions (MusicXML ou MIDI) ; sur PC, on peut aussi glisser les fichiers dans la page'],
        [ic('importFolder', 'Importer un dossier…'), 'ajouter toutes les partitions d’un dossier et de ses sous-dossiers, d’un coup'],
        [ic('exportFile', 'Exporter la bibliothèque'), 'enregistrer toute la bibliothèque dans un fichier de sauvegarde (.json, dossier Téléchargements)'],
        [ic('restore', 'Restaurer une sauvegarde…'), 'ajouter les partitions d’une sauvegarde ; rien n’est écrasé'],
        [ic('storage', 'Dossier de l’appareil…'), 'garder la bibliothèque dans un dossier de l’appareil (voir <a href="#stockage">Stockage</a>)'],
      ])}
      <h3>Liste des partitions</h3>
      <p>Une ligne par partition : <strong>titre</strong> (badges <em>MIDI</em> pour une conversion, <em>Saisie</em> pour une partition jouée dans l'app, nombre de mesures, dernière ouverture, meilleurs scores, étiquettes), <strong>œuvre</strong> (film, jeu, série…), <strong>genre</strong>, <strong>compositeur</strong> (et arrangeur), <strong>conformité</strong>, <strong>difficulté</strong>, <strong>j’aime</strong> (toucher le cœur : plein pour une partition aimée, barré pour une partition écartée, puis de nouveau vide). Toucher la ligne ouvre la partition. En portrait, la colonne Genre disparaît et la conformité n'est plus qu'une pastille.</p>
      ${keys([
        ['Rechercher', 'dans le titre, l’œuvre, le genre, le compositeur, l’arrangeur et les étiquettes, sans tenir compte des accents'],
        ['Grouper', 'ranger par œuvre, genre, compositeur, arrangeur, difficulté, conformité ou étiquette ; les groupes sont repliés : toucher un nom l’ouvre ou le referme (retenu d’une visite à l’autre), « Tout déplier » les ouvre tous'],
        ['Tri', 'dernières ouvertes, titre, œuvre, genre, compositeur, conformité, difficulté ou j’aime d’abord ; aussi en touchant l’en-tête d’une colonne'],
        ['Genre, Conformité, Difficulté, J’aime', 'ne montrer qu’une partie de la liste'],
        ['PDF', 'mettre la partition en pages A4 (voir <a href="#pdf">PDF</a>)'],
        ['Modifier', 'titre, œuvre, genre, compositeur, arrangeur, étiquettes, conformité, difficulté ; mesure et levée d’un MIDI ; « Supprimer… »'],
        ['Modifier le groupe…', 'donner d’un coup la même œuvre, le même genre, compositeur, arrangeur, difficulté ou conformité à tout un groupe, ou lui ajouter une étiquette ; un champ vide n’est pas touché'],
        ['Saisir', '(partitions saisies seulement) reprendre la saisie au piano'],
      ])}
      <p class="tip">Astuce pour classer un gros import : « Grouper : par œuvre », puis « Modifier le groupe… » sur chaque œuvre pour donner le genre et le compositeur.</p>
    </section>

    <section id="import">
      <h2>Importer des partitions</h2>
      <ul>
        <li><strong>MusicXML</strong> (<code>.musicxml</code>, <code>.xml</code>, <code>.mxl</code>) : le meilleur format, avec toute la notation. MuseScore, Audiveris et la plupart des sites de partitions l'exportent.</li>
        <li><strong>MIDI</strong> (<code>.mid</code>, <code>.midi</code>) : converti en partition par l'app. Le MIDI dit quelles touches sont jouées et quand, pas comment c'est écrit : mesure, levée, mains et orthographe sont devinées (voir <a href="#conformite">Conformité</a>).</li>
        <li><strong>PDF ou image</strong> : pas d'import direct ; les convertir sur PC avec Audiveris (reconnaissance de partition), corriger dans MuseScore, puis importer le MusicXML.</li>
      </ul>
      <p>Un fichier déjà présent (exactement le même) est refusé. Un nom de fichier « Œuvre - Titre » (« Final Fantasy VII - Aeris' Theme ») remplit l'œuvre tout seul.</p>
      <h3>Après l'import d'un MIDI</h3>
      <p>Une fenêtre montre, pour chaque fichier, ce qui a été lu, deviné ou perdu, avec trois réglages (aussi dans « Modifier ») :</p>
      ${keys([
        ['Mesure', 'celle du fichier, ou 2/4, 3/4, 4/4, 5/4, 6/4, 2/2, 3/8, 6/8, 9/8, 12/8'],
        ['Suggestion', 'la mesure et la levée qui font le mieux tomber les accords, les basses et les notes longues sur les premiers temps ; « Appliquer » pour la prendre. Une indication : 2/4 et 4/4, 3/4 et 6/8 se confondent souvent'],
        ['Levée', 'si le morceau commence par une mesure incomplète (le MIDI ne le dit jamais)'],
      ])}
      <p>L'aperçu « Début » montre les premières notes avec les barres de mesure : si une mélodie connue est coupée au mauvais endroit, changer la mesure ou la levée. Pour savoir quelle mesure prendre : le chiffrage écrit au début de la partition d'origine, ou compter les temps à l'oreille (bouton Lecture) : « 1-2-3 » pour une valse, « 1-2-3-4 » le plus souvent, temps divisés en trois pour 6/8 ou 12/8.</p>
    </section>

    <section id="conformite">
      <h2>Conformité : quelles partitions relire ?</h2>
      ${keys([
        ['<span class="conformity a-relire"><span class="dot"></span> à relire</span>', 'conversion MIDI faible : beaucoup de choses devinées'],
        ['<span class="conformity a-verifier"><span class="dot"></span> à vérifier</span>', 'conversion moyenne'],
        ['<span class="conformity fiable"><span class="dot"></span> fiable</span>', 'conversion sans défaut notable'],
        ['<span class="conformity relue"><span class="dot"></span> ✓ relue</span>', 'marquée relue et corrigée à la main'],
        ['<span class="conformity aucune"><span class="dot"></span> —</span>', 'non évaluée (MusicXML importé, partition saisie)'],
      ])}
      <p>Le rythme est arrondi à la double croche, ou au triolet (trois notes égales, marquées d'un 3) dans les temps qui en ont ; les traits plus rapides sont écrits en triples croches ou en quintolets (marqués d'un 5). Des notes égrenées en un instant puis tenues ensemble deviennent un accord avec le signe d'arpège (une vague verticale) : l'app l'égrène à la lecture, et accepte que tu l'égrènes, en mode attente comme en mesure. Les ralentis et les accélérations du MIDI sont suivis à la lecture et en mesure ; le tempo n'est écrit sur la partition que s'il change pour de bon.</p>
      <p>La note vient des défauts mesurés à la conversion : notes hors du rythme régulier (jeu enregistré librement), notes tenues raccourcies, mesure absente ou douteuse, mains devinées (fichier à une seule piste), armure absente. Le détail est dans l'infobulle et dans « Modifier ». Dans « Modifier » (ou « Modifier le groupe… »), « Conformité » permet de marquer une partition <em>relue et corrigée</em> ou <em>à relire</em> (utile pour un MusicXML sorti d'Audiveris) ; « automatique » revient au calcul.</p>
      <p>Les conversions écrivent jusqu'à <strong>deux voix par main</strong> : la main reste donnée par la portée (droite en haut, gauche en bas) ; la deuxième voix, hampes en bas, garde les notes tenues pendant que la même main en joue d'autres.</p>
    </section>

    <section id="stockage">
      <h2>Stockage et sauvegarde</h2>
      <p>La bibliothèque vit dans la mémoire du navigateur, que Chrome peut effacer s'il manque de place. Deux façons de la mettre à l'abri :</p>
      <h3>Dossier de l'appareil (menu ${ic('folder', 'Partitions')} › ${ic('storage', 'Dossier de l’appareil…')})</h3>
      <ul>
        <li>« Choisir un dossier… » (par exemple Documents/pianoApp) : l'app y écrit un fichier MusicXML par partition (<code>partitions/</code>) et les fiches de l'appareil (<code>appareils/</code> : titres, œuvres, réglages, scores…).</li>
        <li>Chaque modification y est recopiée toute seule : une seconde après dans la Bibliothèque ; sur les autres écrans, en revenant à la Bibliothèque ou en quittant l'app, pour ne pas gêner le jeu.</li>
        <li>Si Chrome a effacé ses données, la bibliothèque est rechargée en reliant de nouveau le dossier.</li>
        <li>Après un redémarrage, Chrome peut redemander l'autorisation : « Reprendre l'accès » (fenêtre du dossier ou bas de l'écran).</li>
        <li>Si la fenêtre dit que le navigateur ne sait pas écrire dans un dossier (certaines versions de Chrome sur Android), utiliser l'export. Sur PC, Brave bloque cet accès ; Chrome et Chromium le permettent.</li>
      </ul>
      <h3>Même bibliothèque sur le PC et la tablette</h3>
      <ul>
        <li>Garder les dossiers des deux appareils identiques avec Syncthing (PC) et Syncthing-Fork (tablette), puis relier dans pianoApp le dossier de chaque appareil.</li>
        <li>La Bibliothèque reprend ce que l'autre appareil a changé à son ouverture, en y revenant, ou avec « Synchroniser » (bas de l'écran). Rien n'est relu pendant qu'on joue.</li>
        <li>Les scores et le temps de pratique des deux appareils sont réunis. Pour le reste (titre, réglages…), le changement le plus récent est gardé ; le zoom reste propre à chaque écran.</li>
        <li>Une partition supprimée l'est partout, sauf si elle a servi sur l'autre appareil depuis.</li>
        <li>Une partition corrigée des deux côtés : l'app demande quelle version garder.</li>
        <li>« Pas encore arrivée » : Syncthing n'a pas fini de copier ; synchroniser de nouveau un peu plus tard.</li>
      </ul>
      <h3>Fichier de sauvegarde (${ic('exportFile', 'Exporter')}, ${ic('restore', 'Restaurer')})</h3>
      <p>${ic('exportFile', 'Exporter')} télécharge <code>pianoapp-bibliotheque-AAAA-MM-JJ.json</code> avec toutes les partitions, réglages et scores. ${ic('restore', 'Restaurer')} ajoute les partitions d'une sauvegarde qui manquent, sans rien écraser.</p>
    </section>

    <section id="partition">
      <h2>Écran Partition</h2>
      ${keys([
        [ic('home', 'Accueil'), 'retour à la bibliothèque (la maison est en tête de la barre sur toutes les pages)'],
        [ic('menu', 'Menu'), 'ce qui sert moins souvent (voir ci-dessous) ; une boucle active s’affiche à côté (« 3–5 »)'],
        [`${icon('first')}${icon('previous')}${icon('next')}`, 'curseur au début (de la boucle s’il y en a une), pas précédent, pas suivant'],
        [`${icon('zoomOut')} 100 % ${icon('zoomIn')}`, 'zoom de 50 à 200 %'],
        [ic('keyboard', 'Clavier'), 'afficher ou masquer le clavier à l’écran : masqué, on travaille la lecture de la partition sans aide'],
        [ic('focus', 'Concentration'), 'partition seule, sans barre ni clavier ; en sortir par F, Échap, le petit bouton en haut à droite ou la touche de commande du piano'],
        [`${icon('target')}${icon('metronome')}${icon('pause')}`, 'deux boutons d’exercice : cible pour le mode attente, métronome pour le mode en mesure ; celui qui tourne devient un bouton pause, l’autre change de mode sans perdre la mesure ; il faut d’abord connecter le piano'],
        [`${icon('play')}${icon('pause')}`, 'lecture ou pause : l’app joue la partition (par le piano s’il est branché, sinon par la tablette)'],
        ['mesure 12', 'à droite de la barre : mesure du curseur (et, si la barre est assez large, temps de chargement et d’affichage)'],
      ])}
      <h3>${ic('menu', 'Menu')}</h3>
      ${keys([
        [ic('plug', 'Piano'), 'connecter le piano (MIDI) ; une fois connecté, l’entrée affiche son nom en vert'],
        [ic('names', 'Noms des notes'), 'sous les têtes : aucun, do ré mi, C D E (chaque toucher passe au suivant)'],
        [ic('hands', 'Couleur par main'), 'main droite en bleu, gauche en violet (✓ quand c’est actif)'],
        [ic('study', 'Parcours d’étude'), 'apprendre le passage en boucle étape par étape (voir <a href="#parcours">Parcours d’étude</a>)'],
        [ic('weak', 'Points faibles'), 'met en boucle les mesures les plus ratées de tes derniers passages et lance l’exercice (voir <a href="#points-faibles">Points faibles</a>)'],
        [ic('replay', 'Réécouter ma prise'), 'rejoue ta dernière prise en mesure (voir <a href="#reecoute">Réécouter sa prise</a>)'],
        [ic('settings', 'Réglages'), 'ouvre la barre des réglages (ci-dessous)'],
        [ic('help', 'Aide'), 'cette aide'],
      ])}
      <p>Le menu se referme en touchant ailleurs ou avec Échap ; il reste ouvert après « Noms des notes » et « Couleur par main », pour essayer plusieurs choix.</p>
      <h3>Réglages</h3>
      <ul>
        <li><strong>Boucle</strong> : mesures A à B (« A = curseur », « B = curseur »), puis « Activer » ; lecture et exercices tournent sur ce passage. Pour la retirer : « ✕ Boucle 3–5 », sous la barre (exercice en pause).</li>
        <li><strong>Je joue</strong> : les deux mains, ou une seule (l'app joue l'autre en accompagnement).</li>
        <li><strong>Exercice</strong> : mode attente ou en mesure ; métronome ; reprendre la mesure après une faute (mode attente) ; juger les nuances (voir <a href="#nuances">Nuances</a>) ; réécoute avec la partition en sourdine (voir <a href="#reecoute">Réécouter sa prise</a>).</li>
        <li><strong>Touches de commande</strong> : commander l'app depuis le piano (voir <a href="#commandes">ci-dessous</a>) ; le bouton « Touche : … » change la touche de commande (enfoncer la touche voulue).</li>
        <li><strong>Tempo</strong> : de 50 à 120 % du tempo de la partition ; « tempo constant » (si la partition change de tempo) garde celui du début partout, sans ralentis ni accélérations ; « monter jusqu'à » active la <a href="#montee-tempo">montée de tempo</a> et choisit le tempo visé.</li>
      </ul>
      <p>Chaque partition garde sa mesure, son zoom, sa boucle, son tempo, la main jouée et ses scores. Noms des notes, couleur par main et clavier affiché sont communs à toutes.</p>
    </section>

    <section id="exercices">
      <h2>Exercices</h2>
      <p>La ligne sous la barre dit toujours quoi faire : connecter le piano, choisir le mode, <strong>Commencer</strong>.</p>
      <p><strong>Préparer</strong> te guide question par question : que veux-tu faire (découvrir, apprendre un passage, jouer en mesure, écouter), quel passage, quelle main, quel tempo. Pour choisir un passage, touche sa première puis sa dernière mesure sur la partition. Un résumé s'affiche à la fin : touche un élément pour le changer, puis <strong>C'est parti</strong>. La fois suivante, il s'ouvre directement sur ce résumé. Rien ne change tant que tu n'as pas lancé.</p>
      <ul>
        <li><strong>Changer de mode</strong> : toucher l'autre mode, même en jouant. L'exercice continue dans ce mode, au début de la mesure où tu en es.</li>
        <li><strong>Pause</strong>, puis <strong>Reprendre mesure 12</strong> ou <strong>Depuis le début</strong>. En mode attente, les compteurs continuent si le curseur n'a pas bougé ; en mesure, on repart du début de la mesure après un décompte.</li>
        <li><strong>Commencer ailleurs</strong> : toucher une mesure de la partition. Le curseur va à son début et tout se met en pause (lecture ou exercice) ; la lecture et l'exercice partent ensuite de là.</li>
        <li><strong>Score enregistré</strong> : seulement pour un passage joué du début à la fin dans le même mode. Avec une boucle, on repart toujours de son début.</li>
      </ul>
      <h3>Mode attente</h3>
      <p>La partition attend que tu joues les notes sous le curseur (un accord peut être arpégé). Vert : juste ; rouge : fausse note ; orange : trouvée après une fausse note. En fin de morceau : pourcentage de notes justes du premier coup et mesures à retravailler.</p>
      <h3>En mesure</h3>
      <p>Une mesure de décompte, puis la partition défile au tempo (métronome au choix). Chaque note est jugée à temps, en avance, en retard, manquée ou fausse ; en fin de morceau : justesse, régularité et tendance (en avance ou en retard).</p>
      <h3 id="montee-tempo">Montée de tempo</h3>
      <p>La méthode classique pour un passage difficile : le jouer lentement, puis accélérer par petits paliers. Dans les réglages, cocher « monter jusqu'à » et choisir le tempo visé, mettre le passage en boucle et lancer l'exercice <strong>en mesure</strong>, à un tempo lent (70 % par exemple). À la fin de chaque passage de boucle :</p>
      <ul>
        <li>90 % de notes justes ou plus : le tempo monte de 5 % (sans dépasser le tempo visé) ;</li>
        <li>moins de 70 % : il redescend de 5 % (pas en dessous de 50 %) ;</li>
        <li>entre les deux : il reste, le temps de consolider.</li>
      </ul>
      <p>Un message dit chaque changement. En mode attente, la partition attend tes notes : le tempo n'y règle que l'accompagnement, la montée ne s'y applique donc pas.</p>
      <h3 id="parcours">Parcours d’étude d’un passage</h3>
      <p>La méthode classique pour apprendre un passage difficile, guidée par l'app. Mettre le passage en boucle (sinon l'app prend les 4 mesures à partir du curseur), connecter le piano, puis ${ic('study', 'Parcours d’étude')} dans le menu ${icon('menu')}. Quatre étapes, toutes en mesure, sur le passage en boucle :</p>
      <ol>
        <li>main droite seule, à 60 % du tempo (l'app joue la main gauche) ;</li>
        <li>main gauche seule, à 60 % ;</li>
        <li>les deux mains, à 60 % ;</li>
        <li>les deux mains, en accélérant par paliers de 5 % jusqu'au tempo visé (réglage « monter jusqu'à »).</li>
      </ol>
      <p>Une étape est validée par 2 passages de suite à 90 % de notes justes ou plus ; l'étape suivante se règle et démarre seule. La dernière se termine sur un passage réussi au tempo visé : « Passage maîtrisé ! ». Un bandeau sous la barre montre les étapes (✓ faites, en bleu celle en cours) et la progression ; « Reprendre » relance l'exercice arrêté, « Passer » saute une étape, « Quitter » abandonne. La progression est gardée avec la partition : à la réouverture, le parcours reprend à son étape. À la fin, la main jouée d'avant revient. Changer la boucle à la main arrête le parcours.</p>
      <h3 id="routine">Routine du jour</h3>
      <p>En haut de la Bibliothèque : une séance toute prête de 10, 20 ou 30 minutes. « Commencer » ouvre la première étape ; ensuite, « Étape suivante » dans le bandeau de la page enchaîne : lecture de notes, prochain exercice du <a href="#niveaux">parcours par niveaux</a>, <a href="#points-faibles">points faibles</a> d'un morceau (mis en boucle), puis ce morceau en entier.</p>
      <p>Les étapes se cochent toutes seules, d'après le temps joué au piano dans la journée ; la dernière demande un passage complet. Le morceau est le dernier ouvert, ou celui que tu choisis. « Passer » écarte une étape pour aujourd'hui.</p>
      <h3 id="niveaux">Parcours par niveaux</h3>
      <p>En haut de l'onglet <strong>Exercices</strong> de la Bibliothèque : des gammes, des arpèges, les cinq premiers Hanon, dix études de Burgmüller et cinq de Czerny, rangés en 5 niveaux, du plus facile au plus difficile. « Travailler » ouvre le prochain exercice conseillé, « Ouvrir » n'importe quel autre : rien n'est verrouillé.</p>
      <p>Un exercice est <strong>acquis</strong> après un passage <strong>en mesure</strong>, du début à la fin, à 90 % de notes justes ou plus, au tempo indiqué (ou plus vite), avec les deux mains s'il est écrit à deux mains. La fenêtre de fin dit ce qu'il manque. Les études de Burgmüller et de Czerny s'ouvrent ralenties, au tempo visé ; le tempo de l'édition est à 100 %. Pour apprendre, ralentis le tempo, puis remonte-le.</p>
      <h3 id="points-faibles">Points faibles</h3>
      <p>Chaque morceau joué en entier enregistre ses erreurs par mesure. ${ic('weak', 'Points faibles')} (menu ${icon('menu')}, fenêtre de fin de morceau, touche ${k('W')} ou touche de commande du piano) additionne les erreurs des 5 derniers passages, prend la mesure la plus ratée avec ses voisines ratées elles aussi (3 mesures au plus), la met en boucle et lance l'exercice. Avec la montée de tempo en mesure, le passage repart à 70 %.</p>
      <h3 id="nuances">Nuances</h3>
      <p>Si la partition porte des nuances (pp, p, mp, mf, f, ff, soufflets de crescendo et diminuendo), chaque note juste est comparée à la nuance écrite, en mode attente comme en mesure, d'après la force de frappe que le piano envoie (vélocité, de 1 à 127). Force visée : pp 36, p 50, mp 62, mf 74, f 88, ff 104, à ± 12 près ; dans un soufflet, la force visée glisse de la nuance de départ vers celle qui suit. Une nuance écrite vaut pour les deux mains, sauf si la main gauche a la sienne. Les notes avant la première nuance ne sont pas jugées, ni les accents et sforzandos.</p>
      <ul>
        <li><strong>Ligne d'état</strong> : « nuance p ✓ » ou « nuance f : trop doux (62) » pour la dernière note.</li>
        <li><strong>Fenêtre de fin</strong> : part des notes à la bonne force, force moyenne de chaque nuance contre la force visée, et les nuances voisines jouées sans différence nette (« creuse le contraste »). La part juste est gardée avec le score.</li>
      </ul>
      <p>Le jugement suit le réglage du toucher du piano : en toucher fixe, toutes les notes arrivent à la même force. Décocher « juger les nuances » dans les réglages pour s'en passer.</p>
      <h3 id="reecoute">Réécouter sa prise</h3>
      <p>Chaque exercice <strong>en mesure</strong> est enregistré : les notes jouées, leur force, la pédale, avec le départ, la boucle, la main jouée et le tempo de chaque passage. ${ic('replay', 'Réécouter ma prise')} (menu ${icon('menu')}, bouton « Réécouter » de la fenêtre de fin, touche ${k('R')}) rejoue la dernière prise par le piano (ou, sans lui, le piano enregistré), après la mesure de décompte : le curseur avance au même tempo, l'accompagnement et le métronome reviennent comme pendant la prise, et chaque note est jugée de nouveau, d'où les mêmes couleurs aux mêmes endroits. Le clavier à l'écran montre les touches de la prise.</p>
      <p>Pour <strong>comparer à la partition</strong>, cocher dans les réglages « réécoute avec la partition en sourdine » : les notes écrites pour tes mains sonnent doucement sous ton jeu, et un décalage s'entend. Pendant la réécoute, la boucle et le tempo de la prise servent ; tes réglages reviennent ensuite. Une réécoute ne compte ni dans les scores ni dans le suivi de pratique ; ${icon('stop')} l'arrête. La dernière prise de chaque partition est gardée dans le navigateur (10 partitions au plus), pas dans la sauvegarde.</p>
      <h3>Lecture et accompagnement</h3>
      <p>${ic('play', 'Lecture')} joue toute la partition ; avec « Je joue : main droite », l'app joue la main gauche pendant l'exercice, et inversement.</p>
    </section>

    <section id="commandes">
      <h2>Touches de commande du piano</h2>
      <p>Pour ne pas lâcher le piano : <strong>tenir la touche de commande</strong> (${defaultKey} par défaut, la plus grave du clavier${myKey === DEFAULT_COMMAND_KEY ? '' : ` ; ici ${commandKey}, choisie dans les réglages`}) puis enfoncer une <strong>touche blanche au-dessus</strong>. Ces touches ne sont ni jouées ni jugées. Activables et réglables dans ${ic('settings', 'Réglages')} (menu ${icon('menu')}) de l'écran Partition.</p>
      <figure class="command-figure">${commandKeyboardSvg(myKey)}<figcaption>Tenir la touche orange, puis enfoncer la touche numérotée de la commande voulue.</figcaption></figure>
      <table class="help-table"><thead><tr><th>Touche blanche</th><th>Combinaison</th><th>Commande</th></tr></thead><tbody>${commandRows}</tbody></table>
      <p>Les sauts de mesure suivent l'ordre de jeu (reprises, 1re/2e fois, D.S. al Coda).</p>
    </section>

    <section id="raccourcis">
      <h2>Raccourcis clavier (PC ou clavier relié à la tablette)</h2>
      <h3>Écran Partition</h3>
      ${keys([
        [k('→', 'Espace'), 'pas suivant'],
        [k('←'), 'pas précédent'],
        [`${k('Page↓')} / ${k('Page↑')}`, 'mesure suivante / précédente (ordre de jeu)'],
        [k('Origine'), 'début de la partition'],
        [`${k('+')} / ${k('-')}`, 'zoom avant / arrière'],
        [k('N'), 'noms des notes (aucun, do ré mi, C D E)'],
        [k('M'), 'couleur par main'],
        [k('K'), 'afficher ou masquer le clavier à l’écran'],
        [k('F'), 'mode concentration (partition seule), ou en sortir'],
        [k('Échap'), 'fermer le menu, ou sortir du mode concentration'],
        [k('B'), 'ouvrir ou fermer les réglages'],
        [k('W'), 'points faibles : boucle sur les mesures les plus ratées'],
        [k('R'), 'réécouter ta dernière prise en mesure'],
        [k('P'), 'lecture ou pause'],
        [k('?', 'F1'), 'aide'],
      ])}
      <h3>Écran Saisie</h3>
      ${keys([
        [`${k('1')} à ${k('5')}`, 'ronde, blanche, noire, croche, double croche'],
        [k('.'), 'pointée'],
        [k('0'), 'silence'],
        [`${k('D')} / ${k('G')}`, 'saisir la main droite / gauche'],
        [`${k('←')} / ${k('→')}`, 'note précédente / suivante'],
        [k('I'), 'insérer avant la sélection'],
        [k('Suppr', 'Retour arrière'), 'supprimer'],
        [k('F'), 'orthographe do♯ ↔ ré♭'],
        [k('Échap'), 'désélectionner'],
        [k('Ctrl+Z'), 'annuler'],
        [k('P'), 'écouter'],
        [`${k('+')} / ${k('-')}`, 'zoom'],
      ])}
      <h3>Bibliothèque</h3>
      ${keys([[k('?', 'F1'), 'aide']])}
    </section>

    <section id="saisie">
      <h2>Saisie au piano</h2>
      <p>Pour les partitions déjà saisies dans l'app (badge <em>Saisie</em>) : bouton « Saisir » de leur ligne dans la Bibliothèque. On n'en crée plus de nouvelles. Une main à la fois : choisir la durée, jouer la note ou l'accord au piano (l'accord est écrit quand toutes les touches sont relâchées) ou toucher le clavier à l'écran. Pour corriger : sélectionner une note (toucher, ou ◀ ▶) puis la rejouer. Tout est enregistré au fur et à mesure ; ${ic('score', 'Jouer la partition')} l'ouvre dans l'écran Partition.</p>
    </section>

    <section id="corriger">
      <h2>Corriger une partition</h2>
      <p>Dans l'écran Partition, menu ${ic('menu', 'Menu')}, « Corriger la partition » : quelques mesures s'affichent autour de celle en cours. Les partitions saisies au piano s'ouvrent, elles, dans l'écran Saisie.</p>
      <ul>
        <li><strong>Changer une note</strong> : la toucher (elle devient orange), puis jouer la bonne au piano ou sur le clavier à l'écran. Le rythme ne change pas ; une note prolongée par une liaison change en entier.</li>
        <li><strong>Ajouter à l'accord</strong> : bouton allumé, chaque touche jouée s'ajoute à l'accord de la note choisie. Sur un silence, la touche jouée écrit une note à sa place.</li>
        <li><strong>Supprimer</strong> : retire la note choisie ; seule, elle laisse un silence.</li>
        <li><strong>♯ ↔ ♭</strong> : même touche, autre écriture (do♯ ou ré♭).</li>
        <li>${ic('undo', 'Annuler')} et ${ic('redo', 'Rétablir')} ; ${ic('play', 'Écouter')} joue la mesure choisie en boucle.</li>
      </ul>
      <p>Tout est enregistré au fur et à mesure. L'original est gardé : « Revenir à l'original » efface toutes les corrections. Une partition corrigée porte le badge <em>Corrigée</em> dans la Bibliothèque. Les reprises ne sont pas dessinées dans l'extrait, mais elles restent dans la partition.</p>
    </section>

    <section id="pdf">
      <h2>PDF et impression</h2>
      <p>Bouton « PDF » d'une ligne de la Bibliothèque : la partition est mise en pages (A4 portrait, A4 paysage ou Lettre US ; taille des notes de 70 à 130 %), avec titre, œuvre et compositeur de la fiche. « Imprimer / PDF… » ouvre la boîte d'impression : choisir « Enregistrer au format PDF » comme imprimante.</p>
    </section>

    <section id="accords">
      <h2>Entraînement aux accords</h2>
      <p>${ic('chords', 'Accords')} : l'app tire un accord (types cochés : majeur, mineur…), à jouer au piano dans n'importe quelle position et à n'importe quelle octave ; l'accord suivant vient quand toutes les touches sont relâchées. « Afficher les notes » donne la réponse, « Passer » change d'accord sans le compter.</p>
    </section>

    <section id="lecture">
      <h2>Lecture de notes</h2>
      <p>${ic('reading', 'Lecture de notes')} dans la Bibliothèque : une note s'affiche sur la portée, à jouer au piano (ou à toucher sur le clavier à l'écran). Le temps pour la trouver s'affiche ; la note suivante vient tout de suite.</p>
      <ul>
        <li><strong>Clé</strong> : sol (main droite), fa (main gauche) ou les deux en alternance.</li>
        <li><strong>Niveau</strong> : 1 = notes de la portée ; 2 = jusqu'à deux lignes supplémentaires ; 3 = avec dièses et bémols. Le niveau monte tout seul quand les 20 dernières notes sont trouvées à 90 % du premier coup, en 3 s en moyenne au plus.</li>
        <li><strong>Notes difficiles</strong> : une note ratée ou lente revient plus souvent ; « À revoir » cite les plus difficiles. Ces statistiques sont gardées d'une séance à l'autre (« Remettre les statistiques à zéro » pour repartir de rien).</li>
        <li><strong>N'importe quelle octave</strong> : pour débuter, un do joué à n'importe quelle hauteur compte pour un do. Sinon, il faut la bonne touche (do4 = do central).</li>
        <li><strong>Afficher le nom</strong> : donne la réponse, nom et touche.</li>
      </ul>
      <p>Le nom de chaque note sur les deux portées est dans le <a href="#glossaire-portee">glossaire</a>.</p>
    </section>

    ${glossaryHtml()}

    <section id="gammes">
      <h2>Gammes et arpèges</h2>
      <p>${ic('scales', 'Gammes et arpèges')} dans la Bibliothèque. L'app écrit l'exercice, montée puis descente, et l'affiche aussitôt :</p>
      <ul>
        <li><strong>Exercice</strong> : gamme majeure, mineure naturelle, harmonique ou mélodique (6e et 7e haussées en montant, naturelle en descendant), arpège majeur ou mineur.</li>
        <li><strong>Tonalité</strong> : les 12 tonalités majeures ou mineures, avec leur armure et les altérations exactes (do♯ en ré mineur harmonique, fa𝄪 en sol♯ mineur) ; « Au hasard » en tire une autre.</li>
        <li><strong>Mains</strong> : droite, gauche, ou les deux en mouvement parallèle (une ou deux octaves d'écart) ; <strong>étendue</strong> 1 ou 2 octaves ; <strong>rythme</strong> en noires ou en croches ; <strong>tempo</strong> écrit de 40 à 120 à la noire.</li>
        <li><strong>Doigtés</strong> usuels au-dessus des notes de la main droite, au-dessous pour la gauche, pour toutes les gammes majeures et les mineures courantes ; pour les arpèges, seulement sur les accords de touches blanches (do, fa, sol majeur ; la, ré, mi mineur). Ailleurs, la page le dit plutôt que de deviner.</li>
      </ul>
      <p>« Travailler en mesure » ou « Mode attente » range l'exercice dans la bibliothèque (œuvre « Gammes et arpèges », une fiche par réglage, retrouvée avec ses scores quand on y revient) et l'ouvre dans l'écran Partition : boucle, <a href="#montee-tempo">montée de tempo</a>, <a href="#nuances">nuances</a> et <a href="#reecoute">réécoute</a> y servent comme pour un morceau.</p>
    </section>

    <section id="oreille">
      <h2>Écoute et répète</h2>
      <p>${ic('ear', 'Écoute et répète')} dans la Bibliothèque. « Commencer » : l'accord de la tonalité sonne (repère, une octave plus bas, décochable), puis une courte phrase. Rejoue-la au piano ou sur le clavier à l'écran, note après note : chaque note retrouvée s'affiche dans sa pastille ; une fausse note fait reprendre la phrase au début. Les touches jouées pendant que l'app joue ne comptent pas.</p>
      <ul>
        <li><strong>Phrase trouvée</strong> : elle s'affiche sur une portée, puis la suivante arrive seule après 2,5 secondes.</li>
        <li><strong>Réécouter</strong> (ou Espace) autant de fois que nécessaire, sans pénalité ; <strong>Montrer</strong> donne la solution (portée et touches en bleu), la phrase ne compte alors pas comme trouvée du premier coup ; <strong>Passer</strong> change de phrase.</li>
        <li><strong>Niveaux</strong> : 1 = 3 notes conjointes sur les cinq premiers degrés, en partant de la tonique ; 2 = 4 notes avec des sauts de tierce ; 3 = 5 notes sur l'octave, sauts jusqu'à la quinte ; 4 = 6 notes autour de la tonique ; 5 = 8 notes sur plus d'une octave. Le niveau monte seul après 6 phrases trouvées du premier coup sur les 8 dernières.</li>
        <li><strong>Tonalité</strong> : do, sol, fa, ré, si♭ majeur, la, mi, ré mineur (harmonique) ; <strong>tempo</strong> lent, modéré ou allant ; « n'importe quelle octave » pour débuter.</li>
      </ul>
      <p>Statistiques et réglages gardés dans le navigateur ; le temps passé compte dans le <a href="#pratique">suivi de pratique</a> (« oreille »).</p>
    </section>

    <section id="eleves">
      <h2>Élèves</h2>
      <p>${ic('pupil', 'Élèves')} en haut de la Bibliothèque : une session par personne, sans mot de passe. Chacun a ses scores, son suivi de pratique, sa routine, son parcours et ses réglages. À plusieurs, l'app demande « Qui joue ? » à l'ouverture, et le nom de l'élève reste affiché dans la barre.</p>
      <p>Les partitions sont communes : modifier un titre ou supprimer une partition vaut pour tout le monde. « Exporter » et le dossier de l'appareil gardent tous les élèves. Supprimer un élève efface sa progression, pas les partitions ; le premier élève peut seulement être renommé.</p>
    </section>

    <section id="pratique">
      <h2>Suivi de pratique</h2>
      <p>${ic('stats', 'Suivi de pratique')} dans la Bibliothèque. L'app compte le temps passé à jouer, à partir des notes jouées au piano, sur l'écran Partition, la lecture de notes, les accords et « Écoute et répète » : entre deux notes à moins de 10 secondes d'écart, tout le temps compte ; après une pause plus longue, le compte reprend à la note suivante. Ouvrir l'app sans jouer ne compte rien, les touches de commande non plus.</p>
      <ul>
        <li><strong>Chiffres clés</strong> : aujourd'hui, 7 derniers jours, jours d'affilée (avec le record), depuis le début. Un jour compte pour la série à partir de 5 minutes de jeu ; la série n'est pas perdue avant la fin de la journée.</li>
        <li><strong>Calendrier</strong> : un carré par jour depuis un an, plus foncé quand tu as joué plus longtemps ; toucher un carré donne le temps du jour.</li>
        <li><strong>Temps joué par jour</strong> : les 30 derniers jours en barres (plus claires sous 5 minutes), avec le détail au survol (partitions, lecture, accords) et les chiffres dans « Voir les chiffres ».</li>
        <li><strong>Temps par semaine et par activité</strong> : une barre par semaine, du lundi au dimanche, partagée entre morceaux, exercices, lecture de notes, accords et oreille ; la légende donne la part de chacun sur toute la période.</li>
        <li><strong>Progression par partition</strong> : temps joué, nombre de passages complets enregistrés, dernière et meilleure justesse ; toucher une partition montre la courbe de ses passages (mode attente en bleu, en mesure en orange), puis les trois graphiques suivants.</li>
        <li><strong>Tempo</strong> : vitesse de chaque passage complet joué en mesure, une courbe par main. Repère plein à partir de 90 % de notes justes, vide en dessous ; en pointillés, le tempo visé d'un exercice du parcours.</li>
        <li><strong>Rythme et nuances</strong> : à chaque passage complet, part des notes jouées à temps (en mesure seulement) et part des notes jouées à la force écrite (p, mf, f…), si la partition a des nuances et que leur jugement est coché.</li>
        <li><strong>Erreurs par mesure</strong> : une ligne par passage (les 20 derniers, le plus récent en bas), une case par mesure, plus foncée quand il y a plus d'erreurs. Toucher une colonne, puis « Travailler… » : la partition s'ouvre avec ces mesures en boucle. Pour un long morceau, une colonne regroupe plusieurs mesures.</li>
      </ul>
      <p>Le suivi est gardé dans le navigateur et recopié dans la sauvegarde (${ic('exportFile', 'Exporter')}) et le dossier de l'appareil ; la restauration le fusionne sans rien compter deux fois.</p>
    </section>

    <section id="depannage">
      <h2>En cas de souci</h2>
      <ul>
        <li><strong>Travailler sans piano</strong> : la lecture, l'accompagnement et la saisie sonnent avec un piano enregistré, même hors connexion, de quoi écouter et vérifier une partition. Sons : Salamander Grand Piano, par Alexander Holm (<a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a>).</li>
        <li><strong>Piano non détecté</strong> : page « MIDI » pour tester ; vérifier le câble (câble de données, pas de charge seule), allumer le piano avant de connecter, accepter la demande de Chrome. Chrome exige une adresse sécurisée (https) pour le MIDI.</li>
        <li><strong>Pas de son à la lecture</strong> : le son passe par le piano quand il est branché ; vérifier son volume. Sinon, l'app joue avec un piano enregistré : vérifier le volume de la tablette ou du PC.</li>
        <li><strong>Une partition MIDI sonne juste mais se lit mal</strong> : régler la mesure et la levée dans « Modifier » ; pour une partition propre, ouvrir le MIDI dans MuseScore sur PC, corriger, exporter en MusicXML et l'importer.</li>
        <li><strong>Bibliothèque vide après une mise à jour de Chrome</strong> : menu ${ic('folder', 'Partitions')} › « Dossier de l’appareil… » pour relier le dossier, ou « Restaurer une sauvegarde… » avec la dernière sauvegarde.</li>
      </ul>
    </section>
    </div>
  </main>
`;

setupGlossary(app);

// Sommaire : la section en cours de lecture est mise en valeur, la dernière dont le titre a passé le haut de l'écran.
const toc = document.querySelector<HTMLElement>('.help-toc')!;
const links = [...toc.querySelectorAll('a')];
const sections = links.map((link) => document.getElementById(link.hash.slice(1))!);
/** Hauteur sous laquelle un titre compte comme atteint : la barre du haut et un peu de marge. */
const READING_LINE = 120;
let current: HTMLAnchorElement | undefined;
function markCurrent(): void {
  const passed = sections.findLastIndex((section) => section.getBoundingClientRect().top <= READING_LINE);
  const link = links[Math.max(passed, 0)];
  if (link === current) return;
  current?.removeAttribute('aria-current');
  link.setAttribute('aria-current', 'true');
  current = link;
  // Sommaire plus haut que l'écran : il suit, sans faire bouger la page.
  toc.scrollTop += link.getBoundingClientRect().top - toc.getBoundingClientRect().top - (toc.clientHeight - link.offsetHeight) / 2;
}
document.addEventListener('scroll', markCurrent, { passive: true });
window.addEventListener('resize', markCurrent);
markCurrent();
