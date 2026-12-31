/** Lecture et écriture du fichier d'une partition (MusicXML en clair ou compressé) sous forme de document modifiable. */

/** Entrées d'un fichier ZIP (.mxl), par nom : lues dans son répertoire central, décompressées à la demande. */
function zipEntries(bytes: Uint8Array): Map<string, () => Promise<Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('fichier .mxl illisible');
  const entries = new Map<string, () => Promise<Uint8Array>>();
  let at = view.getUint32(end + 16, true);
  for (let count = view.getUint16(end + 10, true); count > 0; count--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, async () => {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.slice(start, start + size);
      if (method === 0) return data;
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

function decode(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

function parseXml(text: string): XMLDocument {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('fichier de partition illisible');
  return doc;
}

/** Document MusicXML d'un fichier de la bibliothèque, compressé ou non. */
export async function readScoreFile(file: Blob): Promise<XMLDocument> {
  let bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = zipEntries(bytes);
    const container = await entries.get('META-INF/container.xml')?.();
    const path = container && parseXml(decode(container)).querySelector('rootfile')?.getAttribute('full-path');
    const score = path ? entries.get(path) : undefined;
    if (!score) throw new Error('fichier .mxl sans partition');
    bytes = new Uint8Array(await score());
  }
  const doc = parseXml(decode(bytes));
  if (doc.documentElement.localName !== 'score-partwise') throw new Error('format de partition non modifiable (score-timewise)');
  return doc;
}

export function writeScoreFile(doc: XMLDocument): Blob {
  const text = new XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, '');
  return new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n', text], { type: 'application/vnd.recordare.musicxml+xml' });
}
