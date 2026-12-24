import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

vi.mock('../src/audiosession.js', () => ({ holdAudio: () => () => {} }));
let awake = 0;
vi.mock('../src/keepawake.js', () => ({ keepAwake: () => { awake++; return () => { awake--; }; } }));

// The exercise timer, with the clock moved on by hand and a fake audio context.
let notes = 0, cut = 0, sound = false;
const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
const node = (over = {}) => ({ gain: param(), frequency: param(), connect: (x) => x, disconnect() { cut++; }, start() {}, stop() {}, ...over });
class FakeContext {
  state = 'running';
  destination = {};
  currentTime = 0;
  createGain() { return node(); }
  createOscillator() { return node({ start() { notes++; } }); }
  resume() { sound = true; return Promise.resolve(); }
  suspend() { sound = false; return Promise.resolve(); }
}
const MIN = 60000;
let exTimer, saved = {};
// The app's closed for a while. (Clearing the fake timers puts their clock back, too.)
const close = (ms) => { const then = Date.now() + ms; vi.clearAllTimers(); vi.setSystemTime(then); };
const pass = (ms) => vi.advanceTimersByTimeAsync(ms);

beforeAll(() => {
  globalThis.document ??= { addEventListener() {}, visibilityState: 'visible' };
  globalThis.AudioContext = FakeContext;
  globalThis.localStorage = { getItem: (k) => saved[k] ?? null, setItem: (k, v) => { saved[k] = v; } };
});
// (Loaded afresh, as when the app opens.)
async function open() {
  vi.resetModules();
  ({ exTimer } = await import('../src/extimer.js'));
  exTimer.restore();
}
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-10-06T12:00:00') });
  saved = {}; notes = 0; cut = 0; awake = 0;
  await open();
});
afterEach(() => { exTimer.stop(); vi.useRealTimers(); });

describe('an exercise’s timer', () => {
  it('counts down, then rings until it’s stopped, with the screen kept on', async () => {
    exTimer.start('a', 2);
    expect(awake).toBe(1);
    await pass(2 * MIN - 1000);
    expect(sound).toBe(true); // (kept on from the tap: the phone won't start it by itself)
    expect(exTimer.left()).toBe(1000);
    expect([exTimer.state.done, notes]).toEqual([false, 0]);
    await pass(1300);
    expect([exTimer.state.done, exTimer.ringing, exTimer.left()]).toEqual([true, true, 0]);
    expect(notes).toBeGreaterThan(30); // (over and over)
    exTimer.stop();
    expect([exTimer.state, exTimer.ringing, cut, awake, sound]).toEqual([null, false, 1, 0, false]);
  });
  it('left alone, stops ringing after a while, but still says it’s done', async () => {
    exTimer.start('a', 1);
    await pass(MIN + 31000);
    expect([exTimer.state.done, exTimer.ringing, awake]).toEqual([true, false, 0]);
  });
  it('pauses and carries on', async () => {
    exTimer.start('a', 5);
    await pass(MIN);
    expect(exTimer.busy).toBe(true);
    exTimer.pause();
    expect([awake, exTimer.busy]).toEqual([0, false]);
    await pass(10 * MIN);
    expect(exTimer.left()).toBe(4 * MIN);
    exTimer.resume();
    await pass(MIN);
    expect(exTimer.left()).toBe(3 * MIN);
  });
  it('more or less time while it’s going; once it’s done, on for a minute more', async () => {
    exTimer.start('a', 5);
    exTimer.add(-1);
    expect(exTimer.left()).toBe(4 * MIN);
    exTimer.add(-5); // (not past the end)
    expect(exTimer.left()).toBe(4 * MIN);
    exTimer.pause();
    exTimer.add(1);
    expect([exTimer.left(), exTimer.state.endAt]).toEqual([5 * MIN, null]);
    exTimer.resume();
    await pass(5 * MIN + 300);
    expect(exTimer.ringing).toBe(true);
    exTimer.add(1);
    expect([exTimer.state.done, exTimer.ringing, exTimer.left()]).toEqual([false, false, MIN]);
    await pass(MIN + 300);
    expect(exTimer.ringing).toBe(true);
  });
  it('goes by the clock, through the app being closed', async () => {
    exTimer.start('a', 5);
    close(2 * MIN);
    await open();
    expect(exTimer.left()).toBe(3 * MIN);
    // Closed until after it ended: it says so, without ringing.
    close(10 * MIN);
    await open();
    expect([exTimer.state.done, exTimer.ringing, notes]).toEqual([true, false, 0]);
    expect(Date.now() - exTimer.state.endAt).toBe(7 * MIN);
    close(24 * 60 * MIN);
    await open();
    expect(exTimer.state).toBeNull(); // (not the next day)
    // Ended just after midnight, it's still said.
    vi.setSystemTime(new Date('2026-10-07T23:50:00'));
    exTimer.start('a', 20);
    close(30 * MIN);
    await open();
    expect(exTimer.state?.done).toBe(true);
  });
  it('takes its time from the exercise, or as changed for today', async () => {
    const t = { id: 'a', type: 'exercise', timer: 10 };
    expect(exTimer.minutes(t)).toBe(10);
    exTimer.setMinutes('a', 7);
    await open();
    expect(exTimer.minutes(t)).toBe(7);
    expect(exTimer.minutes({ id: 'b', type: 'exercise' })).toBeNull();
    vi.setSystemTime(new Date('2026-10-07T12:00:00'));
    expect(exTimer.minutes(t)).toBe(10); // (tomorrow, its own again)
  });
  it('starts without what was kept, if that can’t be read', async () => {
    for (const bad of ['{', '{"timer":{"itemId":3}}', '{"timer":{"itemId":"a","ms":"x","left":1,"endAt":1}}']) {
      saved = { 'woodshed.timer': bad };
      await open();
      expect(exTimer.state).toBeNull();
    }
  });
});
