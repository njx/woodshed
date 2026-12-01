import { TRANSPOSITIONS } from './constants.js';
import { MAJOR, MINOR, sigCount } from './keys.js';
import { parseChord, chordFamily, type FamilyChord } from './chords.js';
import type { Exercise, Key, Transposition } from './types.js';

// Notation for exercises is ABC (abcnotation.com) with an eighth note as the unit (L:1/8),
// written as if in C. To show it in another key it's shifted up 0–11 semitones, so a pattern
// written around middle C stays in a comfortable range.

export const DURATIONS = {
  whole: { label: 'Whole', units: 8 },
  half: { label: 'Half', units: 4 },
  quarter: { label: 'Quarter', units: 2 },
  eighth: { label: 'Eighth', units: 1 },
  sixteenth: { label: 'Sixteenth', units: 0.5 },
};
export type Duration = keyof typeof DURATIONS;

// Length suffix for a number of eighth-note units: 1 → '', 2 → '2', 0.5 → '/', 1.5 → '3/2'.
export function lengthSuffix(units: number): string {
  if (units === 1) return '';
  if (Number.isInteger(units)) return String(units);
  if (units === 0.5) return '/';
  for (const den of [2, 4, 8]) {
    const num = units * den;
    if (Number.isInteger(num)) return `${num}/${den}`;
  }
  return '';
}

export function unitsFor(duration: Duration, dotted = false): number {
  return DURATIONS[duration].units * (dotted ? 1.5 : 1);
}

// One note: letter A–G, accidental '' | '^' (sharp) | '_' (flat) | '=' (natural),
// octave 4 = the octave from middle C up.
export function noteToken({ letter, accidental = '', octave = 4, duration = 'eighth', dotted = false }:
  { letter: string; accidental?: string; octave?: number; duration?: Duration; dotted?: boolean }): string {
  return `${accidental}${noteName(letter, octave)}${lengthSuffix(unitsFor(duration, dotted))}`;
}

// ---------- Notes near the one before ----------
const LETTERS = 'CDEFGAB';
const noteName = (letter: string, octave: number) => {
  let name = octave >= 5 ? letter.toLowerCase() : letter.toUpperCase();
  if (octave > 5) name += "'".repeat(octave - 5);
  if (octave < 4) name += ','.repeat(4 - octave);
  return name;
};
const octaveOf = (letter: string, marks: string) => (letter === letter.toLowerCase() ? 5 + (marks.match(/'/g) || []).length : 4 - (marks.match(/,/g) || []).length);

// The last note in `text` (e.g. the notation before the cursor), skipping chord symbols and
// decorations: { index, length (of the letter and octave marks), letter, octave }, or null.
export function lastNote(text: string): { index: number; length: number; letter: string; octave: number } | null {
  const plain = String(text).replace(/"[^"]*"|![^!]*!|\[[A-Za-z]:[^\]]*\]/g, (m) => ' '.repeat(m.length));
  let found = null;
  for (const m of plain.matchAll(/([A-Ga-g])([,']*)/g)) found = m;
  if (!found) return null;
  return { index: found.index, length: found[0].length, letter: found[1].toUpperCase(), octave: octaveOf(found[1], found[2]) };
}

// The octave for `letter` that puts it nearest the note before (`prev`, from lastNote): C after B
// goes up, B after C goes down. Without one, octave 4.
export function nearestOctave(letter: string, prev: { letter: string; octave: number } | null): number {
  if (!prev) return 4;
  const from = prev.octave * 7 + LETTERS.indexOf(prev.letter);
  let best = 4;
  for (let o = 2; o <= 6; o++) if (Math.abs(o * 7 + LETTERS.indexOf(letter) - from) < Math.abs(best * 7 + LETTERS.indexOf(letter) - from)) best = o;
  return best;
}

// `text` with its last note moved an octave up (d = 1) or down (-1), if there's room; and how
// many characters longer it got. (For moving the note before the cursor.)
export function moveLastNote(text: string, d: number): { text: string; delta: number; octave: number } | null {
  const n = lastNote(text);
  if (!n) return null;
  const octave = Math.max(2, Math.min(6, n.octave + d));
  if (octave === n.octave) return null;
  const name = noteName(n.letter, octave);
  return { text: text.slice(0, n.index) + name + text.slice(n.index + n.length), delta: name.length - n.length, octave };
}

export function restToken(duration: Duration = 'eighth', dotted = false): string {
  return `z${lengthSuffix(unitsFor(duration, dotted))}`;
}

// Lays notation out a bar per line (easier to read on a phone), except that bars with only a note
// or two, not counting rests (a pickup, or a last note on the 1), stay on the line next to them,
// and a line holds at most 4 bars. Existing line breaks are kept. Repeat signs stay together: "|:" starts a bar;
// ":|", "||" and "|]" end one.
const BAR_END = /(\|\]|\|\||:\||\|)(?![:\]|])/g;
const notesIn = (bar: string) => (bar.replace(/"[^"]*"|![^!]*!|\[[A-Za-z]:[^\]]*\]/g, '').match(/[A-Ga-g]/g) || []).length;

// perLine: how many bars with several notes go on a line (1 on a phone held upright; more when
// there's room, as in full screen).
export function barPerLine(body: string, perLine = 1): string {
  return body.split('\n').map((line) => {
    const bars: string[] = [];
    let last = 0;
    for (const m of line.matchAll(BAR_END)) {
      bars.push(line.slice(last, m.index + m[0].length).trim());
      last = m.index + m[0].length;
    }
    if (line.slice(last).trim()) bars.push(line.slice(last).trim());
    const lines: { bars: string[]; full: number }[] = [];
    let cur: { bars: string[]; full: number } | null = null;
    for (const bar of bars) {
      const full = notesIn(bar) > 2;
      if (!cur || (full && cur.full >= perLine) || cur.bars.length >= 4 * perLine) lines.push((cur = { bars: [], full: 0 }));
      cur.bars.push(bar);
      if (full) cur.full++;
    }
    return lines.map((l) => l.bars.join(' ')).join('\n');
  }).join('\n');
}

// key: the key it's written in (0–11 major, 12–23 minor), for the key signature.
export function buildAbc(body: string, { meter = '4/4', tempo = 100, key = 0 } = {}): string {
  return ['X:1', `M:${meter}`, 'L:1/8', `Q:1/4=${tempo}`, `K:${abcKeyLine(key)}`, body.trim() || 'z8|'].join('\n');
}

// The K: line for notation written in `key`. Drawn in another key (visualTranspose), abcjs picks
// the new key's spelling from its own tables, which spell some keys differently from the app (F♯
// for G♭; G♯m and D♯m for A♭m and E♭m), so notes and chord symbols came out in sharps in a flat
// key. Its table for the other modes agrees with ours everywhere, so the key is written as one of
// them, with the same signature: a major key as the mixolydian a 5th up (C = G mixolydian), a
// minor one as the dorian a 4th up (Cm = F dorian).
const MODE_ROOT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']; // (abcjs's names)
export function abcKeyLine(key: Key): string {
  return key >= 12 ? `${MODE_ROOT[(key + 5) % 12]}Dor` : `${MODE_ROOT[(key + 7) % 12]}Mix`;
}

// ---------- The key a written exercise is in ----------
// A written exercise (a lick, a riff) is written in a key of your choosing (`home`: 0–11 major,
// 12–23 minor; C if not set), as you read it on your instrument; it's transposed from there.
// (Generated notation — scales, arpeggios, progressions — is always in C.)
export const homeKey = (t: Exercise | null | undefined): Key => (t?.vary || t?.fromTune ? 0 : t?.home ?? 0);
// As ABC writes it (Bb, F#m): the key's name (keys.ts).
export const abcKey = (k: Key): string => (k >= 12 ? MINOR[k % 12] : MAJOR[k % 12]).replace('♭', 'b').replace('♯', '#');
// For showing: B♭, F♯m.
export const homeName = (k: Key): string => abcKey(k).replace('b', '♭').replace('#', '♯');
// Semitones to shift an exercise written in `home` so it shows in concert key `root`.
export const homeShift = (root: number, home: Key, view: Transposition = 'c'): number => (((writtenShift(root, view) - (home % 12)) % 12) + 12) % 12;

// Sharps (+) or flats (−) in a key's signature, and what it does to each letter.
function signature(k: Key): Record<string, number> {
  const n = sigCount(k);
  const out: Record<string, number> = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  for (const l of [...(n > 0 ? 'FCGDAEB' : 'BEADGCF')].slice(0, Math.abs(n))) out[l] = Math.sign(n);
  return out;
}
const ACC: Record<string, number> = { '^^': 2, '^': 1, '=': 0, _: -1, __: -2 };
const accText = (a: number) => ({ 2: '^^', 1: '^', 0: '=', '-1': '_', '-2': '__' } as Record<number, string>)[a];

// The same notes under another key signature: accidentals added or dropped so every note keeps
// its pitch (an accidental lasts to the end of its bar, as in ABC). Chord symbols are untouched.
export function rekey(body: string, from: Key, to: Key): string {
  const [a, b] = [signature(from), signature(to)];
  if (Object.keys(a).every((l) => a[l] === b[l])) return body;
  let oldBar: Record<string, number> = {}, newBar: Record<string, number> = {};
  return String(body).replace(/"[^"]*"|![^!]*!|\||(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)/g, (m: string, acc: string | undefined, letter: string | undefined, oct: string) => {
    if (m === '|') { oldBar = {}; newBar = {}; return m; }
    if (!letter) return m;
    const id = letter + oct;
    const L = letter.toUpperCase();
    let pitch: number;
    if (acc) { pitch = ACC[acc]; oldBar[id] = pitch; } else pitch = oldBar[id] ?? a[L];
    if (pitch === (newBar[id] ?? b[L])) return letter + oct;
    newBar[id] = pitch;
    return accText(pitch) + letter + oct;
  });
}

// Semitones to shift notation written in C so it shows in concert key `root`, written for an
// instrument (e.g. concert E♭ on a B♭ instrument is written in F: shift up 5).
export function writtenShift(root: number, view: Transposition = 'c'): number {
  return (root + TRANSPOSITIONS[view].offset) % 12;
}

// What the shifted notation actually sounds like on that instrument, relative to the written
// notes: B♭ instruments sound a step lower, E♭ ones a sixth lower, F ones a fifth lower.
export function soundingShift(view: Transposition = 'c'): number {
  return -TRANSPOSITIONS[view].offset;
}

// ---------- The chords in notation, with how long each lasts ----------
// Notation (L:1/8) read as its chord symbols and the lengths of its notes and rests, in eighths.
// (Inline fields like [K:Bb] and decorations are skipped; notes sounded together, [DFA]2, count
// once; a triplet's notes are 2/3 as long.)
function* notesOf(body: string): Generator<{ chord: string } | { len: number }> {
  let triplet = 0;
  const re = /"([^"]*)"|![^!]*!|\{[^}]*\}|\[[A-Za-z]:[^\]]*\]|\((\d)|(?:\[[^\]]*\]|[_^=]*[A-Ga-gzx][,']*)(\d*)(\/*)(\d*)/g;
  for (const m of String(body).matchAll(re)) {
    if (m[1] != null) { yield { chord: m[1] }; continue; }
    if (m[2]) { triplet = Number(m[2]); continue; }
    if (m[0].startsWith('!') || m[0].startsWith('{') || /^\[[A-Za-z]:/.test(m[0])) continue;
    let len = m[3] ? Number(m[3]) : 1;
    if (m[4]) len /= m[5] ? Number(m[5]) : 2 ** m[4].length;
    if (triplet > 0) { len *= 2 / 3; triplet--; }
    yield { len };
  }
}

// Notation without its pickup (notes before the first bar line that don't fill a bar), for
// timing its chords: the walking bass goes in whole bars. A chord symbol on the pickup goes on to
// bar 1, if that starts without one.
export function withoutPickup(body: string, meter = '4/4'): string {
  const i = body.indexOf('|');
  if (i < 0) return body;
  const [num, den] = String(meter).split('/').map(Number);
  const first = [...notesOf(body.slice(0, i))];
  const len = first.reduce((n, x) => n + ('len' in x ? x.len : 0), 0);
  if (!len || len >= (num || 4) * (8 / (den || 4))) return body;
  const rest = body.slice(i + 1).replace(/^:/, ''); // (a repeat sign)
  const chord = first.flatMap((x) => ('chord' in x && parseChord(x.chord) ? [x.chord] : [])).at(-1);
  const opens = [...notesOf(rest)].find((x) => 'len' in x || parseChord(x.chord));
  return chord && !(opens && 'chord' in opens) ? `"${chord}"${rest}` : rest;
}

// The chord symbols in notation (L:1/8) with their length in beats (quarter notes, or the
// meter's beat), from the notes and rests under each up to the next symbol: [{ root, q, family,
// beats }], a chord repeated in a row counted once. Notes before the first symbol go to it; a
// pickup is left out (see withoutPickup).
export function chordTimes(body: string, meter = '4/4'): (FamilyChord & { beats: number })[] {
  const [, den] = String(meter).split('/').map(Number);
  const perBeat = den === 8 ? 1 : 2; // eighths a beat
  const out: (FamilyChord & { beats: number })[] = [];
  let pending = 0; // eighths before the first chord symbol
  for (const x of notesOf(withoutPickup(String(body), meter))) {
    if ('chord' in x) {
      const c = parseChord(x.chord);
      if (!c) continue;
      const prev = out.at(-1);
      const family = chordFamily(c.q);
      if (prev && prev.root === c.root && prev.family === family) continue;
      out.push({ root: c.root, q: c.q, family, beats: 0 });
    } else if (out.length) out.at(-1)!.beats += x.len / perBeat;
    else pending += x.len / perBeat;
  }
  if (out.length) out[0].beats += pending;
  return out.filter((c) => c.beats > 0);
}
