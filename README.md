# Projet pianoApp

Init le 2026-12-23 11:14
Chemin : pianoApp

## Objet

Application Android d'assistance au piano, installée sur une tablette Samsung Galaxy Tab A8 remise à zéro. Elle tient une bibliothèque de partitions (importées ou saisies dans l'app), affiche la partition avec toutes ses indications et vérifie en direct les notes jouées, reçues en MIDI depuis le piano numérique Yamaha relié à la tablette. Un mode entraînement propose aussi des accords aléatoires à jouer.

## Fonctionnement

- **Partitions** : stockées en MusicXML. Les PDF sont convertis sur PC (Audiveris, puis correction dans MuseScore) avant l'import.
- **Notes jouées** : reçues en MIDI depuis le piano, relié en USB à la tablette, par l'API Web MIDI de Chrome.
- **App** : application web installable (PWA) en TypeScript (Vite), hébergée sur GitHub Pages et ouverte dans Chrome sur la tablette ; partition affichée par OpenSheetMusicDisplay ; bibliothèque stockée dans le navigateur (IndexedDB).

- **Affichage** (`src/score-view.ts`) : seul module qui parle à OpenSheetMusicDisplay ; charge une partition (texte MusicXML ou fichier `.musicxml`, `.xml`, `.mxl`), l'affiche avec son curseur, gère le zoom (50 à 200 %) et mesure les temps de chargement et d'affichage.
- **Écran actuel** (`src/main.ts`) : écran de test, avec une barre d'outils (ouvrir un fichier, partition d'exemple, curseur début/précédent/suivant, zoom) et une ligne d'état (temps mesurés, mesure sous le curseur). Raccourcis clavier : → ou Espace (suivant), ← (précédent), Origine (début), + et − (zoom). La partition d'exemple s'ouvre au démarrage.

## Utilisation

Prérequis : Node.js (testé avec la 24) et npm.

```bash
npm install        # dépendances
npm run dev        # serveur de développement (http://localhost:5173/pianoApp/)
npm run build      # vérification TypeScript puis build dans dist/
npm run preview    # sert le build localement
```

**Publication** : chaque push sur `main` lance le workflow `.github/workflows/deploy.yml` (GitHub Actions), qui construit l'app et la publie sur GitHub Pages, à l'adresse `https://<compte>.github.io/pianoApp/`. Réglage à faire une fois sur GitHub : Settings › Pages › Source : **GitHub Actions**.

**Installation sur la tablette** : ouvrir l'adresse dans Chrome, puis menu ⋮ › « Ajouter à l'écran d'accueil » (ou « Installer l'application »). L'app s'ouvre alors en plein écran et marche hors connexion ; elle se met à jour toute seule à la connexion suivante après une publication.

## Organisation des fichiers

- `index.html` : page d'entrée, charge `src/main.ts`.
- `src/main.ts` : point d'entrée de l'app, écran de test de l'affichage ; `src/style.css` : styles globaux.
- `src/score-view.ts` : affichage de la partition et curseur (classe `ScoreView`, autour d'OpenSheetMusicDisplay).
- `public/samples/exercice-do-majeur.musicxml` : partition d'exemple écrite pour l'app (libre de droits), avec les indications de la première version : deux portées, tempo, nuances, crescendo, doigtés, accent, staccato, accords, pédale, point d'orgue.
- `public/` : fichiers servis tels quels : icônes de l'app (`icon.svg`, et `icon-192.png`, `icon-512.png` tirées du SVG).
- `vite.config.ts` : configuration Vite ; `base` vaut `/pianoApp/`, le chemin de l'app sur GitHub Pages. Le plugin `vite-plugin-pwa` y génère le manifeste et le service worker (mise en cache de l'app et des partitions d'exemple pour le hors connexion, mise à jour automatique). Seuil d'alerte de taille relevé à 1,6 Mo : OpenSheetMusicDisplay pèse ~1,5 Mo.
- `.github/workflows/deploy.yml` : build et publication sur GitHub Pages à chaque push sur `main`.
- `tsconfig.json` : TypeScript strict, sans émission (Vite compile).
- Fichiers de suivi : `README.md` (ce wiki), `RESUME.md`, `TODO.md`, `HISTORIQUE.md`, `JOURNAL.md`.

