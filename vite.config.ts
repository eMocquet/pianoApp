import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages sert l'app sous /<nom-du-dépôt>/ : à ajuster si le dépôt ne s'appelle pas pianoApp.
const base = '/pianoApp/';

export default defineConfig({
  base,
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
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
