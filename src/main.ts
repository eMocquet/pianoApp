import './style.css';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

app.innerHTML = `
  <main>
    <h1>pianoApp</h1>
    <p>Assistant de piano : bibliothèque de partitions, suivi des notes jouées en MIDI, entraînement.</p>
  </main>
`;
