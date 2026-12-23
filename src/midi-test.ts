import './style.css';
import { icon, labelled } from './icons';
import { MidiInput, MidiUnavailableError, englishNoteName, frenchNoteName, type MidiEvent } from './midi';

const MAX_LOG_LINES = 50;

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Élément #app introuvable');

app.innerHTML = `
  <header class="toolbar">
    <h1>pianoApp — test MIDI</h1>
    <button id="connect" type="button">Connecter le piano</button>
    <span class="separator"></span>
    <a class="button icon-button" href="${import.meta.env.BASE_URL}" ${labelled('Bibliothèque')}>${icon('library')}</a>
    <a class="button icon-button" href="${import.meta.env.BASE_URL}entrainement.html" ${labelled('Accords', 'Entraînement aux accords')}>${icon('chords')}</a>
    <a class="button icon-button" href="${import.meta.env.BASE_URL}aide.html#depannage" ${labelled('Aide', 'Aide : en cas de souci avec le piano')}>${icon('help')}</a>
  </header>
  <p id="status" class="status" role="status">
    Branche le piano (prise USB TO HOST) puis appuie sur « Connecter le piano ».
  </p>
  <main class="panel">
    <section>
      <h2>Appareils</h2>
      <ul id="devices" class="devices"><li class="muted">Pas encore connecté.</li></ul>
    </section>
    <section>
      <h2>Notes enfoncées <span id="sustain" class="badge" hidden>pédale</span></h2>
      <p id="pressed" class="pressed muted">—</p>
    </section>
    <section>
      <h2>Derniers événements <span id="latency" class="muted"></span></h2>
      <ol id="log" class="log"></ol>
    </section>
  </main>
`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLParagraphElement>('status');
const connectButton = $<HTMLButtonElement>('connect');
const devicesList = $<HTMLUListElement>('devices');
const pressed = $<HTMLParagraphElement>('pressed');
const sustain = $<HTMLSpanElement>('sustain');
const log = $<HTMLOListElement>('log');
const latency = $<HTMLSpanElement>('latency');

const midi = new MidiInput();

function noteLabel(note: number): string {
  return `${frenchNoteName(note)} (${englishNoteName(note)}, ${note})`;
}

function describe(event: MidiEvent): string {
  switch (event.kind) {
    case 'note-on':
      return `▼ ${noteLabel(event.note)} — vélocité ${event.velocity}`;
    case 'note-off':
      return `▲ ${noteLabel(event.note)}`;
    case 'sustain':
      return event.down ? 'Pédale enfoncée' : 'Pédale relâchée';
  }
}

function renderDevices(): void {
  const devices = midi.devices;
  devicesList.innerHTML = '';
  if (devices.length === 0) {
    devicesList.innerHTML =
      '<li class="muted">Aucun appareil MIDI détecté : vérifier le câble (et l\'adaptateur OTG sur la tablette).</li>';
    return;
  }
  for (const device of devices) {
    const item = document.createElement('li');
    item.textContent = `${device.name}${device.manufacturer ? ` — ${device.manufacturer}` : ''}`;
    item.className = device.connected ? 'ok' : 'muted';
    if (!device.connected) item.textContent += ' (débranché)';
    devicesList.append(item);
  }
}

function renderPressed(): void {
  const notes = midi.pressedNotes;
  pressed.textContent = notes.length ? notes.map(frenchNoteName).join('  ') : '—';
  pressed.classList.toggle('muted', notes.length === 0);
  sustain.hidden = !midi.isSustainDown;
}

midi.onDevicesChange(renderDevices);
midi.onEvent((event) => {
  // Délai entre l'horodatage du message et son traitement par la page.
  latency.textContent = `(traité en ${(performance.now() - event.time).toFixed(1)} ms)`;
  const line = document.createElement('li');
  line.textContent = describe(event);
  log.prepend(line);
  while (log.children.length > MAX_LOG_LINES) log.lastElementChild?.remove();
  renderPressed();
});

connectButton.addEventListener('click', async () => {
  connectButton.disabled = true;
  status.classList.remove('error');
  try {
    await midi.connect();
    status.textContent = 'MIDI connecté : joue quelques notes.';
    connectButton.textContent = 'Connecté';
    renderDevices();
  } catch (error) {
    status.textContent = error instanceof MidiUnavailableError ? error.message : String(error);
    status.classList.add('error');
    connectButton.disabled = false;
  }
});

if (!MidiInput.isSupported) {
  status.textContent = 'Ce navigateur ne gère pas le MIDI (API Web MIDI) : utiliser Chrome.';
  status.classList.add('error');
  connectButton.disabled = true;
}
