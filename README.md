# Projet pianoApp

Init le 2026-12-23 11:14
Chemin : pianoApp

## Objet

Assistant de piano pour une tablette Samsung Galaxy Tab A8, reliée en USB à un piano numérique Yamaha P-45. L'app tient une bibliothèque de partitions, les affiche avec toutes leurs indications et vérifie en direct les notes jouées. Elle propose aussi des exercices : accords, lecture de notes, gammes, oreille, parcours par niveaux.

Le mode d'emploi détaillé est dans l'app (`?vue=aide`). Ce fichier décrit les règles, les choix techniques et la façon de travailler sur le code.

## Fonctionnement

**En bref** : application web installable (PWA) en TypeScript (Vite, sans framework), publiée sur GitHub Pages et ouverte dans Chrome. Partitions en MusicXML, affichées par OpenSheetMusicDisplay (OSMD). Notes reçues par l'API Web MIDI. Données gardées dans le navigateur, sans serveur.

### Bibliothèque

Écran d'accueil (`src/pages/library/`), en deux onglets : Morceaux et Exercices.

- **Fiche** : titre, compositeur, arrangeur, œuvre, genre, étiquettes, difficulté (1 à 5), avis (cœur), conformité, réglages et scores. Recherche, tri, filtres et groupes s'appliquent à l'onglet ouvert. « Modifier » ne change que la fiche, pas le fichier de la partition.
- **Import** : `.musicxml`, `.xml`, `.mxl`, `.mid`, `.midi`, plusieurs à la fois ou par dossier. Un fichier illisible ou déjà présent (même empreinte SHA-256) est refusé. Un nom « Œuvre - Titre » remplit les deux champs. Les notes hors des 88 touches sont signalées, puis ignorées au jeu.
- **Conformité** : dit quelles partitions relire. Calculée pour les conversions MIDI seulement (`rateConversion`) : 0 ou 1 point, fiable ; 2 ou 3, à vérifier ; 4 et plus, à relire. Un état posé à la main passe avant.
- **Exemples** : ajoutés une seule fois ; supprimés, ils ne reviennent pas.

### Conversion MIDI

Un MIDI ne contient ni l'écriture ni les mains : la partition est devinée (`src/midi/midi-to-musicxml.ts`), et la fiche dit ce qui l'a été.

| Sujet | Règle |
|---|---|
| Rythme (`rhythm.ts`) | arrondi à la double croche ou au triolet, temps par temps et main par main ; valeurs plus rapides si au moins 70 % des notes sont sur la grille |
| Arpèges (`rolled-chords.ts`) | notes égrenées puis tenues ensemble : un accord avec le signe d'arpège |
| Mains (`hands.ts`) | deux pistes : la plus aiguë à droite ; sinon devinées d'après le jeu (environ 2 % d'erreurs) |
| Durées (`durations.ts`) | chevauchements d'une croche au plus retirés, notes trop brèves prolongées |
| Voix (`twoVoices`) | deux par main au plus, pour garder les notes tenues |
| Clés (`clefs.ts`), orthographe, barres de croches | choisies d'après les notes et l'armure |
| Tempo | ses changements sont suivis ; ceux de mesure et d'armure ne le sont pas |
| Mesure et levée | réglables à la main, avec une suggestion ; chaque choix reconvertit depuis le MIDI d'origine, gardé dans la fiche |

- **Nouvelle version de la conversion** : augmenter `CONVERTER_VERSION` ; les partitions déjà converties sont reprises une fois, à l'ouverture de la Bibliothèque, sauf celles corrigées à la main.
- **Limite** : une fin de reprise incomplète jouée dans le MIDI décale les barres de mesure qui suivent.

### Données et sauvegarde

- **Base** (IndexedDB `pianoApp`) : magasin `scores` (fiches) et magasin `files` (partitions), pour lister sans charger les fichiers. L'app demande à Chrome de protéger ce stockage, sinon il peut l'effacer.
- **Sauvegarde** : un fichier JSON avec tout, élèves et suivi de pratique compris. La restauration ajoute ce qui manque et n'écrase rien.
- **Dossier de l'appareil** (`device-folder.ts`, si Chrome le permet ; Brave le bloque) : copie tenue à jour, un fichier par version de partition (`partitions/`) et les fiches de chaque appareil (`appareils/<appareil>.json`).
- **Synchronisation PC ↔ tablette** (`sync-merge.ts`) : Syncthing garde les deux dossiers identiques, l'app réunit les fiches.
  - Chaque appareil n'écrit que son fichier et lit ceux des autres, seulement depuis la Bibliothèque. Hors d'elle, la publication attend que l'app passe en arrière-plan : rien pendant le jeu.
  - Passages réunis et temps de pratique additionné. Pour chaque champ et pour les réglages, le changement le plus récent gagne ; le zoom reste local.
  - Partition corrigée des deux côtés : l'app demande laquelle garder. Une suppression est transmise, sauf si la partition a servi ailleurs depuis.
  - Les heures sont comparées : les horloges des appareils doivent être justes. Deux élèves créés séparément sous le même nom restent deux élèves.
- **Élèves** (`pupils.ts`) : partitions communes ; scores, réglages, routine et suivi propres à chacun. Le premier élève garde les données d'origine ; les autres ont des clés suffixées par `@<identifiant>` et le champ `pupils` des fiches. **Nouvelle préférence** : passer par `pupilStorage`, sauf si elle concerne l'appareil.

### Écran Partition

`src/pages/score/`. Chaque partition garde sa mesure, son zoom, sa boucle, son tempo, la main jouée et ses scores.

- **Mode attente** (`practice.ts`, `step-matcher.ts`) : la partition avance quand toutes les notes du pas sont jouées, dans n'importe quel ordre. Vert : juste du premier coup ; rouge : à trouver après une faute ; orange : trouvée après une faute.
- **En mesure** (`tempo-practice.ts`, `timing-judge.ts`) : la partition défile après un décompte. À temps : ± 12 % d'une noire (de 50 à 100 ms). En avance ou en retard : jusqu'à ± 35 % (de 120 à 300 ms). Au-delà, la note est manquée. Un accord arpégé peut être égrené.
- **Lecture** (`player.ts`) : par le piano branché, sinon par un piano enregistré. Tempo de 50 à 120 %, notes programmées 80 ms à l'avance. Nuances, ralentis, points d'orgue et ornements ne sont pas joués.
- **Je joue** : une seule main ; l'app joue l'autre.
- **Boucle** : lecture et exercices tournent sur les mesures choisies. Toucher une mesure y place le curseur et met en pause.
- **Score** : seul un passage complet est enregistré. Un passage commencé en route, avec des notes sautées ou un changement de main ne l'est pas.
- **Montée de tempo** : en boucle et en mesure, + 5 % après un passage à 90 % ou plus, − 5 % sous 70 %.
- **Parcours d'étude** : main droite, main gauche, deux mains à 60 %, puis montée jusqu'au tempo visé.
- **Points faibles** : boucle sur les mesures les plus ratées des 5 derniers passages.
- **Nuances** (`dynamics.ts`) : vélocité visée pp 36, p 50, mp 62, mf 74, f 88, ff 104, à ± 12.
- **Réécoute** (`take.ts`) : la dernière prise en mesure est rejouée avec les mêmes couleurs ; 10 partitions au plus, hors sauvegarde.
- **Préparer** (`session-panel.ts`) : choix pas à pas du but, du passage, de la main et du tempo.

**Touches de commande du piano** (`piano-commands.ts`) : tenir la0 (modifiable), puis enfoncer une touche blanche au-dessus. Ces touches ne sont ni jugées ni affichées. La0 jouée seule reste une note, comptée à son relâchement.

| Tenir la0 + | Action | Tenir la0 + | Action |
|---|---|---|---|
| si0 | mesure précédente | sol1 | boucle sur la mesure, ou la retirer |
| do1 | recommencer | la1 | clavier à l'écran |
| ré1 | mesure suivante | si1 | mode concentration |
| mi1 | exercice : démarrer, pause | do2 | points faibles |
| fa1 | lecture ou pause | ré2 | changer de mode |

### Corriger, saisir, imprimer

- **Corriger** (`?vue=corriger`, `src/correct/`) : changer, ajouter ou supprimer des notes d'une partition importée ou convertie, directement dans son MusicXML ; tout le reste du fichier est gardé.
  - Accès par le menu ☰ de l'écran Partition. Code chargé seulement à son ouverture, pour ne pas alourdir la lecture ni les exercices.
  - Seules 8 mesures sont dessinées, sans les reprises, pour un affichage rapide.
  - Lien entre note dessinée et note du fichier : l'extrait donne une couleur unique à chaque note, relue après le chargement puis effacée avant le dessin.
  - L'original est gardé (`<id>:original`) et suit dans la sauvegarde. Changer la mesure ou la levée d'un MIDI corrigé efface les corrections, après confirmation.
  - Limites : rythme non modifiable, rien ne s'écrit dans un silence de mesure entière.
- **Saisir** (`?vue=saisie`, `score-model.ts`) : seulement pour les partitions déjà saisies au piano ; on n'en crée plus. Une voix par main, sans triolets, nuances ni doigtés.
- **PDF** (`?vue=impression`) : mise en pages A4 ou Lettre par OSMD, puis « Enregistrer au format PDF » dans la boîte d'impression du navigateur.

### Apprentissage

- **Accueil** : trois étapes pour un nouvel élève (piano, touche, premier exercice).
- **Routine du jour** (`routine.ts`) : lecture de notes, exercice du parcours, points faibles, morceau entier ; 10, 20 ou 30 minutes. Une étape faite est déduite du suivi de pratique et des scores.
- **Parcours par niveaux** (`course.ts`) : 62 exercices en 5 niveaux (gammes, arpèges, Hanon n° 1 à 5, dix Burgmüller op. 100, cinq Czerny op. 840). Acquis : un passage complet en mesure à 90 % ou plus, au tempo indiqué, avec les mains demandées. **Ajouter un exercice** : une ligne dans `COURSE` ; un Hanon : son motif dans `HANON`.
- **Accords** (`?vue=entrainement`) : l'accord est juste avec exactement ses notes, à n'importe quelle octave ; le suivant vient quand tout est relâché.
- **Lecture de notes** (`?vue=lecture`) : trois niveaux ; les notes difficiles reviennent plus souvent. Niveau suivant : 90 % du premier coup et 3 s en moyenne sur 20 notes.
- **Gammes et arpèges** (`?vue=gammes`) : exercices générés avec doigtés, ouverts dans l'écran Partition.
- **Écoute et répète** (`?vue=oreille`) : phrases à rejouer d'oreille, cinq niveaux.
- **Suivi de pratique** (`?vue=pratique`) : temps joué, calendrier, justesse, tempo, rythme, nuances, erreurs par mesure. Le temps court entre deux notes à moins de 10 s d'écart ; un jour compte dans la série à partir de 5 minutes.

### À savoir pour modifier le code

- **OSMD passe seulement par `src/score/score-view.ts`** (l'écran Corriger lit en plus les notes chargées). Un rendu recrée tous les dessins : couleurs, noms et boucle sont repeints après chacun (`onRender`), à partir des objets `Note`, qui survivent.
- **Numéros** : note MIDI = `halfTone` d'OSMD + 12 (do central = 60 = do4). Mesures : numéros imprimés, une levée est la mesure 0.
- **Ordre de jeu** : le curseur d'OSMD suit les reprises, les 1re et 2e fois et les renvois (D.C., D.S., coda).
- **Pièges d'OSMD** : une armure qui n'apparaît que plus loin s'affiche dès le début (écrire `<key><fifths>0</fifths></key>` en mesure 1) ; un soufflet d'une seule note a une longueur nulle ; son rendu par lots (`renderNext`) est plus lent au total.
- **Fluidité** : le coût d'une grande partition est celui du dessin d'OSMD. D'où le zoom regroupé (un seul rendu 350 ms après le dernier clic), le défilement fait par l'app (`revealCursor`) et l'affichage redessiné une fois par image au plus. Ne rien ajouter de coûteux à chaque pas de la lecture. Repère sur la Tab A8 (2026-12-31) : Unravel (134 mesures) chargée en 1 s, affichée en 2 s, lecture par le piano fluide jusqu'au bout.
- **MIDI** (`midi.ts`) : HTTPS ou localhost obligatoire. Les notes que le piano renvoie en écho sont ignorées pendant 150 ms, comme les ports « Midi Through ».
- **Veille** : écran gardé allumé pendant la lecture et les exercices, 5 minutes au plus sans note jouée.

## Utilisation

Prérequis : Node.js (testé avec la 24) et npm.

```bash
npm install        # dépendances
npm run dev        # http://localhost:5173/pianoApp/ (test MIDI : ?vue=midi-test)
npm run build      # vérification TypeScript, puis build dans dist/
npm run preview    # sert le build localement
```

- **Publication** : chaque push sur `main` publie l'app sur `https://<compte>.github.io/pianoApp/` (`.github/workflows/deploy.yml`). À régler une fois sur GitHub : Settings › Pages › Source : **GitHub Actions**. Le bas de la Bibliothèque affiche le commit et la date de la version en service.
- **Installation sur la tablette** : ouvrir cette adresse dans Chrome, puis menu ⋮ › « Ajouter la page à… » › « Installer en tant qu'application web ». L'app marche hors connexion et se met à jour seule.

### Obtenir une partition en MusicXML

Les scripts de `tools/` sont gardés en local, hors de git. Toujours relire le résultat dans l'app.

| Source | Moyen | Fiabilité |
|---|---|---|
| PDF exporté par MuseScore (`pdfinfo` : « Creator: MuseScore… ») | `python3 tools/musescore-pdf-musicxml.py indications.json partition.pdf sortie.musicxml` | très bonne ; reprises, pédale et césures à ajouter |
| Pages SVG de MuseScore | `python3 tools/musescore-svg-musicxml.py indications.json sortie.musicxml score_0.svg score_1.svg …` | très bonne ; une seule armure ; 8va à donner dans les indications |
| LilyPond (Mutopia) | `python3 tools/lilypond-musicxml.py SOURCE.ly SORTIE.musicxml --titre T --compositeur C --source S --mouvement M --tempo N` | bonne ; comparer au MIDI de Mutopia |
| Autre PDF ou image | Audiveris, puis correction dans MuseScore | 90 à 100 % des notes sur une gravure nette ; relire armure, 8va, clés, reprises et premières mesures |
| MIDI | import direct dans l'app | partition devinée |

`indications.json` contient `titre`, `compositeur`, `arrangeur` et `source` ; pour le SVG, aussi la mesure, les tempos, les nuances et les reprises (format en tête du script).

```bash
/opt/audiveris/bin/Audiveris -batch -export -output <dossier> -- partition.pdf   # donne <dossier>/partition.mxl
mscore <dossier>/partition.mxl                                                   # relecture, puis export MusicXML
```

Audiveris veut environ 300 DPI. Pour une image trop petite, l'agrandir deux fois sur fond blanc :

```bash
python3 -c "from PIL import Image; im = Image.open('page.png').convert('RGBA'); bg = Image.new('RGBA', im.size, 'white'); bg.alpha_composite(im); bg.convert('L').resize((im.width * 2, im.height * 2), Image.LANCZOS).save('page-300dpi.png', dpi=(300, 300))"
```

## Organisation des fichiers

| Dossier | Contenu |
|---|---|
| `src/pages/` | un fichier par vue ; `score/`, `library/` et `practice/` en ont plusieurs |
| `src/ui/` | éléments communs : `dom.ts`, icônes, menu, clavier à l'écran |
| `src/midi/` | piano, touches de commande, son, lecture et conversion des fichiers MIDI |
| `src/score/` | affichage, lecteur, nuances, modèle de saisie, écriture MusicXML |
| `src/correct/` | corrections : fichier (`.mxl` compris), extrait, modifications |
| `src/exercise/` | mode attente, en mesure, jugement, prises, montée de tempo, parcours d'étude |
| `src/learning/` | parcours, routine, gammes, Hanon, accords, lecture, oreille |
| `src/storage/` | bibliothèque, fiches, sauvegarde, dossier de l'appareil, élèves, journal de pratique |
| `src/styles/` | un fichier par sujet, assemblés par `index.css` (l'ordre compte) |
| `public/` | icônes, partitions fournies (`samples/`), piano enregistré (`piano/`) |

- **Vues** : une seule page HTML, la vue est dans l'adresse (`?vue=…`). En ajouter une : son titre dans `src/views.ts`, son chargement dans `src/main.ts`. Liens toujours par `urlOf`. Changer de vue recharge la page.
- **Règles** : ce qui sert à deux pages va dans `src/ui/` ou `src/text.ts` ; `storage/`, `learning/` et `midi/` n'importent jamais `pages/`. Couleurs nommées dans `colors.css`. L'aide de l'app (`help-page.ts`) est à tenir à jour avec les fonctions.
- **Mémo des touches** : `RACCOURCIS-PIANO.pdf`, étiquettes de 19 × 48 mm à coller sur les touches blanches, fait par `tools/raccourcis-piano.py`.
- **Suivi** : `RESUME.md`, `TODO.md`, `HISTORIQUE.md`, `JOURNAL.md`, gardés en local.

### Crédits

- **Piano enregistré** : Salamander Grand Piano d'Alexander Holm, CC BY 3.0 (`public/piano/LICENCE.txt`).
- **Études de Burgmüller et de Czerny** : domaine public, tirées de [Mutopia](https://www.mutopiaproject.org/), de [CarlCzerny/Op-840](https://github.com/CarlCzerny/Op-840) et de [kimyir111/PPP](https://github.com/kimyir111/PPP) ; l'origine de chacune est dans sa balise `source`.
- **Exemples** : écrits pour l'app, libres de droits.
