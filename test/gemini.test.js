import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { heardFrom, resampled, transcribe, RATE } from '../src/gemini.js';
import { within } from '../src/util.js';
import { setState } from './helpers.js';

vi.mock('../src/assistant/key.js', () => ({ getListenKey: async () => 'key', hasListenKey: () => true }));

const tone = (hz, rate, secs = 0.5, level = 0.5) => Float32Array.from({ length: rate * secs }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate));
const loudness = (x) => Math.sqrt(x.slice(400, -400).reduce((a, v) => a + v * v, 0) / (x.length - 800));

describe('sound for Gemini', () => {
  it.each([48000, 44100, 24000, 16000])('from a mic at %i Hz: as long, as loud, and the same note', (rate) => {
    const x = resampled(tone(440, rate), rate);
    expect(Math.abs(x.length - RATE / 2)).toBeLessThan(2);
    expect(loudness(x)).toBeCloseTo(0.5 / Math.SQRT2, 2);
    let ups = 0;
    for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) ups++;
    expect(Math.abs(ups - 220)).toBeLessThan(2);
  });
  it('what’s too high for it is left out, not turned into something else', () => {
    expect(loudness(resampled(tone(11000, 48000), 48000))).toBeLessThan(0.01);
  });
  it('quiet speech is turned up; silence isn’t sent', () => {
    expect(Math.max(...heardFrom(tone(300, 48000, 0.5, 0.05), 48000))).toBeCloseTo(0.9, 1);
    expect(heardFrom(tone(300, 48000, 0.5, 0.002), 48000)).toBe(null);
  });
});

describe('waiting for Google', () => {
  beforeEach(() => { setState([]); vi.useFakeTimers(); vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} }); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const fate = (p) => { const r = {}; p.then((x) => { r.ok = x; }, (err) => { r.err = err; }); return r; };
  it('never for good: not for an answer that doesn’t start, nor for one that starts and stops', async () => {
    for (const res of [new Promise(() => {}), Promise.resolve({ status: 200, text: () => new Promise(() => {}) })]) {
      vi.stubGlobal('fetch', () => res);
      const r = fate(transcribe(new Float32Array(RATE)));
      await vi.advanceTimersByTimeAsync(19000);
      expect(r).toEqual({});
      await vi.advanceTimersByTimeAsync(3000);
      expect(r.err).toMatchObject({ message: 'Google took too long to answer', again: true });
    }
  });
  it('longer for a long one', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const r = fate(transcribe(new Float32Array(RATE * 60)));
    await vi.advanceTimersByTimeAsync(40000);
    expect(r).toEqual({});
  });
  it('within: what it comes to, if it’s in time', async () => {
    await expect(within(100, Promise.resolve(3))).resolves.toBe(3);
    await expect(within(100, Promise.reject(new Error('no')))).rejects.toThrow('no');
  });
});
