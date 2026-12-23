# Projet pianoApp

Init le 2026-12-23 11:14
Chemin : pianoApp

## Objet

Application Android d'assistance au piano, installée sur une tablette Samsung Galaxy Tab A8 remise à zéro. Elle tient une bibliothèque de partitions (importées ou saisies dans l'app), affiche la partition avec toutes ses indications et vérifie en direct les notes jouées, reçues en MIDI depuis le piano numérique Yamaha relié à la tablette. Un mode entraînement propose aussi des accords aléatoires à jouer.

## Fonctionnement

- **Partitions** : stockées en MusicXML. Les PDF sont convertis sur PC (Audiveris, puis correction dans MuseScore) avant l'import.
- **Notes jouées** : reçues en MIDI depuis le piano, relié en USB à la tablette, par l'API Web MIDI de Chrome.
- **App** : application web installable (PWA) en TypeScript (Vite), hébergée sur GitHub Pages et ouverte dans Chrome sur la tablette ; partition affichée par OpenSheetMusicDisplay ; bibliothèque stockée dans le navigateur (IndexedDB).

- **Affichage** (`src/score-view.ts`) : seul module qui parle à OpenSheetMusicDisplay ; charge une partition (texte MusicXML ou fichier `.musicxml`, `.xml`, `.mxl`), l'affiche avec son curseur, donne les notes à jouer sous le curseur et colore leurs têtes (couleurs gardées après un nouveau rendu), gère le zoom (50 à 200 %) et mesure les temps de chargement et d'affichage.
- **Bibliothèque** (`index.html`, `src/library-page.ts`, `src/library.ts`) : écran d'accueil de l'app.
  - **Liste** : une ligne par partition (titre, compositeur, nombre de mesures, date de dernière ouverture, meilleurs scores en mode attente et en mesure, nombre de passages, difficulté) ; toucher la ligne ouvre la partition. Recherche dans le titre et le compositeur (sans tenir compte des accents ni des majuscules). Tri par dernière ouverture, titre ou difficulté (gardé dans le navigateur, clé `pianoApp.librarySort`), filtre par difficulté (dont « non notées »).
  - **Difficulté** : choisie par l'utilisateur, de 1 à 5 étoiles (très facile, facile, moyen, difficile, très difficile), ou non notée ; triée du plus facile au plus difficile, non notées à la fin.
  - **Import** : bouton « Importer… » (plusieurs fichiers à la fois) ou glisser-déposer sur PC ; fichiers `.musicxml`, `.xml`, `.mxl`, ou MIDI (ci-dessous). Chaque fichier est lu par OSMD dès l'import : illisible, il est refusé avec le message d'erreur. Titre et compositeur sont tirés du fichier (sans titre : nom du fichier). Un fichier identique à une partition déjà présente (même empreinte SHA-256) est refusé. Le fichier d'origine est gardé tel quel.
  - **Import MIDI** (`.mid`, `.midi`) : le fichier est converti en MusicXML à l'import (`src/midi-file.ts`, `src/midi-to-musicxml.ts`) ; la bibliothèque garde cette partition, marquée d'un badge « MIDI ». Une fenêtre montre ensuite, pour chaque fichier, ce qui a été lu, deviné ou perdu (aussi dans « Modifier ») et conseille MuseScore pour une partition propre. Doublon contrôlé sur le fichier MIDI d'origine. Règles de conversion :
    - **Lecture** : formats 0 et 1, notes de toutes les pistes sauf les percussions (canal 10) ; pédale, contrôleurs et changements d'instrument ignorés.
    - **Mesure, armure, tempo** : les premiers du fichier, sinon 4/4, do majeur et ♩ = 120 ; leurs changements en cours de morceau ne sont pas suivis (signalé).
    - **Rythme** : début et fin des notes arrondis à la double croche (triolets non reconnus) ; une part de notes loin de la grille au-delà de 10 % est signalée (jeu enregistré librement). Les durées sont écrites en valeurs de notes (pointées comprises) alignées sur les temps, liées au besoin, et coupées à la barre de mesure avec une liaison de prolongation ; une mesure vide devient une pause.
    - **Mains** : avec exactement deux pistes de notes, la plus aiguë en moyenne va à la main droite ; sinon tout est réuni et séparé au do central (do4 et au-dessus à droite).
    - **Une voix par main** : les notes qui commencent ensemble forment un accord, qui dure jusqu'à sa note la plus longue sans dépasser l'accord suivant de la même main ; une note tenue sous d'autres est donc raccourcie (nombre signalé). Les trous deviennent des silences.
    - **Orthographe** : dièses si l'armure est en dièses ou sans altération, bémols si elle est en bémols.
    - **Titre** : nom de la piste d'en-tête, sinon nom du fichier ; les noms génériques posés par les logiciels (« control track » de LilyPond, « Track 1 », « Untitled »…) sont ignorés.
    - **Levée** : le MIDI ne dit pas si le morceau commence par une mesure incomplète, et aucune détection sûre n'existe ; elle se règle à la main (choix « Levée », de la double croche à la mesure moins une double croche, en valeurs de notes), dans la fenêtre d'import et dans « Modifier ». Chaque choix reconvertit depuis le MIDI d'origine et enregistre tout de suite ; un aperçu montre le début de la main droite en noms de notes avec les barres de mesure (Für Elise, levée d'une croche : « mi5 ré♯5 | mi5 ré♯5 mi5 si4 ré5 do5 | la4 … »). La levée devient la mesure 0 (`implicit="yes"`) ; mesure du curseur et boucle de la fiche sont oubliées (les numéros changent), titre et difficulté gardés. Limite : quand le MIDI joue les reprises en entier, une fin de reprise incomplète (1re fois) décale à nouveau les barres plus loin (Für Elise après la mesure 8).
    - **MIDI d'origine** : gardé dans la fiche (`midiData`, en base64, quelques Ko), donc aussi dans la sauvegarde ; les partitions importées avant cette version ne l'ont pas : les réimporter pour régler leur levée.
  - **Modifier** : titre, compositeur et difficulté, dans la fiche de la bibliothèque seulement (la partition affichée garde le titre et le compositeur écrits dans son fichier). **Supprimer** : après confirmation, avec ses réglages et ses scores.
  - **Partitions d'exemple** : chacune ajoutée une seule fois (au premier lancement, ou à l'arrivée d'un nouvel exemple) ; supprimée, elle ne revient pas. « Exercice en do majeur » (difficulté 1, clé `pianoApp.sampleAdded`) et « Démonstration de la notation » (difficulté 3, clé `pianoApp.sampleAdded.demonstration`).
  - **Stockage** (IndexedDB, base `pianoApp`) : magasin `scores` (fiches, avec un index sur l'empreinte) et magasin `files` (fichiers), pour lister sans charger les fichiers. Après un import, l'app demande à Chrome de protéger le stockage (`navigator.storage.persist()`), sinon il peut l'effacer quand la place manque ; le bas de l'écran indique le nombre de partitions, la place utilisée et si le stockage est protégé (Chrome l'accorde surtout à une app installée).
  - **Sauvegarde** : « Exporter » télécharge `pianoapp-bibliotheque-AAAA-MM-JJ.json` (format `pianoApp-bibliotheque`, version 1 : fiches complètes, réglages et scores compris, fichiers en base64). « Restaurer… » fusionne une sauvegarde : les partitions absentes sont ajoutées avec leurs réglages et leurs scores, celles déjà présentes (même fichier) sont laissées telles quelles.
  - OSMD n'est chargé qu'au premier import, pour que la bibliothèque s'ouvre vite.
- **Saisie au piano** (`saisie.html?id=<identifiant>`, `src/editor-page.ts`, `src/score-model.ts`) :
  - **Création** : bouton « Nouvelle partition » de la bibliothèque : titre, compositeur, mesure (2/4, 3/4, 4/4, 2/2, 3/8, 6/8, 9/8, 12/8), armure (7 bémols à 7 dièses) et tempo ; la partition (badge « Saisie ») s'ouvre dans l'écran Saisie. Bouton « Saisir » de la bibliothèque pour y revenir.
  - **Modèle** : une suite d'accords et de silences par main, avec leurs durées (unité : la triple croche), gardée dans la fiche (`model`) ; le MusicXML en est tiré à chaque modification (`src/musicxml-writer.ts`, commun avec la conversion MIDI : barres placées seules, notes coupées et liées à la barre, valeurs alignées sur les temps). Enregistrement automatique 0,4 s après chaque modification et en quittant la page. Renommer la partition dans la bibliothèque réécrit son fichier.
  - **Saisie** : une main à la fois (« Main droite », « Main gauche », touches D et G), chacune avec sa suite. Durée choisie dans la palette (ronde, blanche, noire, croche, double croche : touches 1 à 5 ; « Pointée » ou `.` ; choisir une valeur retire le point). Au piano, les touches enfoncées ensemble forment un accord, écrit quand toutes sont relâchées ; au clavier virtuel, une touche touchée est écrite (et jouée) aussitôt. « Silence » ou 0 ajoute un silence.
  - **Curseur de saisie** : le curseur de la partition montre où ira la prochaine note ; une mesure vide est ajoutée à l'affichage pour lui faire une place (pas dans le fichier enregistré).
  - **Correction** : toucher une note ou un silence le sélectionne (surligné en orange, ses touches en bleu sur le clavier, sa durée dans la palette) ; ◀ ▶ (flèches) passent au voisin, Échap revient à l'ajout en fin de main. Jouer remplace les hauteurs (même durée) et passe au suivant ; choisir une durée la change ; « Insérer avant » (I) place la prochaine saisie avant la sélection ; « Supprimer » (Suppr, ou la dernière note en ajout) ; « ♯ ↔ ♭ » (F) retourne l'orthographe des touches noires de la sélection (ou de la dernière note). Toucher après la fin d'une main revient à l'ajout dans cette main.
  - **Annuler** (Ctrl+Z) : jusqu'à 200 modifications. **Écouter** (P) : lecture depuis le début avec le lecteur de l'écran Partition ; « Jouer la partition » ouvre l'écran Partition.
  - **Limites** : une voix par main, pas de triolets, ni nuances, ni doigtés, ni liaisons d'expression ; les partitions importées ne sont pas modifiables ici.
  - **Toucher** : `ScoreView.noteAt` cherche la note ou le silence dessiné le plus proche (la recherche d'OSMD ignore les silences), et sa main par la portée de sa mesure (un silence de mesure entière n'est pas toujours rattaché à sa portée côté partition).
- **Écran Partition** (`partition.html?id=<identifiant>`, `src/score-page.ts`) : ouvre la partition de la bibliothèque dont l'identifiant est dans l'adresse (inconnu : message et lien vers la bibliothèque). Hors connexion, la page en cache sert pour tous les identifiants (`ignoreURLParametersMatching` de Workbox).
  - **Réglages par partition** : mesure du curseur, zoom, boucle, tempo et « Je joue » sont enregistrés dans sa fiche moins d'une seconde après chaque changement (et en quittant la page), et rendus à la réouverture. Une partition jamais ouverte démarre au début, à 100 %, les deux mains. Les noms des notes et la couleur par main restent des choix communs à toutes les partitions.
  - **Scores** : chaque passage complet (mode attente ou en mesure) est ajouté à la fiche (date, exercice, pourcentage, notes, fausses notes, durée, et part des notes à temps en mesure) ; la fenêtre de fin indique « Premier passage enregistré », « Nouveau record ! (précédent : …) » ou le meilleur score, comparé au même exercice seulement. Les scores enregistrés avant le mode en mesure comptent pour le mode attente.
  - **Piano** : si Chrome a déjà autorisé le MIDI, il est connecté sans clic à l'ouverture de la page (de même sur l'écran Entraînement) ; sinon, bouton « Piano ».
- **Barre de l'écran Partition** : barre d'outils (bibliothèque, curseur début/précédent/suivant, zoom, noms, mains, réglages, piano, exercice « Mode attente » ou « En mesure », lecture) et une ligne d'état (temps mesurés, mesure sous le curseur, tempo et son pendant la lecture). Bouton du piano : « Piano », puis « Piano ✓ » une fois connecté (nom de l'appareil en infobulle). Liens « Accords » (entraînement) et « MIDI » (test). Le bouton « Réglages » ouvre une barre : boucle, « Je joue », exercice, métronome et reprise après une faute, touches de commande, tempo, source du son, puis l'aide des touches de commande. Raccourcis clavier : → ou Espace (suivant), ← (précédent), Page précédente et Page suivante (mesure précédente ou suivante), Origine (début), + et − (zoom), N (noms des notes), M (couleur par main), B (barre des réglages), P (lecture / pause).

- **MIDI** (`src/midi.ts`) : classe `MidiInput` autour de l'API Web MIDI. Elle demande l'accès (autorisation de Chrome la première fois, HTTPS ou localhost obligatoire), écoute toutes les entrées branchées et suit les branchements et débranchements. Elle décode les messages : note enfoncée (avec la vélocité), note relâchée (un note-on de vélocité 0 compte comme relâchée) et pédale de sustain (contrôleur 64). Elle tient la liste des notes enfoncées. Elle envoie aussi des notes au piano, par la sortie MIDI de même nom que l'entrée branchée (sinon la première sortie), pour la lecture. Les ports virtuels « Midi Through » (Linux), qui renvoient tel quel ce qu'ils reçoivent sans faire de son, sont ignorés en entrée comme en sortie : sans vrai piano, la lecture passe par le synthétiseur. Filtre d'écho : si le piano renvoie une note que l'app vient de lui faire jouer (même note, même type, à 150 ms près), elle n'est pas prise pour une note jouée ; chaque envoi n'efface qu'un seul écho. Noms des notes en français et en anglais, do central (MIDI 60) = do4 / C4.
- **Page de test MIDI** (`midi-test.html`, `src/midi-test.ts`) : bouton « Connecter le piano », appareils détectés, notes enfoncées en gros, pédale, journal des 50 derniers événements et délai de traitement. Liens entre les trois pages (Partition, Entraînement, Test MIDI) dans leurs barres d'outils.

- **Mode attente** (`src/practice.ts`, `src/step-matcher.ts`) : bouton « Connecter le piano » puis « Mode attente » dans la barre d'outils. La partition repart du début et n'avance que quand toutes les notes du pas en cours (position du curseur, les deux mains) ont été jouées, dans n'importe quel ordre : un accord peut être arpégé. Les positions sans note à jouer sont sautées : silences, suites de liaison de durée, notes d'ornement, notes invisibles. Couleurs posées sur les têtes de notes :
  - **vert** : juste du premier coup ;
  - **rouge** : note encore à trouver après une fausse note ;
  - **orange** : juste mais après une fausse note sur ce pas.

  Ligne d'état : notes à jouer, dernière fausse note, compteurs (justes, après erreur, fausses notes). Déplacer le curseur à la main fait reprendre le mode attente à la nouvelle position. Ouvrir une partition l'arrête.
  - **Reprise après une faute** (case « reprendre la mesure après une faute », gardée dans le navigateur, clé `pianoApp.restartOnWrong`, décochée par défaut) : après une fausse note, la note reste rouge 0,6 s (touches ignorées pendant ce temps), puis le curseur revient au début de la mesure, dans l'ordre de jeu. Les notes rejouées jusqu'au pas de la faute ne comptent pas ; celles de ce pas comptent « après erreur » (orange). Toute fausse note compte, même pendant la reprise.
- **Touches de commande du piano** (`src/piano-commands.ts`) : pour piloter l'écran Partition sans toucher la tablette. Tenir la touche de commande (la0 par défaut, la plus grave d'un 88 touches), puis enfoncer une touche blanche au-dessus :

  | Tenir la0 + | Action |
  |---|---|
  | si0 | mesure précédente |
  | do1 | recommencer (début de la boucle ou de la partition) |
  | ré1 | mesure suivante |
  | mi1 | démarrer ou arrêter l'exercice choisi |
  | fa1 | lecture ou pause |
  | sol1 | boucle sur la mesure du curseur, ou la retirer |

  - **Filtre** : la touche de commande et les touches enfoncées pendant qu'elle est tenue sont gardées par `MidiInput.setInterceptor` avant tout le reste : jamais jugées, ni montrées sur le clavier virtuel (le piano les fait sonner quand même). Une touche noire ou une 7e touche blanche ne fait rien. Conséquence : une partition qui demande la touche de commande ne peut pas être jouée avec les touches de commande actives.
  - **Réglages** : case « touches de commande » (clé `pianoApp.pianoCommands`, cochée par défaut) ; bouton « Touche : la0 » puis enfoncer la touche voulue sur le piano (clé `pianoApp.commandKey`), pour un piano sans la0 par exemple ; les touches de commande suivent (les 6 touches blanches au-dessus). L'aide sous la barre des réglages donne les combinaisons.
  - **Confirmation** : une bulle au milieu de l'écran pendant 1,5 s (« ◀ mesure 4 », « Boucle sur la mesure 5 », « Exercice arrêté »…).
  - **Sauts de mesure** : dans l'ordre de jeu, reprises comprises (après la reprise, « précédente » ramène à la mesure jouée juste avant, pas à celle d'avant dans le fichier) ; avec une boucle, on reste dans ses mesures. Ils ne cassent pas ce qui tourne : le mode attente reprend à la nouvelle mesure, la lecture continue de là, le mode en mesure repart de là après un décompte. Un passage en mesure commencé en cours de partition donne son bilan, sans l'enregistrer (« Commencé en cours de partition : non enregistré. »).
- **Notation affichée** (vérifiée avec la « Démonstration de la notation ») : portées de piano avec accolade, clés, armure et chiffrage (et leurs changements, avec rappel en fin de ligne), levée, numéros de mesure, notes, silences, altérations (dont bécarres), liaisons de durée et d'expression, ligatures, triolets, accords, deux voix sur une portée, notes d'ornement, trille, mordant, arpège, accents, staccato, tenuto, point d'orgue, nuances et soufflets, tempo et indications (« Andante », « rit. »), doigtés, pédale, 8va, reprises, cases de 1re et 2e fois, segno, coda, « To Coda », « D.S. al Coda ».
- **Mode en mesure** (`src/tempo-practice.ts`, `src/timing-judge.ts`) : réglage « Exercice » de la barre des réglages (« mode attente » ou « en mesure », gardé dans le navigateur, clé `pianoApp.exercise`) ; le bouton de la barre d'outils devient « En mesure ». La partition défile au tempo réglé, comme en lecture, après une mesure de décompte (tics du métronome, temps fort plus aigu) ; l'app joue l'autre main selon « Je joue », rien avec « les deux mains ».
  - **Jugement** : chaque note attendue est jugée sur l'instant de l'appui (horodatage MIDI). « À temps » à ± 12 % d'une noire (entre 50 et 100 ms), sinon « en avance » ou « en retard » jusqu'à ± 35 % d'une noire (entre 120 et 300 ms) ; au-delà, la note est « manquée », et une touche qui ne correspond à aucune note proche est une fausse note. À ♩ = 80 : ± 90 ms à temps, ± 262 ms au plus. Une note jouée en avance est mise de côté jusqu'à ce que son pas arrive.
  - **Couleurs** : vert à temps, orange en avance ou en retard, rouge manquée. Clavier virtuel : touches attendues dans leur fenêtre de jeu, touche enfoncée verte si elle vient d'être jugée juste.
  - **Métronome** : case « métronome » de la barre des réglages (clé `pianoApp.metronome`, cochée par défaut) : tic sur chaque temps pendant le morceau ; le décompte a toujours lieu. Son Web Audio, même quand le piano joue l'accompagnement.
  - **Ligne d'état** : « Décompte… », puis compteurs (à temps, en avance, en retard, manquées, fausses) et dernier jugement (« ré4 en retard de 150 ms »). En boucle, chaque retour au début efface les couleurs et donne le pourcentage du passage précédent.
  - **Fenêtre de fin** : pourcentage de notes justes (à temps ou non, sur notes attendues + fausses notes), manquées, fausses, durée ; part des notes à temps et répartition avance / retard ; tendance (écart moyen, « en retard de 25 ms en moyenne », « bien centré » sous 20 ms) et régularité (écart type des écarts, « ± 71 ms ») ; mesures à retravailler (notes manquées, fausses ou mal placées), un clic les met en boucle et relance le mode en mesure.
  - **Arrêts** : bouton « Arrêter », « ▶ Lecture », déplacement du curseur, changement de boucle ou d'exercice. La latence d'un casque Bluetooth fausse le jugement à l'oreille, pas celui de l'app (qui mesure les appuis sur le piano).
- **Ordre de jeu** : le curseur d'OSMD suit les reprises, les cases de 1re et 2e fois et les renvois (D.C., D.S., coda) ; le mode attente et la lecture le suivent donc aussi. Notes sous un 8va : attendues et jouées à la hauteur entendue (le fichier donne les hauteurs réelles, OSMD les affiche décalées).
- **Numéros de mesure** : l'app compte avec les numéros imprimés (`getPrintedMeasureNumber` d'OSMD) : une levée est la mesure 0. Ligne d'état, boucle A–B (bornes de la première à la dernière mesure, « (0 à 8) »), mesures à retravailler et mesure retrouvée à la réouverture utilisent ces numéros.
- **Indications non jouées** : la lecture ne rend ni nuances, ni point d'orgue, ni ralentis, ni pédale, ni ornements (trille et mordant : note principale seule) ; un arpège est joué plaqué ; les notes d'ornement ne sont ni jouées ni attendues en mode attente.
- **Correspondance des notes** : numéro MIDI = `halfTone` d'OSMD + 12 (do4 = 60). Le curseur d'OSMD ne renvoie que les notes qui commencent à sa position (une note tenue n'est pas redemandée). Les notes d'un accord partagent un dessin et chacune renvoie toutes les têtes de l'accord, de la plus grave à la plus aiguë : chaque note colore la tête de son rang de hauteur.
- **Noms des notes** : bouton de la barre d'outils, ou touche N : « Noms » (aucun nom) → « do ré mi » → « C D E ». Le choix est gardé dans le navigateur (`localStorage`, clé `pianoApp.noteNames`). Noms écrits dans le SVG de la partition après chaque rendu, selon l'orthographe de la partition (mi♭ reste mi♭), sans octave, en gris foncé avec un liseré blanc. Note seule : nom juste sous sa tête. Accord : noms empilés sous la tête la plus grave, du plus aigu au plus grave.
- **Couleur par main** : bouton « Mains » ou touche M, choix gardé dans le navigateur (clé `pianoApp.handColors`). Les notes de la portée du haut d'un instrument à deux portées (main droite) passent en bleu, celles du bas (main gauche) en violet : tête, hampe, crochet et articulations. Une partition à une seule portée n'est pas colorée. Les couleurs du mode attente (vert, orange, rouge) restent prioritaires sur les têtes : à spécificité CSS égale, leurs règles sont écrites après. Le clavier virtuel colore aussi chaque touche à jouer selon sa main. Avec les mains, les noms des notes sont en gris foncé.
- **Boucle sur un passage** : réglée dans la barre « Réglages » (bouton ou touche B), sous la barre d'outils.
  - **Réglage** : mesures de A à B (numéros à partir de 1), avec « A = curseur » et « B = curseur » ; proposition par défaut, 4 mesures à partir de celle du curseur. Bouton « Activer » / « Désactiver ». Les bornes modifiées pendant que la boucle est active sont appliquées tout de suite.
  - **Effet** : la zone bouclée est surlignée en jaune derrière la partition, un cadre par ligne de partition. Dépasser la mesure B, avec ▶ ou en jouant, ramène au début de la mesure A.
  - **Mode attente** et **lecture** : ils démarrent à la mesure A ; à chaque retour au début, les couleurs sont effacées et le numéro du passage augmente (« Boucle 2–3, passage 2 »). Changer la boucle pendant le mode attente le relance.
  - **Changement de partition** : ouvrir une partition retire la boucle.
- **Score en fin de morceau** : fenêtre ouverte quand le mode attente atteint la fin de la partition.
  - **Contenu** : pourcentage de notes justes du premier coup (sur toutes les notes jouées), nombre de notes et de fausses notes, durée, et mesures à retravailler (celles qui ont eu des fausses notes, de la plus fautive à la moins fautive, au plus 5).
  - **Boutons** : un clic sur une mesure à retravailler la met en boucle et relance le mode attente ; « Recommencer » ; « Fermer ».
  - **En boucle** (pas de fin) : la ligne d'état affiche le pourcentage du dernier passage terminé (« passage 3 (précédent : 92 %) »).
- **Bloc du haut** : barre d'outils, barre des réglages et ligne du mode attente restent toujours visibles. L'icône de l'app remplace le titre, pour la place.
- **Mise en page de la partition** : elle occupe toute la largeur disponible, et en hauteur l'espace entre le bloc du haut et le clavier. L'écran Partition est en pleine hauteur (classe `score-page` sur `body`) : la page ne défile plus, c'est le cadre de la partition qui défile, et le curseur d'OSMD l'y fait suivre.
  - **Une seule ligne** : une partition qui tient sur une ligne est étirée sur toute la largeur (réglage `StretchLastSystemLine` d'OSMD, sinon elle reste courte, calée à gauche). Sur plusieurs lignes, la dernière garde sa largeur naturelle, pour ne pas étirer une ou deux mesures finales. Le choix est recalculé après chaque rendu (zoom, redimensionnement), au besoin par un second rendu.
  - **Nom d'instrument** : affiché devant les portées seulement s'il y a plusieurs instruments ; seul, « Piano » décalait la partition vers la droite.
  - **Accord de l'entraînement** (mode compact) : jamais étiré, mais recentré après chaque rendu, OSMD le dessinant contre sa marge gauche.
- **Couleurs gardées après un nouveau rendu** : un rendu (zoom, redimensionnement, rotation) recrée tous les dessins. Les couleurs sont donc retenues sur les notes de la partition (objets `Note` d'OSMD, qui survivent au rendu) et repeintes par le crochet `onRender` d'OSMD, appelé après chaque rendu, y compris ceux qu'OSMD lance seul. Le dessin d'une note se retrouve par son entrée de portée (`GetGraphicalFromSourceStaffEntry`, puis `findGraphicalNoteFromNote`). Le zoom ne relance pas le pas en cours du mode attente ; seuls les déplacements du curseur le font.
- **Lecture automatique** (`src/player.ts`) : bouton « ▶ Lecture » / « ⏸ Pause » ou touche P. L'app joue la partition depuis le curseur, au tempo de la partition (indication de tempo, sinon 100 à la noire) multiplié par le réglage « Tempo » (50 à 120 %, par pas de 5, gardé par partition).
  - **Déroulé** : le curseur reste sur le pas qui sonne et passe au suivant juste avant lui (moins de 80 ms d'avance, le temps de le programmer) ; après une pause, la lecture reprend en rejouant le pas sous le curseur. Le clavier virtuel allume les notes qui sonnent ; durée d'un pas = écart jusqu'au pas suivant (temps « déplié » d'OSMD, reprises comprises), fin de mesure pour le dernier pas. Notes liées jouées une seule fois, sur toute leur durée ; chaque note est relâchée à 94 % de sa durée, pour qu'on entende les notes répétées. Vélocité fixe (nuances non jouées).
  - **Boucle** : la lecture tourne dans la boucle active. Sans boucle, elle s'arrête à la fin de la partition ; relancée à la fin, elle repart du début.
  - **Programmation** : les notes sont programmées 80 ms à l'avance (horodatage Web MIDI, ou horloge Web Audio), pour un rythme régulier même si l'écran rame.
  - **Arrêts** : pause, mode attente ou ouverture d'une partition coupent toutes les notes (avec un « All Notes Off », contrôleur 123, vers le piano).
- **Son** (`src/sound.ts`) : sur le piano quand il est connecté (sortie MIDI : vrai son de piano, latence minime), sinon un petit synthétiseur Web Audio (onde triangle et sinus à l'octave, enveloppe de piano simplifiée), créé au premier clic (Chrome l'exige). La source est affichée dans la barre des réglages (« Son : piano (…) » ou « synthétiseur (piano non branché) »).
- **Accompagnement main par main** : réglage « Je joue » de la barre des réglages (les deux mains, main droite, main gauche ; gardé par partition). L'app joue l'autre main.
  - **En lecture** : seules les notes de l'autre main sonnent ; le curseur avance seul, au tempo.
  - **En mode attente** : seules les notes de ma main sont attendues. Les notes de l'autre main d'un pas sonnent à la première note juste de ce pas ; un pas où seule l'autre main joue est joué puis passé tout seul, à sa durée au tempo réglé. « Les deux mains » : rien n'est joué, comportement d'origine.
  - **Partition à une portée** : tout est attribué à la main droite.

- **Entraînement aux accords** (`entrainement.html`, `src/training-page.ts`, `src/training.ts`, `src/chords.ts`, `src/chord-musicxml.ts`) :
  - **Accords** : types à cocher (majeur, mineur, diminué, augmenté, 7, majeur 7, mineur 7 ; majeur et mineur par défaut), sur les 12 fondamentales, tirés au hasard, jamais deux fois le même d'affilée.
  - **Affichage** : nom français (« Do♯ mineur »), symbole (« C♯m ») et accord écrit en position fondamentale sur une portée en clé de sol, généré en MusicXML et affiché par OSMD en mode compact. Les noms des notes s'affichent en aide, sur demande.
  - **Orthographe** : la plus lisible pour chaque fondamentale (do♯ mineur plutôt que ré♭ mineur), et juste selon la théorie (fa♭ dans fa diminué, fa𝄪 dans si augmenté).
  - **Validation** : l'accord est juste quand les touches enfoncées ensemble donnent exactement ses notes, à n'importe quelle octave (renversements et doublures acceptés). Une touche étrangère à l'accord le fait passer en rouge et compte une fausse note. Une fois l'accord réussi (vert), le suivant arrive quand toutes les touches sont relâchées. « Passer » change d'accord sans le compter.
  - **Compteurs** : réussis, fausses notes, temps moyen pour trouver un accord.

- **Clavier virtuel** (`src/keyboard.ts`) : 88 touches (la0 à do8) dessinées en SVG, en bas de l'écran Partition (sous le cadre de la partition) et de l'écran Entraînement (fixé par-dessus la page), avec un repère sous le do central. Couleurs :
  - **bleu** : touche à jouer (avec la couleur par main : bleu pour la main droite, violet pour la gauche) ;
  - **vert** : touche enfoncée et juste ;
  - **rouge** : touche enfoncée et fausse ;
  - **gris** : touche enfoncée quand rien n'est attendu.

  Écran Partition : les touches à jouer sont les notes sous le curseur ou, en mode attente, celles qui restent à trouver ; une touche enfoncée est juste si elle fait partie du pas en cours. Écran Entraînement : touches enfoncées jugées selon l'accord, à n'importe quelle octave ; les touches de l'accord ne passent en bleu qu'avec l'aide « Afficher les notes ».

## Utilisation

Prérequis : Node.js (testé avec la 24) et npm.

```bash
npm install        # dépendances
npm run dev        # serveur de développement (http://localhost:5173/pianoApp/, test MIDI : …/pianoApp/midi-test.html)
npm run build      # vérification TypeScript puis build dans dist/
npm run preview    # sert le build localement
```

**Publication** : chaque push sur `main` lance le workflow `.github/workflows/deploy.yml` (GitHub Actions), qui construit l'app et la publie sur GitHub Pages, à l'adresse `https://<compte>.github.io/pianoApp/`. Réglage à faire une fois sur GitHub : Settings › Pages › Source : **GitHub Actions**.

**Convertir un PDF en MusicXML** (sur PC, Audiveris installé dans `/opt/audiveris`) :

```bash
/opt/audiveris/bin/Audiveris -batch -export -output <dossier> -- partition.pdf   # donne <dossier>/partition.mxl
mscore <dossier>/partition.mxl   # relecture et correction dans MuseScore, puis Fichier › Exporter en MusicXML
```

Le `.mxl` d'Audiveris s'importe tel quel dans la bibliothèque ; le titre n'est pas reconnu (pas de langue installée pour la lecture du texte) : la fiche prend le nom du fichier, à renommer. Essai du 2026-12-23 sur des PDF imprimés par MuseScore : l'exercice simple est retrouvé sans faute (27 notes et silences sur 27), la démonstration chargée à 29 sur 49 seulement (croches lues comme des noires, 8va perdu, une mesure en moins) ; une partition chargée demande donc une vraie relecture. Conversion en une dizaine de secondes par page.

Essai du 2026-12-23 sur de vraies partitions gravées (PDF du Mutopia Project, domaine public), comparées note à note à leur fichier MIDI d'origine :

| Partition | Notes retrouvées | Défauts |
|---|---|---|
| Clementi, sonatine op. 36 n° 1 (3 mouvements) | 100 %, 98 %, 100 % | aucun visible ; un fichier `.mxl` par mouvement (`….mvt1.mxl`, `….mvt2.mxl`…), à importer chacun |
| Bach, prélude en do (BWV 846) | 90 % (27 mesures justes sur 35) | première ligne mal lue, faux 8va, deux dernières mesures |
| Beethoven, Für Elise | non mesuré (reprises) | levée, reprises, 1re et 2e fois et pédale reconnues, ordre de jeu juste ; faux bémol à la clé (les si sans bécarre deviennent si♭) et points de staccato en trop |

Une partition gravée et nette passe donc bien ; il reste à relire l'armure, les 8va et les premières mesures dans MuseScore.

**Image (PNG, JPG, capture d'écran)** : Audiveris veut environ 300 DPI, soit un écart d'au moins 20 pixels entre deux lignes de portée ; en dessous, il refuse la page (« too low interline value »). Agrandir l'image deux fois avant, sur fond blanc (un PNG transparent devient noir sinon) :

```bash
python3 -c "from PIL import Image; im = Image.open('page.png').convert('RGBA'); bg = Image.new('RGBA', im.size, 'white'); bg.alpha_composite(im); bg.convert('L').resize((im.width * 2, im.height * 2), Image.LANCZOS).save('page-300dpi.png', dpi=(300, 300))"
```

Essai du 2026-12-23 sur une page d'Ori and the Blind Forest (PNG de 1189 × 1681, agrandi deux fois) : 8 mesures justes sur 11, main gauche entièrement juste ; erreurs : une note en trop dans un accord, deux rondes oubliées, 8va non reconnu, un staccato inventé, ni tempo ni titre. Corrigé directement dans le MusicXML (sans MuseScore), vérifié dans l'app.

Essai du 2026-12-23 sur One Summer's Day (PDF de 4 pages gravé par MuseScore, 59 mesures) : 51 mesures justes sur 59 pour les notes ; erreurs : un changement de clé en milieu de mesure non vu (main gauche de 3 mesures lue en clé de sol), faux changements d'armure, deux notes ou accords oubliés, une altération perdue, des rythmes mal rangés en voix (une blanche lue comme noire, un silence oublié), segno, To Coda et D.S. al Coda non reconnus (l'ordre de jeu restait donc faux), staccatos, trille et nuance inventés, ni tempo ni titre. Une fois corrigé, l'ordre de jeu de l'app est juste (1–57, 32–39, coda 58–59).

**À savoir sur OSMD** : un fichier sans armure en mesure 1 mais avec un changement d'armure plus loin est affiché avec cette armure-là dès le début (les hauteurs jouées restent justes) ; donner `<key><fifths>0</fifths></key>` en mesure 1. « To Coda » saute à la coda à la fin de la mesure qui précède le signe.

**Import MIDI de vrais fichiers** (mêmes morceaux, MIDI du Mutopia Project) : la sonatine est fidèle ; le prélude de Bach est lisible, mais ses notes tenues sont raccourcies (une voix par main) ; Für Elise a ses barres de mesure décalées au début, car le MIDI ne dit pas qu'il commence par une levée : à régler avec le choix « Levée » (une croche), mais la fin de reprise incomplète redécale les barres après la mesure 8. Pour une partition qui existe en PDF, passer plutôt par Audiveris.

**Installation sur la tablette** : ouvrir l'adresse dans Chrome, puis menu ⋮ › « Ajouter à l'écran d'accueil » (ou « Installer l'application »). L'app s'ouvre alors en plein écran et marche hors connexion ; elle se met à jour toute seule à la connexion suivante après une publication.

## Organisation des fichiers

- `index.html`, `src/library-page.ts` : écran Bibliothèque, page d'accueil de l'app.
- `src/library.ts` : stockage de la bibliothèque (IndexedDB), import d'une partition, sauvegarde et restauration.
- `saisie.html`, `src/editor-page.ts` : écran Saisie ; `src/score-model.ts` : modèle d'une partition saisie et son édition (classe `ScoreEditor`, sans affichage) ; `src/musicxml-writer.ts` : écriture d'une partition de piano en MusicXML (saisie et conversion MIDI).
- `src/midi-file.ts` : lecture d'un fichier MIDI standard (notes par piste, mesure, armure, tempo) ; `src/midi-to-musicxml.ts` : conversion en MusicXML pour piano, avec les remarques sur ce qui a été deviné (chargée seulement à l'import d'un MIDI).
- `partition.html`, `src/score-page.ts` : écran Partition (affichage, mode attente, lecture, réglages) ; `src/style.css` : styles globaux.
- `midi-test.html`, `src/midi-test.ts` : page de test MIDI (les trois pages de l'app sont déclarées dans `vite.config.ts`).
- `src/midi.ts` : réception MIDI (classe `MidiInput`, décodage des messages, noms des notes).
- `src/step-matcher.ts` : comparaison pure des notes jouées avec un pas de la partition (règles du mode attente, compteurs).
- `src/practice.ts` : mode attente, qui relie le piano, la partition et la comparaison, et colore les notes ; joue l'autre main en accompagnement.
- `src/player.ts` : lecture automatique (classe `Player`), notes jouées par l'app et durée d'une ronde au tempo (communs avec le mode attente) ; sert aussi de moteur au mode en mesure (décompte, métronome, accompagnement seul).
- `src/timing-judge.ts` : jugement pur du placement des notes (à temps, en avance, en retard, manquée, fausse) et bilan (justesse, part à temps, tendance, régularité).
- `src/tempo-practice.ts` : mode en mesure, qui relie le lecteur, le piano et le jugement, et colore les notes.
- `src/piano-commands.ts` : touches de commande du piano (combinaisons, filtre des touches, choix de la touche).
- `src/sound.ts` : sources du son (piano par la sortie MIDI, synthétiseur Web Audio) et choix entre elles ; métronome.
- `entrainement.html`, `src/training-page.ts` : page d'entraînement aux accords.
- `src/chords.ts` : accords sans affichage (types, orthographe, tirage, vérification des touches) ; `src/chord-musicxml.ts` : accord en MusicXML d'une mesure ; `src/training.ts` : déroulement de l'entraînement et compteurs.
- `src/keyboard.ts` : clavier virtuel (classe `VirtualKeyboard`).
- `src/score-view.ts` : affichage de la partition, curseur, notes du pas en cours et couleurs (classe `ScoreView`, autour d'OpenSheetMusicDisplay ; option `compact` sans titre ni curseur, pour l'entraînement).
- `public/samples/demonstration-notation.musicxml` : partition de démonstration écrite pour l'app (libre de droits), avec toutes les indications de la phase 4 ; ordre de jeu attendu noté en commentaire en tête du fichier.
- `public/samples/exercice-do-majeur.musicxml` : partition d'exemple écrite pour l'app (libre de droits, sans compositeur), avec les indications de la première version : deux portées, tempo, nuances, crescendo, doigtés, accent, staccato, accords, pédale, point d'orgue.
- `public/` : fichiers servis tels quels : icônes de l'app (`icon.svg`, et `icon-192.png`, `icon-512.png` tirées du SVG).
- `vite.config.ts` : configuration Vite ; `base` vaut `/pianoApp/`, le chemin de l'app sur GitHub Pages. Le plugin `vite-plugin-pwa` y génère le manifeste et le service worker (mise en cache de l'app et des partitions d'exemple pour le hors connexion, mise à jour automatique). Seuil d'alerte de taille relevé à 1,6 Mo : OpenSheetMusicDisplay pèse ~1,5 Mo.
- `.github/workflows/deploy.yml` : build et publication sur GitHub Pages à chaque push sur `main`.
- `tsconfig.json` : TypeScript strict, sans émission (Vite compile).
- Fichiers de suivi : `README.md` (ce wiki), `RESUME.md`, `TODO.md`, `HISTORIQUE.md`, `JOURNAL.md`.

