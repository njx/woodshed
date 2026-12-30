import { describe, it, expect } from 'vitest';
import { detectPitch, noteOf, concertName, writtenName, writtenNote, PitchTrace, NoteTimer, PitchStats, LevelStats, shapeOf, dbOf } from '../src/pitch.js';

const SR = 48000;
const N = 2048;

function tone(hz, { harmonics = [1], noise = 0, amp = 0.3 } = {}) {
  const buf = new Float32Array(N);
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < N; i++) {
    let v = 0;
    harmonics.forEach((h, k) => { v += h * Math.sin((2 * Math.PI * hz * (k + 1) * i) / SR); });
    buf[i] = amp * v + noise * rand();
  }
  return buf;
}
const cents = (a, b) => 1200 * Math.log2(a / b);

describe('pitch detection', () => {
  it('finds a pure tone to within a cent', () => {
    for (const hz of [110, 233.08, 440, 987.77]) {
      expect(Math.abs(cents(detectPitch(tone(hz), SR).hz, hz))).toBeLessThan(1);
    }
  });

  it('finds the fundamental of a sax-like tone with strong overtones', () => {
    // Weak fundamental, loud 2nd and 3rd harmonics: the loudest frequency is not the note.
    const hz = 146.83; // concert D3
    const r = detectPitch(tone(hz, { harmonics: [0.4, 1, 0.8, 0.5, 0.3, 0.2] }), SR);
    expect(Math.abs(cents(r.hz, hz))).toBeLessThan(2);
  });

  it('copes with some background noise', () => {
    const hz = 220;
    const r = detectPitch(tone(hz, { harmonics: [1, 0.5, 0.3], noise: 0.05 }), SR);
    expect(Math.abs(cents(r.hz, hz))).toBeLessThan(3);
  });

  it('finds the low end of a tenor (concert A♭2)', () => {
    const hz = 103.83;
    expect(Math.abs(cents(detectPitch(tone(hz, { harmonics: [0.5, 1, 0.6] }), SR).hz, hz))).toBeLessThan(2);
  });

  it('reports nothing for silence or noise', () => {
    expect(detectPitch(new Float32Array(N), SR)).toBe(null);
    expect(detectPitch(tone(440, { harmonics: [0], noise: 0.3 }), SR)).toBe(null);
  });
});

describe('notes', () => {
  it('names the nearest note and the cents off', () => {
    expect(noteOf(440)).toEqual({ midi: 69, cents: 0 });
    const sharp = noteOf(440 * 2 ** (10 / 1200));
    expect(sharp.midi).toBe(69);
    expect(sharp.cents).toBeCloseTo(10, 5);
    expect(noteOf(442, 442).cents).toBeCloseTo(0, 5); // A = 442
    expect(noteOf(233.08).midi).toBe(58);
  });

  it('names notes for each transposition', () => {
    expect(concertName(58)).toBe('B♭3');
    expect(concertName(60)).toBe('C4');
    expect(writtenName(58, 'tenor')).toBe('C'); // concert B♭ is a written C on tenor
    expect(writtenName(58, 'alto')).toBe('G');
    expect(writtenName(58, 'horn')).toBe('F');
    expect(writtenName(58, 'c')).toBe('B♭');
  });

  it('names notes with the written octave for each instrument', () => {
    expect(writtenNote(58, 'c')).toBe('B♭3');
    expect(writtenNote(58, 'tenor')).toBe('C5'); // a tenor reads a 9th above
    expect(writtenNote(58, 'soprano')).toBe('C4'); // a soprano, a step above
    expect(writtenNote(58, 'trumpet')).toBe('C4');
    expect(writtenNote(58, 'alto')).toBe('G4'); // a major 6th
    expect(writtenNote(58, 'bari')).toBe('G5'); // an octave and a 6th
    expect(writtenNote(58, 'horn')).toBe('F4');
    expect(writtenName(58, 'tenor')).toBe('C');
  });
});

describe('the pitch trace', () => {
  const A = { midi: 69, cents: 0 };
  it('moves on only while a note sounds: in a silence it stops, then leaves a small gap', () => {
    const tr = new PitchTrace();
    for (let t = 0; t <= 1000; t += 30) tr.add(t, A); // a second of a note
    const sounded = tr.now;
    expect(sounded).toBeGreaterThan(950);
    for (let t = 1030; t <= 4000; t += 30) tr.add(t, null); // three seconds of silence
    expect(tr.now).toBe(sounded); // (stopped)
    expect(tr.points.at(-1)).toMatchObject({ cents: null }); // (the line breaks there, once)
    expect(tr.points.filter((p) => p.cents == null)).toHaveLength(1);
    tr.add(4030, A);
    expect(tr.now - sounded).toBeGreaterThan(PitchTrace.GAP_MS - 1);
    expect(tr.now - sounded).toBeLessThan(PitchTrace.GAP_MS + 100);
  });
  it('a moment’s dropout in a long note breaks the line but leaves no gap', () => {
    const tr = new PitchTrace();
    for (let t = 0; t <= 600; t += 30) tr.add(t, A);
    tr.add(630, null);
    tr.add(660, A);
    expect(tr.now).toBeLessThan(700);
  });
  it('keeps the last few seconds of sounding', () => {
    const tr = new PitchTrace(2);
    for (let t = 0; t <= 5000; t += 30) tr.add(t, A);
    expect(tr.now - tr.points[0].t).toBeLessThanOrEqual(2000);
  });
});

describe('the note-length timer', () => {
  const A = { midi: 69 }, B = { midi: 71 }, A5 = { midi: 81 };
  const play = (tm, from, to, r, step = 30) => { for (let t = from; t <= to; t += step) tm.add(t, r); };
  it('counts while a note sounds, then keeps its length (without the silence after) until the next', () => {
    const tm = new NoteTimer();
    expect(tm.length).toBeNull();
    play(tm, 0, 600, A);
    expect(tm.length).toEqual({ midi: 69, ms: 600, sounding: true, steady: null });
    play(tm, 630, 3000, null); // a long silence
    expect(tm.length).toEqual({ midi: 69, ms: 600, sounding: false, steady: null });
    play(tm, 3030, 3150, B); // the next note, once it's clearly there
    expect(tm.length).toEqual({ midi: 71, ms: 120, sounding: true, steady: null });
  });
  it('a dropout shorter than a pause is part of the note; a pause starts a new count', () => {
    const tm = new NoteTimer();
    play(tm, 0, 600, A);
    play(tm, 630, 780, null); // (heard again within a pause: 630 to 840)
    play(tm, 840, 1200, A);
    expect(tm.length).toEqual({ midi: 69, ms: 1200, sounding: true, steady: null });
    play(tm, 1230, 1230 + PitchTrace.PAUSE_MS + 30, null);
    expect(tm.length).toEqual({ midi: 69, ms: 1200, sounding: false, steady: null });
    play(tm, 1600, 2050, A); // the same note again: a new one
    expect(tm.length).toEqual({ midi: 69, ms: 450, sounding: true, steady: null });
  });
  it('a change of note starts a new count', () => {
    const tm = new NoteTimer();
    play(tm, 0, 900, A);
    play(tm, 930, 1500, B);
    expect(tm.length).toEqual({ midi: 71, ms: 570, sounding: true, steady: null });
    play(tm, 1530, 2000, null);
    expect(tm.length).toEqual({ midi: 71, ms: 570, sounding: false, steady: null });
  });
  it('a glitch (another note for a moment) doesn’t split a note, or start one in a silence', () => {
    const tm = new NoteTimer();
    play(tm, 0, 600, A);
    play(tm, 630, 690, A5); // an octave jump, for a few readings
    play(tm, 720, 1200, A);
    expect(tm.length).toEqual({ midi: 69, ms: 1200, sounding: true, steady: null });
    play(tm, 1230, 1260, B); // at the end of the note
    play(tm, 1290, 2000, null);
    expect(tm.length).toEqual({ midi: 69, ms: 1200, sounding: false, steady: null });
    tm.add(2030, B); // a stray reading in the silence
    play(tm, 2060, 3000, null);
    expect(tm.length).toEqual({ midi: 69, ms: 1200, sounding: false, steady: null });
  });
  it('goes by real time: a stall in the readings still counts', () => {
    const tm = new NoteTimer();
    play(tm, 0, 300, A);
    tm.add(1300, A); // nothing for a second (the page busy), still the note
    expect(tm.length.ms).toBe(1300);
  });
  it('tells of each note as it ends (not glitches), and when it’s ended early', () => {
    const ends = [];
    const tm = new NoteTimer((n) => ends.push(n));
    play(tm, 0, 600, A);
    play(tm, 630, 690, A5); // a glitch
    play(tm, 720, 900, A);
    play(tm, 930, 1500, B); // a change of note
    play(tm, 1530, 2000, null); // a pause
    play(tm, 2030, 2600, A);
    expect(ends).toEqual([{ midi: 69, ms: 900, steady: null }, { midi: 71, ms: 570, steady: null }]);
    tm.end(); // (the tuner stopping mid-note)
    tm.end();
    expect(ends.at(-1)).toEqual({ midi: 69, ms: 570, steady: null });
    expect(ends).toHaveLength(3);
  });
  it('clears', () => {
    const tm = new NoteTimer();
    play(tm, 0, 600, A);
    tm.clear();
    expect(tm.length).toBeNull();
  });
});

describe('how steady a note is', () => {
  const stats = (cents, secs = 4) => { const p = new PitchStats(); for (let t = 0; t <= secs * 1000; t += 30) p.add(t, cents(t / 1000)); return p.steadiness; };
  it('dead on: 100', () => {
    expect(stats(() => 0)).toEqual({ avg: 0, drift: 0, wobble: 0, score: 100 });
  });
  it('sharp all through: its average, no drift or wobble, 2 points off for each cent', () => {
    expect(stats(() => 8)).toEqual({ avg: 8, drift: 0, wobble: 0, score: 84 });
  });
  it('sagging as the breath runs out: the drift, start to end', () => {
    const s = stats((t) => (-25 * t) / 4);
    expect(s.drift).toBeCloseTo(-25, 0);
    expect(s.avg).toBeCloseTo(-12.5, 0);
    expect(s.wobble).toBeLessThan(0.5);
    expect(s.score).toBe(71); // (root-mean-square 25/√3 cents off)
  });
  it('wavering around the note: wobble, not drift', () => {
    const s = stats((t) => 6 * Math.sin(2 * Math.PI * 5 * t)); // a 5 Hz vibrato, ±6 cents
    expect(Math.abs(s.avg)).toBeLessThan(0.5);
    expect(Math.abs(s.drift)).toBeLessThan(1);
    expect(s.wobble).toBeCloseTo(6 / Math.SQRT2, 0);
    expect(s.score).toBe(92);
  });
  it('needs a few readings', () => {
    const p = new PitchStats();
    p.add(0, 5); p.add(30, 5);
    expect(p.steadiness).toBeNull();
  });
  it('the timer keeps it for each note, from its own readings only', () => {
    const ends = [];
    const tm = new NoteTimer((n) => ends.push(n));
    for (let t = 0; t <= 2000; t += 30) tm.add(t, { midi: 58, cents: t === 990 ? 40 : 8 });
    for (let t = 2010; t <= 2070; t += 30) tm.add(t, { midi: 70, cents: -45 }); // a glitch
    for (let t = 2100; t <= 3000; t += 30) tm.add(t, { midi: 58, cents: 8 });
    expect(tm.length.steady.avg).toBeCloseTo(8.4, 0);
    for (let t = 3030; t <= 3600; t += 30) tm.add(t, null);
    expect(ends[0].steady.score).toBeGreaterThanOrEqual(82);
    expect(ends[0].steady.score).toBeLessThanOrEqual(84);
  });
});

describe('how loud a note is', () => {
  // 4 seconds, a reading every 30 ms; the attack and release much quieter.
  const note = (db) => { const s = new LevelStats(); for (let ms = 0; ms <= 4000; ms += 30) s.add(ms, ms < 150 || ms > 3850 ? -60 : db(ms / 4000)); return s.loudness; };
  it('even: its level, without the attack and the release', () => {
    const l = note(() => -20);
    expect(l).toMatchObject({ avg: -20, spread: 0 });
    expect(l.curve).toEqual(Array(8).fill(0));
    expect(shapeOf(l)).toEqual({ shape: 'even', text: 'even' });
    expect(note((x) => -20 + Math.sin(x * 60)).spread).toBeCloseTo(0.7, 1);
  });
  it('tells a crescendo, a decrescendo, a swell and a dip', () => {
    expect(shapeOf(note((x) => -30 + 16 * x))).toMatchObject({ shape: 'cresc', text: expect.stringMatching(/^cresc, \+1[2-5] dB$/) });
    expect(shapeOf(note((x) => -14 - 16 * x))).toMatchObject({ shape: 'decresc', text: expect.stringMatching(/^decresc, −1[2-5] dB$/) });
    expect(shapeOf(note((x) => -30 + 32 * Math.min(x, 1 - x)))).toMatchObject({ shape: 'swell', text: expect.stringMatching(/^swell, \+1\d dB then −1\d dB$/) });
    expect(shapeOf(note((x) => -14 - 32 * Math.min(x, 1 - x))).shape).toBe('dip');
  });
  it('needs a long enough note, and is measured from the sound', () => {
    const s = new LevelStats(); for (let ms = 0; ms < 450; ms += 30) s.add(ms, -20);
    expect(s.loudness).toBe(null);
    expect(new LevelStats().loudness).toBe(null);
    // A stall partway through isn't the end of it.
    const stalled = new LevelStats(); for (let ms = 0; ms <= 3000; ms += 30) if (ms < 900 || ms > 1500) stalled.add(ms, -20);
    expect(stalled.loudness).toMatchObject({ avg: -20, curve: Array(8).fill(0) });
    expect(dbOf(0.1)).toBeCloseTo(-20);
  });
  it('the timer keeps it with each note', () => {
    const ended = [], timer = new NoteTimer((n) => ended.push(n));
    for (let ms = 0; ms <= 3000; ms += 30) timer.add(ms, { midi: 58, cents: 0, db: -18 });
    timer.end();
    expect(ended[0].loud).toMatchObject({ avg: -18, spread: 0 });
  });
});
