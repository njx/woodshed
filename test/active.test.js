import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store, normalize, migrate } from '../src/store.js';
import { active, activeNow, timeOn, timeOnEach } from '../src/active.js';
import { heartbeat, running, AWAY_MS } from '../src/practicetime.js';
import * as cmd from '../src/commands/index.js';
import { runTool, appSnapshot } from '../src/assistant/tools.js';
import { buildPlan } from '../src/plan.js';
import { tune, setState } from './helpers.js';

const MIN = 60000, DAY = '2026-10-06';
const pass = (min) => vi.advanceTimersByTime(min * MIN);
const pidOf = (id) => store.state.plan.items.find((i) => i.itemId === id).pid;
const start = (id) => cmd.exec(cmd.startItem, { item: id });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date(`${DAY}T12:00:00`));
  setState([tune({ id: 'a', name: 'Solar' }), tune({ id: 'b', name: 'Naima' }), tune({ id: 'c', name: 'Giant Steps', off: true })], { settings: { tunes: 2, exercises: 0 } });
  buildPlan();
});
afterEach(() => vi.useRealTimers());

describe('what’s being practiced now', () => {
  it('one thing at a time, each with its own time, and practice started with the first', () => {
    start('a');
    expect(running()).toBeTruthy();
    pass(10);
    start('b');
    pass(5);
    start('a');
    pass(2);
    expect([timeOn('a'), timeOn('b')]).toEqual([12 * MIN, 5 * MIN]);
    expect(activeNow().t.id).toBe('a');
    expect(() => start('a')).toThrow('already going');
    cmd.exec(cmd.stopItem, {});
    pass(30);
    expect(timeOnEach({ days: 7 }).map(({ t, ms }) => [t.id, ms / MIN])).toEqual([['a', 12], ['b', 5]]);
    expect(running()).toBeTruthy(); // (practice goes on)
    expect(() => cmd.exec(cmd.stopItem, {})).toThrow('Nothing’s been started');
  });
  it('a slip of the finger leaves no time', () => {
    start('a');
    vi.advanceTimersByTime(3000);
    start('b');
    expect(store.state.times).toHaveLength(1);
  });
  it('is over with its ✓, the end of practice, or its going from today’s set; not with another’s ✓', () => {
    start('a');
    cmd.exec(cmd.markPlayed, { item: 'b', entry: pidOf('b') });
    expect(active()).toBeTruthy();
    cmd.exec(cmd.markPlayed, { item: 'a', entry: pidOf('a') });
    expect(active()).toBe(null);
    start('a');
    cmd.exec(cmd.endPractice, {});
    expect(active()).toBe(null);
    const d = (start('c'), pass(3), cmd.exec(cmd.removeFromToday, { entry: pidOf('c') }));
    expect(active()).toBe(null);
    expect(timeOn('c')).toBe(3 * MIN);
    cmd.undo(d.undo);
    expect(timeOn('c')).toBe(3 * MIN);
    start('c');
    cmd.exec(cmd.deleteItem, { item: 'c' });
    expect([active(), timeOnEach({ days: 7 }).some((x) => x.t.id === 'c')]).toEqual([null, false]);
  });
  it('undoing something else leaves it going, its time as it is', () => {
    start('a');
    pass(1);
    const d = cmd.exec(cmd.updateItem, { item: 'b', notes: 'x' });
    pass(4);
    cmd.undo(d.undo);
    expect(activeNow().t.id).toBe('a');
    expect(timeOn('a')).toBe(5 * MIN);
    // (Or stopped, if it's stopped by itself since.)
    const e = cmd.exec(cmd.updateItem, { item: 'b', notes: 'y' });
    pass(AWAY_MS / MIN + 5);
    heartbeat();
    cmd.undo(e.undo);
    expect(active()).toBe(null);
  });
  it('the app away too long: it stopped when last seen, as practice did', () => {
    start('a');
    pass(10);
    heartbeat();
    pass(AWAY_MS / MIN + 5);
    expect(heartbeat()).toBe('stopped');
    expect(active()).toBe(null);
    expect(timeOn('a')).toBe(10 * MIN);
  });
  it('a time can be put right, but not while it’s going', () => {
    start('a');
    pass(50);
    expect(() => cmd.exec(cmd.setItemMinutes, { item: 'a', minutes: 10 })).toThrow('still going');
    cmd.exec(cmd.stopItem, {});
    const d = cmd.exec(cmd.setItemMinutes, { item: 'a', minutes: 10 });
    expect(timeOn('a')).toBe(10 * MIN);
    cmd.undo(d.undo);
    expect(timeOn('a')).toBe(50 * MIN);
    cmd.exec(cmd.setItemMinutes, { item: 'a', minutes: 0 });
    expect(store.state.times).toEqual([]);
  });
  it('the assistant knows, and can start and stop things', () => {
    expect(appSnapshot()).not.toContain('Practicing now');
    runTool('start_item', { item: 'c' });
    pass(7);
    expect(appSnapshot()).toContain('Practicing now: Giant Steps');
    expect(appSnapshot()).toContain('7 min today');
    expect(runTool('get_today', {}).items.find((i) => i.item_id === 'c')).toMatchObject({ going_now: true, minutes_today: 7 });
    expect(runTool('stop_item', {})).toMatchObject({ stopped: 'Giant Steps', minutes_today: 7 });
    expect(runTool('get_practice_stats', {}).minutes_on_each_last_7_days).toEqual({ 'Giant Steps': 7 });
  });
  it('comes through a save; what makes no sense is dropped; older data has none', () => {
    start('a');
    pass(3);
    heartbeat();
    const saved = structuredClone(store.state);
    expect(normalize(structuredClone(saved))).toMatchObject({ times: saved.times, active: saved.active });
    const bad = normalize({ ...structuredClone(saved), timing: null, times: [...saved.times, { ...saved.times[0], itemId: 'gone' }, { ...saved.times[0], end: 5 }, null] });
    expect(bad.times).toHaveLength(1);
    expect(bad.active).toBe(null); // (practice isn't on)
    expect(migrate({ ...structuredClone(saved), version: 19, times: undefined, active: undefined })).toMatchObject({ times: [], active: null });
  });
});
