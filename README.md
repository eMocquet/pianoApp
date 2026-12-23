# Projet pianoApp

Init le 2026-12-23 11:14
Chemin : pianoApp

## Objet

Application Android d'assistance au piano, installée sur une tablette Samsung Galaxy Tab A8 remise à zéro. Elle tient une bibliothèque de partitions (importées ou saisies dans l'app), affiche la partition avec toutes ses indications et vérifie en direct les notes jouées, reçues en MIDI depuis le piano numérique Yamaha relié à la tablette. Un mode entraînement propose aussi des accords aléatoires à jouer.

## Fonctionnement

- **Partitions** : stockées en MusicXML. Les PDF sont convertis sur PC (Audiveris, puis correction dans MuseScore) avant l'import.
- **Notes jouées** : reçues en MIDI depuis le piano, relié en USB à la tablette, par l'API Web MIDI de Chrome.
- **App** : application web installable (PWA) en TypeScript (Vite), hébergée sur GitHub Pages et ouverte dans Chrome sur la tablette ; partition affichée par OpenSheetMusicDisplay ; bibliothèque stockée dans le navigateur (IndexedDB).

## Utilisation

Prérequis : Node.js (testé avec la 24) et npm.

```bash
npm install        # dépendances
npm run dev        # serveur de développement (http://localhost:5173/pianoApp/)
npm run build      # vérification TypeScript puis build dans dist/
npm run preview    # sert le build localement
```

## Organisation des fichiers

- `index.html` : page d'entrée, charge `src/main.ts`.
- `src/main.ts` : point d'entrée de l'app ; `src/style.css` : styles globaux.
- `public/` : fichiers servis tels quels (icônes et manifeste de la PWA à venir).
- `vite.config.ts` : configuration Vite ; `base` vaut `/pianoApp/`, le chemin de l'app sur GitHub Pages.
- `tsconfig.json` : TypeScript strict, sans émission (Vite compile).
- Fichiers de suivi : `README.md` (ce wiki), `RESUME.md`, `TODO.md`, `HISTORIQUE.md`, `JOURNAL.md`.

