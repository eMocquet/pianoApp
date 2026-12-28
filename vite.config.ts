import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages sert l'app sous /<nom-du-dépôt>/ : à ajuster si le dépôt ne s'appelle pas pianoApp.
const base = '/pianoApp/';

/**
 * Version affichée dans l'app (bas de la Bibliothèque) : commit publié et date de construction, pour voir sur la
 * tablette si la dernière publication est bien arrivée. GitHub Actions donne le commit (GITHUB_SHA), sinon git.
 */
function appVersion(): string {
  let commit = process.env.GITHUB_SHA?.slice(0, 7);
  try {
    commit ??= execSync('git rev-parse --short=7 HEAD', { encoding: 'utf8' }).trim();
  } catch {
    commit ??= 'local';
  }
  const date = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
  return `${commit} du ${date.replace(' ', ' à ')}`;
}

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
  },
  build: {
    // OpenSheetMusicDisplay pèse à lui seul ~1,5 Mo : seuil d'alerte relevé en conséquence.
    chunkSizeWarningLimit: 1600,
    // Onze pages (suivi de pratique, gammes et oreille en plus) : la bibliothèque (index.html, accueil), la partition (partition.html?id=…), la saisie au piano
    // (saisie.html?id=…), la mise en pages pour l'impression ou le PDF (impression.html?id=…), l'aide (aide.html),
    // l'entraînement aux accords (entrainement.html), la lecture de notes (lecture.html) et le test MIDI (midi-test.html).
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        score: resolve(import.meta.dirname, 'partition.html'),
        editor: resolve(import.meta.dirname, 'saisie.html'),
        print: resolve(import.meta.dirname, 'impression.html'),
        help: resolve(import.meta.dirname, 'aide.html'),
        midiTest: resolve(import.meta.dirname, 'midi-test.html'),
        training: resolve(import.meta.dirname, 'entrainement.html'),
        reading: resolve(import.meta.dirname, 'lecture.html'),
        practice: resolve(import.meta.dirname, 'pratique.html'),
        scales: resolve(import.meta.dirname, 'gammes.html'),
        ear: resolve(import.meta.dirname, 'oreille.html'),
      },
    },
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        // Partitions d'exemple comprises, pour qu'elles s'ouvrent hors connexion.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,musicxml}'],
        // partition.html?id=… : servie hors connexion par la page en cache, quel que soit l'identifiant.
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^id$/],
      },
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'pianoApp',
        short_name: 'pianoApp',
        description: 'Assistant de piano : partitions MusicXML, suivi des notes jouées en MIDI, entraînement aux accords.',
        lang: 'fr',
        start_url: base,
        scope: base,
        display: 'fullscreen',
        orientation: 'any',
        background_color: '#f5f7fa',
        theme_color: '#1f2933',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
