import {
  EIGHTH,
  HALF,
  QUARTER,
  SIXTEENTH,
  WHOLE,
  backup,
  direction,
  dynamic,
  figureToMusicXml,
  note,
  words,
  type Figure,
} from '../score/notation-figure';

/**
 * Glossaire de l'aide : les signes d'une partition de piano, expliqués à un débutant. Chaque signe est dessiné par OSMD,
 * comme sur l'écran Partition, quand il approche de l'écran (une cinquantaine de dessins d'un coup seraient longs sur
 * la tablette).
 */

interface Sign {
  name: string;
  text: string;
  figure: Figure;
  /** Dessin large : la fiche prend deux colonnes. */
  wide?: boolean;
}

const articulation = (name: string) => `<articulations><${name}/></articulations>`;
const ornament = (name: string) => `<ornaments><${name}/></ornaments>`;
const finger = (number: number) => `<technical><fingering>${number}</fingering></technical>`;
const slur = (type: 'start' | 'stop') => `<slur type="${type}" number="1"/>`;
const bar = (location: 'left' | 'right', content: string) => `<barline location="${location}">${content}</barline>`;
const repeatEnd = '<bar-style>light-heavy</bar-style>';

/** Note et silence de même durée, côte à côte. */
const lengthFigure = (length: number): Figure => ({ measures: [note('A4', length) + note('-', length)], beats: (length * 2) / QUARTER });
const plain = (content: string, beats = 4): Figure => ({ measures: [content], beats });
/** Suite de notes avec leur nom dessous. */
const named = (notes: [string, string][]) => notes.map(([pitch, text]) => note(pitch, QUARTER, { text })).join('');
const four = (first = '', last = '') =>
  note('G4', QUARTER, { notations: first }) + note('A4', QUARTER) + note('B4', QUARTER) + note('C5', QUARTER, { notations: last });

const GROUPS: { id: string; title: string; intro?: string; signs: Sign[]; after?: string }[] = [
  {
    id: 'glossaire-portee',
    title: 'La portée et le nom des notes',
    intro:
      'Une note se lit à sa hauteur sur cinq lignes : plus elle est haute, plus le son est aigu. On compte les lignes et les interlignes à partir du bas ; d’une ligne à l’interligne voisin, on avance d’une touche blanche.',
    signs: [
      {
        name: 'Portées du piano',
        text: 'Deux portées reliées par une accolade se jouent en même temps : le plus souvent, main droite en haut et main gauche en bas. Ici, le même do, celui du milieu du clavier, écrit sur les deux.',
        figure: { piano: true, measures: [note('C4', WHOLE, { staff: 1 }) + backup(WHOLE) + note('C4', WHOLE, { staff: 2, voice: 5 })] },
      },
      {
        name: 'Clé de sol',
        text: 'Pour les notes aiguës. Sa boucle entoure la 2e ligne : c’est le sol au-dessus du do du milieu.',
        figure: plain(note('G4', WHOLE, { text: 'sol' })),
      },
      {
        name: 'Clé de fa',
        text: 'Pour les notes graves. Ses deux points entourent la 4e ligne : c’est le fa au-dessous du do du milieu.',
        figure: { clef: 'F', measures: [note('F3', WHOLE, { text: 'fa' })] },
      },
      {
        name: 'Notes en clé de sol',
        text: 'Du do du milieu au fa de la 5e ligne. Repères : do sous la portée, sol sur la 2e ligne, do au 3e interligne.',
        wide: true,
        figure: plain(
          named([['C4', 'do'], ['D4', 'ré'], ['E4', 'mi'], ['F4', 'fa'], ['G4', 'sol'], ['A4', 'la'], ['B4', 'si'], ['C5', 'do'], ['D5', 'ré'], ['E5', 'mi'], ['F5', 'fa']]),
          11,
        ),
      },
      {
        name: 'Notes en clé de fa',
        text: 'Du sol de la 1re ligne au do du milieu. Repères : do au 2e interligne, fa sur la 4e ligne, do au-dessus de la portée.',
        wide: true,
        figure: {
          clef: 'F',
          beats: 11,
          measures: [named([['G2', 'sol'], ['A2', 'la'], ['B2', 'si'], ['C3', 'do'], ['D3', 'ré'], ['E3', 'mi'], ['F3', 'fa'], ['G3', 'sol'], ['A3', 'la'], ['B3', 'si'], ['C4', 'do']])],
        },
      },
      {
        name: 'Lignes supplémentaires',
        text: 'Petits traits pour les notes trop hautes ou trop basses : on continue à compter ligne, interligne, ligne…',
        figure: plain(named([['A3', 'la'], ['C4', 'do'], ['A5', 'la'], ['C6', 'do']])),
      },
    ],
  },
  {
    id: 'glossaire-durees',
    title: 'La durée des notes et des silences',
    intro:
      'La forme de la note dit combien de temps la tenir, celle du silence combien de temps se taire. Chaque valeur dure la moitié de la précédente. Les temps indiqués valent quand la noire vaut un temps (2/4, 3/4, 4/4).',
    signs: [
      { name: 'Ronde et pause', text: '4 temps. La pause pend sous la ligne ; elle sert aussi pour toute une mesure de silence.', figure: lengthFigure(WHOLE) },
      { name: 'Blanche et demi-pause', text: '2 temps. La demi-pause est posée sur la ligne.', figure: lengthFigure(HALF) },
      { name: 'Noire et soupir', text: '1 temps.', figure: lengthFigure(QUARTER) },
      { name: 'Croche et demi-soupir', text: 'Un demi-temps : deux croches dans un temps. Un crochet à la queue.', figure: lengthFigure(EIGHTH) },
      { name: 'Double croche et quart de soupir', text: 'Un quart de temps : quatre dans un temps. Deux crochets ; trois pour la triple croche, deux fois plus rapide encore.', figure: lengthFigure(SIXTEENTH) },
      {
        name: 'Notes reliées par une barre',
        text: 'Les crochets de notes voisines se rejoignent pour montrer les temps : une barre pour des croches, deux pour des doubles croches.',
        figure: plain(
          note('G4', EIGHTH, { beam: 'begin' }) + note('A4', EIGHTH, { beam: 'end' }) +
            note('B4', SIXTEENTH, { beam: 'begin' }) + note('A4', SIXTEENTH, { beam: 'continue' }) + note('G4', SIXTEENTH, { beam: 'continue' }) + note('A4', SIXTEENTH, { beam: 'end' }),
          2,
        ),
      },
      {
        name: 'Point après la note',
        text: 'Ajoute la moitié de la durée : une blanche pointée dure 3 temps, une noire pointée 1 temps et demi.',
        figure: plain(note('A4', HALF, { dot: true }) + note('A4', QUARTER, { dot: true }) + note('A4', EIGHTH), 5),
      },
      {
        name: 'Liaison de durée',
        text: 'Relie deux notes de même hauteur : on joue la première et on la garde enfoncée pendant la seconde.',
        figure: { beats: 2, measures: [note('A4', HALF, { tie: 'start' }), note('A4', HALF, { tie: 'stop' })] },
      },
      {
        name: 'Triolet',
        text: 'Trois notes égales à la place de deux : ici, trois croches dans un temps.',
        figure: plain(
          note('G4', EIGHTH, { triplet: true, beam: 'begin', notations: '<tuplet type="start" bracket="yes"/>' }) +
            note('A4', EIGHTH, { triplet: true, beam: 'continue' }) +
            note('B4', EIGHTH, { triplet: true, beam: 'end', notations: '<tuplet type="stop"/>' }) + note('C5', QUARTER),
          2,
        ),
      },
    ],
  },
  {
    id: 'glossaire-alterations',
    title: 'Les altérations',
    intro: 'Elles déplacent la note d’un demi-ton, c’est-à-dire vers la touche voisine, noire ou blanche. Placées devant une note, elles valent pour cette note, à cette hauteur, jusqu’à la fin de la mesure.',
    signs: [
      { name: 'Dièse', text: 'Un demi-ton plus haut : la touche juste à droite.', figure: plain(note('F#4', HALF, { accidental: 'sharp', text: 'fa♯' }), 2) },
      { name: 'Bémol', text: 'Un demi-ton plus bas : la touche juste à gauche.', figure: plain(note('Bb4', HALF, { accidental: 'flat', text: 'si♭' }), 2) },
      {
        name: 'Bécarre',
        text: 'Annule un dièse ou un bémol : on revient à la touche blanche.',
        figure: plain(note('F#4', QUARTER, { accidental: 'sharp', text: 'fa♯' }) + note('F4', QUARTER, { accidental: 'natural', text: 'fa' }), 2),
      },
      {
        name: 'Armure',
        text: 'Dièses ou bémols écrits juste après la clé : ils valent pour toutes ces notes, à toutes les octaves, dans tout le morceau. Ici, tous les fa et tous les do sont dièses.',
        figure: { fifths: 2, beats: 2, measures: [note('F#4', QUARTER, { text: 'fa♯' }) + note('C#5', QUARTER, { text: 'do♯' })] },
      },
    ],
  },
  {
    id: 'glossaire-mesure',
    title: 'La mesure et le tempo',
    signs: [
      {
        name: 'Mesure',
        text: 'Des barres verticales découpent la musique en mesures de même durée. Le premier temps est un peu plus appuyé. Un petit nombre au-dessus de la portée donne parfois le numéro de la mesure.',
        figure: { time: { beats: 3, beatType: 4 }, measures: [note('G4', QUARTER) + note('A4', QUARTER) + note('B4', QUARTER), note('C5', HALF, { dot: true })] },
      },
      {
        name: 'Chiffrage',
        text: 'En haut, le nombre de battements par mesure ; en bas, la note qui en vaut un (4 = noire, 8 = croche). Ici, trois noires par mesure, comme une valse.',
        figure: { time: { beats: 3, beatType: 4 }, measures: [note('G4', QUARTER) + note('A4', QUARTER) + note('B4', QUARTER)] },
      },
      {
        name: 'Chiffrage 6/8',
        text: 'Six croches par mesure, senties en deux groupes de trois : chaque temps vaut une noire pointée.',
        figure: {
          time: { beats: 6, beatType: 8 },
          measures: [(['begin', 'continue', 'end', 'begin', 'continue', 'end'] as const).map((beam, i) => note(['G4', 'A4', 'B4', 'C5', 'B4', 'A4'][i], EIGHTH, { beam })).join('')],
        },
      },
      { name: 'C', text: 'Autre façon d’écrire 4/4. Barré d’un trait vertical, il vaut 2/2 : deux temps, d’une blanche chacun.', figure: { time: { beats: 4, beatType: 4, symbol: 'common' }, measures: [four()] } },
      {
        name: 'Tempo',
        text: 'La vitesse : ici, 80 noires par minute (le réglage d’un métronome). Souvent accompagnée d’un mot italien, voir plus bas.',
        figure: plain(direction('<metronome><beat-unit>quarter</beat-unit><per-minute>80</per-minute></metronome>', 'above') + four()),
      },
      {
        name: 'Levée',
        text: 'Mesure incomplète au début : le morceau commence avant le premier temps fort. On compte les temps qui manquent avant de partir.',
        figure: { time: { beats: 3, beatType: 4 }, measures: [note('D4', QUARTER), note('G4', HALF) + note('B4', QUARTER)] },
      },
    ],
    after: `<table class="help-table"><tbody>
      <tr><td>Lento, Largo, Adagio</td><td>lent</td></tr>
      <tr><td>Andante</td><td>allant, au pas</td></tr>
      <tr><td>Moderato</td><td>modéré</td></tr>
      <tr><td>Allegretto, Allegro</td><td>assez vif, vif</td></tr>
      <tr><td>Vivace, Presto</td><td>très vif, très rapide</td></tr>
      <tr><td>rit., rall.</td><td>ralentir peu à peu</td></tr>
      <tr><td>accel.</td><td>accélérer peu à peu</td></tr>
      <tr><td>a tempo</td><td>revenir à la vitesse de départ</td></tr>
      <tr><td>rubato</td><td>tempo souple, au gré de l’expression</td></tr>
      </tbody></table>`,
  },
  {
    id: 'glossaire-nuances',
    title: 'Les nuances',
    intro: 'La force du son : au piano, plus on enfonce la touche vite, plus elle sonne fort. Une nuance vaut jusqu’à la suivante.',
    signs: [
      { name: 'p, pp : piano', text: 'Doux ; pp (pianissimo) très doux.', figure: plain(dynamic('p') + four()) },
      { name: 'mp, mf : mezzo', text: 'Moyennement : mp (mezzo piano) assez doux, mf (mezzo forte) assez fort.', figure: plain(dynamic('mf') + four()) },
      { name: 'f, ff : forte', text: 'Fort ; ff (fortissimo) très fort.', figure: plain(dynamic('f') + four()) },
      { name: 'sfz, sf : sforzando', text: 'Une seule note, ou un seul accord, soudain plus fort.', figure: plain(note('G4', QUARTER) + dynamic('sfz') + note('C5', QUARTER) + note('B4', HALF)) },
      { name: 'Crescendo', text: 'Le soufflet s’ouvre : de plus en plus fort. Aussi écrit « cresc. ».', figure: plain(direction('<wedge type="crescendo"/>') + four() + direction('<wedge type="stop"/>')) },
      { name: 'Decrescendo, diminuendo', text: 'Le soufflet se ferme : de plus en plus doux. Aussi écrit « dim. » ou « decresc. ».', figure: plain(direction('<wedge type="diminuendo"/>') + four() + direction('<wedge type="stop"/>')) },
    ],
  },
  {
    id: 'glossaire-jeu',
    title: 'La façon de jouer',
    signs: [
      { name: 'Liaison d’expression', text: 'Au-dessus de notes différentes : les enchaîner sans trou (legato), en levant un doigt quand le suivant s’enfonce.', figure: plain(four(slur('start'), slur('stop'))) },
      { name: 'Staccato', text: 'Point au-dessus ou au-dessous de la note : note courte, détachée. À ne pas confondre avec le point placé après la note, qui l’allonge.', figure: plain(['G4', 'A4', 'B4', 'C5'].map((p) => note(p, QUARTER, { notations: articulation('staccato') })).join('')) },
      { name: 'Tenuto', text: 'Petit trait : note bien tenue, sur toute sa durée, légèrement appuyée.', figure: plain(['G4', 'A4', 'B4', 'C5'].map((p) => note(p, QUARTER, { notations: articulation('tenuto') })).join('')) },
      { name: 'Accent', text: 'Note plus marquée que ses voisines.', figure: plain(note('G4', QUARTER, { notations: articulation('accent') }) + note('A4', QUARTER) + note('B4', QUARTER, { notations: articulation('accent') }) + note('C5', QUARTER)) },
      { name: 'Point d’orgue', text: 'Tenir la note plus longtemps que sa valeur, à son goût.', figure: plain(note('B4', HALF) + note('C5', HALF, { notations: '<fermata type="upright"/>' })) },
      { name: 'Accord', text: 'Notes empilées : on les joue toutes ensemble.', figure: plain(note('C4', HALF) + note('E4', HALF, { chord: true }) + note('G4', HALF, { chord: true }), 2) },
      {
        name: 'Accord arpégé',
        text: 'Ligne ondulée devant l’accord : jouer ses notes l’une après l’autre, très vite, de la plus grave à la plus aiguë, en les gardant enfoncées.',
        figure: plain(
          ['C4', 'E4', 'G4'].map((p, i) => note(p, HALF, { chord: i > 0, notations: '<arpeggiate/>' })).join(''),
          2,
        ),
      },
      { name: 'Doigtés', text: 'Le doigt conseillé, compté pareil aux deux mains : 1 = pouce, 2 = index, 3 = majeur, 4 = annulaire, 5 = auriculaire.', figure: plain(['C4', 'D4', 'E4', 'F4', 'G4'].map((p, i) => note(p, QUARTER, { notations: finger(i + 1) })).join(''), 5) },
      {
        name: 'Deux voix sur une portée',
        text: 'Queues vers le haut et vers le bas : deux mélodies à la fois dans la même main. On tient la note longue pendant que l’autre voix avance.',
        figure: plain(
          note('C5', WHOLE / 2, { stem: 'up' }) + note('D5', HALF, { stem: 'up' }) + backup(WHOLE) +
            ['E4', 'F4', 'G4', 'F4'].map((p) => note(p, QUARTER, { voice: 2, stem: 'down' })).join(''),
        ),
      },
    ],
    after: `<table class="help-table"><tbody>
      <tr><td>m.d., m.g. (ou R.H., L.H.)</td><td>main droite, main gauche</td></tr>
      <tr><td>legato</td><td>lié</td></tr>
      <tr><td>dolce, cantabile</td><td>doux, chantant</td></tr>
      <tr><td>leggiero, espressivo</td><td>léger, expressif</td></tr>
      <tr><td>simile (sim.)</td><td>continuer de la même façon</td></tr>
      <tr><td>poco, molto, sempre</td><td>un peu, beaucoup, toujours</td></tr>
      </tbody></table>`,
  },
  {
    id: 'glossaire-ornements',
    title: 'Les ornements',
    intro: 'Petites notes qui décorent la mélodie. Pour débuter, on peut les laisser de côté et jouer seulement la note principale.',
    signs: [
      { name: 'Trille', text: 'Alterner très vite la note et celle juste au-dessus, pendant toute sa durée.', figure: plain(note('C5', HALF, { notations: ornament('trill-mark') }), 2) },
      { name: 'Mordant', text: 'Note, voisine, note, très vite. Signe barré : la voisine du dessous ; sans barre : celle du dessus.', figure: plain(note('C5', HALF, { notations: ornament('mordent') }) + note('C5', HALF, { notations: ornament('inverted-mordent') })) },
      { name: 'Gruppetto', text: 'Tourner autour de la note : celle du dessus, la note, celle du dessous, la note.', figure: plain(note('C5', HALF, { notations: ornament('turn') }), 2) },
      {
        name: 'Petite note',
        text: 'Barrée : à peine effleurée, juste avant la note principale. Non barrée (appoggiature) : appuyée, elle prend du temps à la note principale.',
        figure: plain(note('B4', EIGHTH, { grace: 'slash' }) + note('C5', HALF) + note('D5', EIGHTH, { grace: 'plain' }) + note('C5', HALF)),
      },
    ],
  },
  {
    id: 'glossaire-pedale',
    title: 'La pédale et les octaves',
    signs: [
      {
        name: 'Pédale',
        text: '« Ped. » : enfoncer la pédale de droite, qui laisse sonner les notes ; à l’étoile, la relâcher. Parfois écrite par un trait sous la portée, qui dure aussi longtemps que la pédale.',
        figure: { clef: 'F', measures: [direction('<pedal type="start" line="no" sign="yes"/>') + ['C3', 'G3', 'E3', 'G3'].map((p) => note(p, QUARTER)).join('') + direction('<pedal type="stop" line="no" sign="yes"/>')] },
      },
      {
        name: '8va',
        text: 'Jouer les notes sous le pointillé une octave plus haut qu’écrit. 8vb, sous la portée : une octave plus bas.',
        figure: plain(
          direction('<octave-shift type="down" size="8" number="1"/>', 'above') + ['G5', 'A5', 'B5', 'C6'].map((p) => note(p, QUARTER)).join('') +
            direction('<octave-shift type="stop" size="8" number="1"/>', 'above'),
        ),
      },
    ],
  },
  {
    id: 'glossaire-parcours',
    title: 'Le chemin dans la partition',
    intro: 'On lit de gauche à droite, système après système, sauf si un de ces signes fait revenir en arrière ou sauter plus loin.',
    signs: [
      { name: 'Double barre et barre de fin', text: 'Deux traits fins : fin d’une partie. Un trait fin puis un épais : fin du morceau.', figure: { end: 'given', beats: 2, measures: [note('G4', HALF) + bar('right', '<bar-style>light-light</bar-style>'), note('C5', HALF) + bar('right', repeatEnd)] } },
      {
        name: 'Reprise',
        text: 'Rejouer une fois le passage entre les deux barres à points. Sans barre au début, on reprend du commencement.',
        figure: { end: 'given', beats: 2, measures: [bar('left', '<bar-style>heavy-light</bar-style><repeat direction="forward"/>') + note('G4', QUARTER) + note('A4', QUARTER), note('C5', HALF) + bar('right', `${repeatEnd}<repeat direction="backward"/>`)] },
      },
      {
        name: '1re et 2e fois',
        text: 'Au premier passage, jouer la case 1 et reprendre ; au second, sauter la case 1 et jouer la case 2.',
        wide: true,
        figure: {
          end: 'given',
          beats: 2,
          measures: [
            bar('left', '<bar-style>heavy-light</bar-style><repeat direction="forward"/>') + note('G4', QUARTER) + note('A4', QUARTER),
            bar('left', '<ending number="1" type="start">1.</ending>') + note('B4', HALF) + bar('right', `${repeatEnd}<ending number="1" type="stop"/><repeat direction="backward"/>`),
            bar('left', '<ending number="2" type="start">2.</ending>') + note('C5', HALF) + bar('right', `${repeatEnd}<ending number="2" type="stop"/>`),
          ],
        },
      },
      { name: 'D.C. al Fine', text: 'Da capo : reprendre au tout début, et s’arrêter au mot « Fine ».', figure: { end: 'given', beats: 2, measures: [note('G4', HALF) + words('Fine') + bar('right', '<bar-style>light-light</bar-style>'), words('D.C. al Fine') + note('C5', HALF) + bar('right', '<bar-style>light-light</bar-style>')] } },
      {
        name: 'Segno et D.S.',
        text: 'Dal segno : à « D.S. », revenir à ce signe (le segno), et non au début.',
        figure: { end: 'given', beats: 2, measures: [direction('<segno/>', 'above') + note('G4', HALF), words('D.S.') + note('C5', HALF) + bar('right', '<bar-style>light-light</bar-style>')] },
      },
      {
        name: 'Coda',
        text: 'Fin à part. À « D.C. al Coda », revenir au début (à « D.S. al Coda », au segno), jouer jusqu’à « To Coda », écrit aussi « To » et un cercle barré d’une croix, puis sauter directement à l’endroit marqué du même cercle.',
        wide: true,
        figure: {
          end: 'given',
          beats: 2,
          measures: [
            note('G4', HALF) + words('To Coda') + bar('right', '<bar-style>light-light</bar-style>'),
            note('A4', HALF) + words('D.C. al Coda') + bar('right', '<bar-style>light-light</bar-style>'),
            direction('<coda/>', 'above') + note('C5', HALF) + bar('right', repeatEnd),
          ],
        },
      },
    ],
  },
];

/** Espaces insécables de la ponctuation française, pour qu'une ligne ne commence pas par « » » ou « : ». */
const unbroken = (html: string) => html.replace(/ (?=[»:;?!])/g, '\u00a0').replace(/« /g, '«\u00a0');

const signs = GROUPS.flatMap((group) => group.signs);

export const glossaryHtml = () => unbroken(`
  <section id="glossaire">
    <h2>Glossaire des notes et des signes</h2>
    <p>Tout ce qu'on rencontre sur une partition de piano, dans l'ordre où un débutant en a besoin. Pour s'exercer à lire vite : <a href="#lecture">Lecture de notes</a>.</p>
    <h3>Aborder une partition</h3>
    <ol>
      <li><strong>Les clés</strong>, au début de chaque portée : elles donnent le nom des notes.</li>
      <li><strong>L'armure</strong>, juste après : les notes toujours dièses ou bémols.</li>
      <li><strong>Le chiffrage</strong> : combien de temps compter par mesure.</li>
      <li><strong>Le tempo et la nuance</strong> de départ : à quelle vitesse et avec quelle force.</li>
      <li><strong>Le chemin</strong> : repérer reprises et renvois avant de commencer.</li>
      <li><strong>Jouer lentement</strong>, une main à la fois, puis les deux. Les notes alignées verticalement se jouent ensemble.</li>
    </ol>
    <nav class="glossary-links" aria-label="Parties du glossaire">${GROUPS.map(({ id, title }) => `<a href="#${id}">${title}</a>`).join('')}</nav>
    ${GROUPS.map(
      ({ id, title, intro, signs: members, after }) => `
    <h3 id="${id}">${title}</h3>
    ${intro ? `<p>${intro}</p>` : ''}
    <div class="glossary">${members
      .map(
        (sign) => `
      <article class="sign${sign.wide ? ' wide' : ''}">
        <div class="sign-figure" data-sign="${signs.indexOf(sign)}" aria-hidden="true"></div>
        <h4>${sign.name}</h4>
        <p>${sign.text}</p>
      </article>`,
      )
      .join('')}</div>
    ${after ?? ''}`,
    ).join('')}
    <p class="tip">L'app affiche tous ces signes et suit les reprises et les renvois. Quand elle joue la partition, elle ne rend pas les nuances, la pédale, les points d'orgue, les ralentis ni les ornements : à toi de les ajouter.</p>
  </section>`);

/** Marge autour d'un dessin, en unités du dessin. */
const MARGIN = 4;

/** Dessine les signes à mesure qu'ils approchent de l'écran, un à la fois. */
export function setupGlossary(root: HTMLElement): void {
  // Atelier hors de l'écran : OSMD y dessine, une copie recadrée sur son contenu va dans la fiche.
  const workshop = document.createElement('div');
  workshop.className = 'glossary-workshop';
  root.append(workshop);
  const engine = import('opensheetmusicdisplay').then(({ OpenSheetMusicDisplay }) => {
    const osmd = new OpenSheetMusicDisplay(workshop, {
      autoResize: false,
      backend: 'svg',
      drawTitle: false,
      drawSubtitle: false,
      drawComposer: false,
      drawPartNames: false,
      drawMeasureNumbers: false,
      followCursor: false,
    });
    osmd.EngravingRules.StretchLastSystemLine = false;
    return osmd;
  });

  async function draw(frame: HTMLElement): Promise<void> {
    const osmd = await engine;
    await osmd.load(figureToMusicXml(signs[Number(frame.dataset.sign)].figure));
    osmd.render();
    const drawn = workshop.querySelector('svg');
    if (!drawn) return;
    const { x, y, width, height } = drawn.getBBox();
    const svg = drawn.cloneNode(true) as SVGSVGElement; // OSMD garde le sien pour le dessin suivant
    svg.setAttribute('viewBox', [x - MARGIN, y - MARGIN, width + 2 * MARGIN, height + 2 * MARGIN].join(' '));
    svg.setAttribute('width', String(width + 2 * MARGIN));
    svg.setAttribute('height', String(height + 2 * MARGIN));
    svg.removeAttribute('style');
    frame.replaceChildren(svg);
  }

  let queue = Promise.resolve();
  const observer = new IntersectionObserver(
    (changes) => {
      for (const { isIntersecting, target } of changes) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        // Un dessin manqué laisse la fiche avec son texte.
        queue = queue.then(() => draw(target as HTMLElement)).catch((error: unknown) => console.warn('Glossaire :', error));
      }
    },
    { rootMargin: '600px 0px' },
  );
  for (const frame of root.querySelectorAll('.sign-figure')) observer.observe(frame);
}
