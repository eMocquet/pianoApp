import { frenchNoteName } from '../midi/midi';
import { COMMANDS, isWhite, keyFor } from '../midi/piano-commands';

/**
 * Miniature du bas du clavier pour les touches de commande : la touche à tenir en orange, puis les touches blanches
 * numérotées dans l'ordre des commandes, chacune avec le nom court de sa commande en dessous. Tirée de COMMANDS et de
 * la touche de commande choisie : toujours juste. SVG en texte, pour l'aide et la barre des réglages.
 */

const WHITE_W = 44;
const WHITE_H = 118;
const BLACK_W = 26;
const BLACK_H = 72;
/** Place sous le clavier pour les libellés écrits en biais. */
const LABELS_H = 96;
const ANGLE = 40;

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** `labels: false` : touches numérotées seules (version compacte, la légende étant donnée à côté en texte). */
export function commandKeyboardSvg(key: number, options: { labels?: boolean } = {}): string {
  const withLabels = options.labels ?? true;
  const lastKey = keyFor(key, COMMANDS[COMMANDS.length - 1].command);
  // Du blanc à gauche de la touche de commande (ou elle-même) jusqu'à une blanche après la dernière commande.
  let first = key;
  while (!isWhite(first)) first--;
  let last = lastKey + 1;
  while (!isWhite(last)) last++;
  const commandOf = new Map(COMMANDS.map(({ command, short }, index) => [keyFor(key, command), { rank: index + 1, short }]));

  const whites: string[] = [];
  const blacks: string[] = [];
  const labels: string[] = [];
  const xOf = new Map<number, number>();
  let x = 0;
  for (let note = first; note <= last; note++) {
    if (!isWhite(note)) continue;
    xOf.set(note, x);
    x += WHITE_W;
  }
  const width = x;
  for (let note = first; note <= last; note++) {
    const held = note === key;
    if (isWhite(note)) {
      const left = xOf.get(note)!;
      const center = left + WHITE_W / 2;
      const command = commandOf.get(note);
      const fill = held ? '#f59f00' : command ? '#e6f0ff' : '#fff';
      whites.push(`<rect x="${left + 0.5}" y="0.5" width="${WHITE_W - 1}" height="${WHITE_H}" rx="4" fill="${fill}" stroke="#52606d"/>`);
      whites.push(`<text x="${center}" y="${WHITE_H - 8}" class="ck-note">${frenchNoteName(note)}</text>`);
      if (command) {
        whites.push(`<circle cx="${center}" cy="${WHITE_H - 34}" r="12" fill="#2563eb"/>`);
        whites.push(`<text x="${center}" y="${WHITE_H - 29.5}" class="ck-rank">${command.rank}</text>`);
        if (withLabels) labels.push(
          `<text transform="translate(${center + 4} ${WHITE_H + 16}) rotate(${ANGLE})" class="ck-label">${escape(command.short)}</text>`,
        );
      }
      if (held) whites.push(`<text x="${center}" y="${WHITE_H - 30}" class="ck-held">tenir</text>`);
    } else {
      const left = xOf.get(note + 1)! - BLACK_W / 2;
      blacks.push(`<rect x="${left}" y="0.5" width="${BLACK_W}" height="${BLACK_H}" rx="3" fill="${held ? '#f59f00' : '#1f2933'}"/>`);
      if (held) blacks.push(`<text x="${left + BLACK_W / 2}" y="${BLACK_H - 10}" class="ck-held">tenir</text>`);
    }
  }
  const height = withLabels ? WHITE_H + LABELS_H : WHITE_H + 1;
  const title = `Tenir ${frenchNoteName(key)} puis : ${COMMANDS.map(({ command, label }) => `${frenchNoteName(keyFor(key, command))} ${label}`).join(', ')}`;
  return (
    `<svg class="command-keyboard" viewBox="0 0 ${width + (withLabels ? 60 : 0)} ${height}" width="${width + (withLabels ? 60 : 0)}" height="${height}" role="img" aria-label="${escape(title)}">` +
    `<title>${escape(title)}</title>${whites.join('')}${blacks.join('')}${labels.join('')}</svg>`
  );
}
