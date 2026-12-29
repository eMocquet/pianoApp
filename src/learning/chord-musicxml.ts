import type { Chord, SpelledNote } from './chords';

const STEPS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const ACCIDENTALS: Record<number, string> = {
  [-2]: 'flat-flat',
  [-1]: 'flat',
  0: 'natural',
  1: 'sharp',
  2: 'double-sharp',
};

function noteXml(note: SpelledNote, inChord: boolean): string {
  const alter = note.alter ? `<alter>${note.alter}</alter>` : '';
  const accidental = note.alter ? `<accidental>${ACCIDENTALS[note.alter]}</accidental>` : '';
  return (
    `<note>${inChord ? '<chord/>' : ''}<pitch><step>${STEPS[note.letter]}</step>${alter}<octave>${note.octave}</octave></pitch>` +
    `<duration>4</duration><voice>1</voice><type>whole</type>${accidental}</note>`
  );
}

/** Partition MusicXML d'une mesure : l'accord en ronde, position fondamentale, clé de sol, sans armure ni chiffrage visible. */
export function chordToMusicXml(chord: Chord): string {
  const notes = chord.notes.map((note, i) => noteXml(note, i > 0)).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time print-object="no"><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      ${notes}
      <barline location="right"><bar-style>none</bar-style></barline>
    </measure>
  </part>
</score-partwise>`;
}
