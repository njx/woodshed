import { describe, it, expect } from 'vitest';
import { TurnTaker } from '../src/turns.js';

// Plays it stretches of [seconds, dB, note]: what it says at the end of them (or as soon as it's over), and when.
function hear(stretches, every = 30) {
  const turn = new TurnTaker();
  let t = 1000, what = 'wait';
  for (const [secs, db, midi = null] of stretches) {
    for (let i = 0; i < (secs * 1000) / every; i++, t += every) {
      what = turn.add(t, db + Math.sin(t) * 1.5, midi);
      if (!['wait', 'talking'].includes(what)) return { what, at: (t - 1000) / 1000, from: turn.from };
    }
  }
  return { what, at: (t - 1000) / 1000, from: turn.from };
}
const ROOM = -65;

describe('whose turn it is to talk', () => {
  it('done, a moment after they stop; it knows when they started', () => {
    const r = hear([[2, ROOM], [3, -30], [3, ROOM]]);
    expect(r.what).toBe('done');
    expect(r.at).toBeGreaterThan(6.7); expect(r.at).toBeLessThan(7.2);
    expect(Math.abs(r.from - 2000)).toBeLessThan(60);
  });
  it('a pause for thought isn’t the end', () => {
    expect(hear([[1, ROOM], [1, -30], [1.6, ROOM], [1, -30], [0.5, ROOM]]).what).toBe('talking');
    // Telling it something longer, they get longer to think.
    expect(hear([[1, ROOM], [14, -30], [2.5, ROOM], [1, -30]]).what).toBe('talking');
    expect(hear([[1, ROOM], [14, -30], [3.2, ROOM]]).what).toBe('done');
  });
  it('the end of a sentence said quietly is still talking', () => {
    expect(hear([[1, -50], [2, -30], [3, -43], [1, -50]]).what).toBe('talking');
  });
  it('speech comes and goes: words with gaps between', () => {
    expect(hear([[1, ROOM], ...Array(8).fill([[0.2, -32], [0.12, -58]]).flat(), [2.5, ROOM]]).what).toBe('done');
  });
  it('a click, a cough, or the beep as it starts isn’t speech', () => {
    expect(hear([[0.2, -20], [1, ROOM], [0.05, -20], [2, ROOM], [0.2, -25], [3, ROOM]])).toMatchObject({ what: 'wait', from: null });
  });
  it('a note held is someone playing', () => {
    const r = hear([[1, ROOM], [3, -20, 58]]);
    expect(r.what).toBe('playing');
    expect(r.at).toBeLessThan(2.6);
    expect(hear([[1, ROOM], [1.1, -25, 50], [0.3, -25]]).what).toBe('talking'); // (an “ummm”)
    // Something said, then a note: what was said is sent.
    expect(hear([[1, ROOM], ...[50, 52, 49, 51].map((m) => [0.4, -30, m]), [0.3, ROOM], [3, -20, 58]]).what).toBe('done');
    // (Speech has pitch too, but it moves.)
    expect(hear([[1, ROOM], ...[50, 52, 49, 51, 48, 50].map((m) => [0.5, -30, m])]).what).toBe('talking');
  });
  it('nothing said for a while: it gives up', () => {
    const r = hear([[40, ROOM]]);
    expect(r).toMatchObject({ what: 'idle', from: null });
    expect(r.at).toBeCloseTo(25, 0);
  });
  it('works in a noisy room, and on a slow phone', () => {
    expect(hear([[2, -42], [2, -25], [3, -42]]).what).toBe('done');
    expect(hear([[2, ROOM], [2, -45], [2.5, ROOM]], 110).what).toBe('done');
    expect(hear([[3, ROOM], [20, -50]]).what).not.toBe('done'); // (a fan coming on goes on, so isn't a turn ended)
  });
});
