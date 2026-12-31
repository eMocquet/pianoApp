import type { MusicSheet, Note } from 'opensheetmusicdisplay';

/**
 * Extrait d'une partition à corriger : quelques mesures, vite redessinées après chaque correction, et le lien exact
 * entre chaque note dessinée et sa note du fichier. OSMD ne garde pas ce lien, mais il garde la couleur écrite de
 * chaque note : l'extrait donne à chacune une couleur unique, relue après le chargement puis remise à la normale
 * avant le dessin (`linkNotes`).
 */
export interface Excerpt {
  xml: string;
  /** Notes et silences du fichier, au rang donné par leur couleur dans l'extrait. */
  sources: Element[];
}

const FIRST_COLOR = 0x100000;

/** Signes à deux bouts : un bout dont l'autre est hors de l'extrait est retiré (OSMD le prolongerait au hasard). */
const SPANNERS = ['slur', 'glissando', 'slide', 'wavy-line', 'wedge', 'octave-shift', 'pedal', 'dashes', 'bracket', 'ending'];
const CLOSING = new Set(['stop', 'discontinue']);

const child = (parent: Element, name: string) => [...parent.children].find((node) => node.localName === name);

export const partsOf = (doc: XMLDocument) => [...doc.documentElement.children].filter((node) => node.localName === 'part');
export const measuresOf = (part: Element) => [...part.children].filter((node) => node.localName === 'measure');

/** Clé, armure, mesure… en vigueur au début de la mesure de rang `index`, avec celles qu'elle écrit à son début. */
function openingAttributes(measures: Element[], index: number, copy: Element): Element {
  const current = new Map<string, Element>();
  const read = (attributes: Element) => {
    for (const item of attributes.children) {
      if (!['divisions', 'key', 'time', 'staves', 'clef', 'transpose'].includes(item.localName)) continue;
      const number = item.getAttribute('number') ?? '';
      // Une armure ou une mesure sans numéro vaut pour toutes les portées.
      if (!number) for (const key of [...current.keys()]) if (key.startsWith(`${item.localName} `)) current.delete(key);
      current.set(`${item.localName} ${number}`, item);
    }
  };
  for (const measure of measures.slice(0, index)) for (const node of measure.children) if (node.localName === 'attributes') read(node);
  for (const node of [...copy.children]) {
    if (['note', 'backup', 'forward'].includes(node.localName)) break;
    if (node.localName !== 'attributes') continue;
    read(node);
    node.remove();
  }
  const attributes = copy.ownerDocument.createElement('attributes');
  for (const name of ['divisions', 'key', 'time', 'staves', 'clef', 'transpose']) {
    for (const [key, item] of current) if (key.startsWith(`${name} `)) attributes.append(item.cloneNode(true));
  }
  return attributes;
}

/** Dernier tempo écrit avant la mesure de rang `index`, pour écouter l'extrait à la bonne vitesse. */
function tempoBefore(measures: Element[], index: number): string | undefined {
  for (let rank = index - 1; rank >= 0; rank--) {
    const tempo = [...measures[rank].querySelectorAll('sound[tempo]')].at(-1)?.getAttribute('tempo');
    if (tempo) return tempo;
  }
  return undefined;
}

function removeLoneEnds(part: Element): void {
  for (const name of SPANNERS) {
    const open = new Map<string, Element[]>();
    for (const node of [...part.querySelectorAll(name)]) {
      const type = node.getAttribute('type') ?? '';
      if (type === 'continue' || type === 'change') continue;
      const key = node.getAttribute('number') ?? '1';
      if (!CLOSING.has(type)) open.set(key, [...(open.get(key) ?? []), node]);
      else if (!open.get(key)?.pop()) node.remove();
    }
    for (const nodes of open.values()) for (const node of nodes) node.remove();
  }
  // Une indication vidée de son signe n'est plus valide.
  for (const node of [...part.querySelectorAll('direction-type')]) if (!node.children.length) node.remove();
  for (const node of [...part.querySelectorAll('direction')]) if (!child(node, 'direction-type')) node.remove();
}

/** Extrait des mesures de rangs `from` à `to` (bornes comprises) ; le document n'est pas modifié. */
export function makeExcerpt(doc: XMLDocument, from: number, to: number): Excerpt {
  const copy = doc.implementation.createDocument(null, 'score-partwise');
  const root = copy.documentElement;
  root.setAttribute('version', doc.documentElement.getAttribute('version') ?? '3.1');
  const list = child(doc.documentElement, 'part-list');
  if (list) root.append(copy.importNode(list, true));
  const sources: Element[] = [];
  for (const part of partsOf(doc)) {
    const measures = measuresOf(part);
    const partCopy = copy.importNode(part, false);
    root.append(partCopy);
    for (let rank = from; rank <= Math.min(to, measures.length - 1); rank++) {
      const measure = copy.importNode(measures[rank], true);
      const originals = measures[rank].querySelectorAll('note');
      measure.querySelectorAll('note').forEach((note, index) => {
        note.setAttribute('color', `#${(FIRST_COLOR + sources.length).toString(16)}`);
        child(note, 'notehead')?.removeAttribute('color');
        sources.push(originals[index]);
      });
      // Sans les reprises : la mesure écoutée en boucle ne doit pas renvoyer ailleurs.
      for (const repeat of [...measure.querySelectorAll('repeat')]) repeat.remove();
      partCopy.append(measure);
      if (rank !== from) continue;
      const tempo = tempoBefore(measures, from);
      if (tempo) {
        const direction = copy.createElement('direction');
        const type = copy.createElement('direction-type');
        type.append(copy.createElement('words'));
        const sound = copy.createElement('sound');
        sound.setAttribute('tempo', tempo);
        direction.append(type, sound);
        measure.prepend(direction);
      }
      measure.prepend(openingAttributes(measures, from, measure));
    }
    removeLoneEnds(partCopy);
  }
  return { xml: new XMLSerializer().serializeToString(copy), sources };
}

/** Notes d'une partition chargée, silences compris. */
function* notesOf(sheet: MusicSheet): Generator<Note> {
  for (const measure of sheet.SourceMeasures) {
    for (const container of measure.VerticalSourceStaffEntryContainers) {
      for (const staffEntry of container.StaffEntries) {
        for (const voiceEntry of staffEntry?.VoiceEntries ?? []) yield* voiceEntry.Notes;
      }
    }
  }
}

/** Relie les notes chargées à celles du fichier, et leur rend leur couleur normale. À appeler avant le dessin. */
export function linkNotes(sheet: MusicSheet, sources: Element[]): Map<Note, Element> {
  const links = new Map<Note, Element>();
  for (const note of notesOf(sheet)) {
    const color = note.NoteheadColorXml;
    const source = color ? sources[parseInt(color.slice(1), 16) - FIRST_COLOR] : undefined;
    // Valeur absente chez OSMD : la note reprend la couleur par défaut.
    note.NoteheadColor = undefined as unknown as string;
    const voiceEntry = note.ParentVoiceEntry;
    if (voiceEntry.StemColor && voiceEntry.StemColor !== '#00000000') voiceEntry.StemColor = undefined as unknown as string;
    if (source) links.set(note, source);
  }
  return links;
}
