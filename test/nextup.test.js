import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store, normalize } from '../src/store.js';
import { buildPlan, ensurePlan, itemStatus } from '../src/plan.js';
import { standings, wrapItems, beenAWhile } from '../src/nextup.js';
import { markPlayed, rate, deleteItem } from '../src/practice.js';
import { exec, undo } from '../src/commands/core.js';
import { setNext, setNextNote, updateItem, updateNote, swapInToday } from '../src/commands/index.js';
import { noteFromLastTime } from '../src/diary.js';
import { runTool, appSnapshot } from '../src/assistant/tools.js';
import { freezeToday, tune, setState, entry, TODAY } from './helpers.js';

beforeEach(() => freezeToday());
afterEach(() => vi.useRealTimers());

const day = (n) => new Date(Date.parse(`${TODAY}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10); // days from today
const filler = tune({ id: 'other', level: 1 });
// One tune with a log of days (each: days from today, and a rating), and what's said on them.
const withLog = (over, days, wraps = []) => {
  const t = tune({ id: 'a', level: 1, ...over });
  setState([t, filler], { log: days.map(([n, rating]) => entry('a', day(n), rating ? { rating } : {})) });
  store.state.wraps = wraps.map(([n, next]) => ({ date: day(n), next: { a: next } }));
  return store.state.items[0];
};
const now = (t) => { const { next, why } = standings()(t); return [next, why]; };
const label = (t) => standings({ beforeToday: true })(t).label;

describe('what’s filled in for next time', () => {
  it('a few days on something, then a rest', () => {
    expect(now(withLog({ level: 0 }, [[0]]))).toEqual(['again', 'New']);
    expect(now(withLog({}, [[0]]))).toEqual(['again', 'First day on it']);
    expect(now(withLog({}, [[-1], [0]]))).toEqual(['again', '2 days in a row']);
    expect(now(withLog({}, [[-2], [-1], [0]]))).toEqual(['again', '3 days in a row']);
    expect(now(withLog({}, [[-3], [-2], [-1], [0]]))).toEqual(['rest', '4 days in a row']);
    expect(now(withLog({}, [[-21], [0]]))).toEqual(['again', 'Back after 3 weeks']);
  });
  it('counts days practiced, not calendar days; one missed is let by', () => {
    // Practiced on days -6, -3 and today, with nothing between.
    expect(now(withLog({}, [[-6], [-3], [0]]))).toEqual(['again', '3 days in a row']);
    const t = withLog({}, [[-3], [-2], [0]]);
    store.state.log.push(entry('other', day(-1))); // a day on something else
    expect(now(t)).toEqual(['again', 'Day 3']);
    store.state.log.push(entry('other', day(-4)), entry('other', day(-5)), entry('a', day(-6))); // two missed: another time round
    expect(now(t)).toEqual(['again', 'Day 3']);
  });
  it('rough today: again; one you know that went well: a rest', () => {
    expect(now(withLog({ level: 2 }, [[0]]))).toEqual(['rest', 'You know this one']);
    expect(now(withLog({ level: 3 }, [[0, 'rough']]))).toEqual(['again', 'Rough today']);
    expect(now(withLog({}, [[0, 'solid']]))).toEqual(['again', 'First day on it']); // (solid doesn't end it)
    expect(now(withLog({}, [[-3], [-2], [-1], [0, 'rough']]))).toEqual(['rest', '4 days in a row']);
  });
  it('said Again on the fourth day: a few more', () => {
    const days = [-6, -5, -4, -3, -2, -1, 0].map((n) => [n]);
    expect(now(withLog({}, days.slice(2), [[-1, 'again']]))).toEqual(['again', '5 days in a row']);
    expect(now(withLog({}, days, [[-3, 'again']]))).toEqual(['rest', '7 days in a row']);
  });
  it('Focus: again, until you say; with more than there’s room for, by turns', () => {
    const t = withLog({ level: 2, focus: true }, [[-4], [-3], [-2], [-1], [0]]);
    expect(now(t)).toEqual(['again', 'Focus']);
    for (let i = 0; i < 4; i++) store.state.items.push(tune({ level: 1, focus: true }));
    expect(now(t)).toEqual(['rest', '5 days in a row']);
  });
  it('not a warm-up for another tune, nor an Always exercise', () => {
    const t = withLog({}, [[0]]);
    store.state.log[0].warmup = 'other';
    expect(wrapItems()).toEqual([]);
    delete store.state.log[0].warmup;
    expect(wrapItems()).toEqual([t]);
    Object.assign(t, { type: 'exercise', always: true });
    expect(wrapItems()).toEqual([]);
  });
});

describe('on its card', () => {
  it('says the day it is, or how long it’s been', () => {
    expect(label(withLog({}, [[-1]]))).toBe('Day 2');
    expect(label(withLog({}, [[-1], [0]]))).toBe('Day 2'); // the same once it's played
    expect(label(withLog({}, [[-9]], [[-9, 'week']]))).toBe('After 9 days');
    expect(label(withLog({}, [[-21]]))).toBe('After 3 weeks');
    expect(label(withLog({}, [[-90]]))).toBe('Been a while');
    expect(label(withLog({}, []))).toBe('Been a while'); // known, never played here
    expect(label(withLog({ level: 0 }, []))).toBe('New');
  });
  it('been a while: a month, or known and never played', () => {
    expect([[1, day(-29)], [1, day(-30)], [1, null], [0, null]].map(([level, last]) => beenAWhile(tune({ level }), last))).toEqual([false, true, true, false]);
  });
});

describe('the next set', () => {
  const inSet = () => store.state.plan.items.map((i) => i.itemId);
  const five = () => Array.from({ length: 5 }, (_, i) => tune({ id: `n${i}`, level: 1 }));
  const settings = { tunes: 4, exercises: 0 };

  it('has everything to be played again, even over the number, and nothing else then', () => {
    setState([...five(), ...Array.from({ length: 9 }, () => tune({ level: 1 }))], { settings, log: five().map((t) => entry(t.id, day(-1))) });
    buildPlan();
    expect(inSet().sort()).toEqual(['n0', 'n1', 'n2', 'n3', 'n4']);
    expect(store.state.plan.items.every((i) => i.bucket === 'again')).toBe(true);
  });
  it('goes by what you said: a rest, next week', () => {
    const rest = [...five(), ...Array.from({ length: 9 }, () => tune({ level: 1 }))];
    setState(rest, { settings, log: five().map((t) => entry(t.id, day(-1))) });
    store.state.wraps = [{ date: day(-1), next: { n0: 'rest', n1: 'week' } }];
    for (let i = 0; i < 20; i++) {
      buildPlan();
      expect(inSet()).toEqual(expect.arrayContaining(['n2', 'n3', 'n4']));
      expect(inSet()).toHaveLength(4);
      expect(inSet()).not.toContain('n0');
      expect(inSet()).not.toContain('n1');
    }
  });
  it('next week’s is back in a week, sooner than a rest', () => {
    const back = (n, next) => { const t = withLog({}, [[n]], [[n, next]]); return standings({ beforeToday: true })(t).ready >= 0.8; };
    expect([back(-4, 'week'), back(-6, 'week'), back(-6, 'rest'), back(-12, 'rest')]).toEqual([false, true, false, true]);
  });
  it('a rest is longer each time round', () => {
    const ready = (days) => { const t = withLog({}, days, [[days.at(-1)[0], 'rest']]); return standings({ beforeToday: true })(t).ready; };
    expect(ready([[-14]])).toBe(1);
    expect(ready([[-60], [-14]])).toBeLessThan(0.7);
  });
  it('lets go of one not played for a few days of practice', () => {
    const t = withLog({}, [[-5]]);
    const again = () => standings({ beforeToday: true })(t).again;
    store.state.log.push(entry('other', day(-4)), entry('other', day(-3)));
    expect(again()).toBe(true);
    store.state.log.push(entry('other', day(-2)));
    expect(again()).toBe(false);
  });
  it('picked again today, still has them, but not what you took out or swapped', () => {
    setState([...five(), ...Array.from({ length: 9 }, () => tune({ level: 1 }))], { settings, log: five().slice(0, 2).map((t) => entry(t.id, day(-1))) });
    buildPlan();
    exec(swapInToday, { entry: store.state.plan.items.find((i) => i.itemId === 'n0').pid });
    buildPlan(true);
    expect(inSet()).toContain('n1');
    expect(inSet()).not.toContain('n0');
  });
  it('a focus one you’ve said to rest isn’t in the next set, and is still Focus', () => {
    const t = withLog({ focus: true }, [[-1]], [[-1, 'rest']]);
    store.state.items.push(...five());
    buildPlan();
    ensurePlan();
    expect(inSet()).not.toContain('a');
    expect(itemStatus(t)).toBe('focus');
  });

  // Months of it, skipping every wrap-up: as filled in.
  it('over months: a few days on each, coming back, new ones now and then, nothing stuck', () => {
    const known = Array.from({ length: 30 }, (_, i) => tune({ id: `k${i}`, level: i < 6 ? 2 : 1 }));
    const unknown = Array.from({ length: 100 }, (_, i) => tune({ id: `u${i}`, level: 0 }));
    setState([...known, ...unknown], { settings });
    const start = Date.parse('2026-10-06T12:00:00');
    const sizes = [];
    for (let d = 0; d < 120; d++) {
      if (d % 6 === 5) continue; // a day off
      vi.setSystemTime(new Date(start + d * 86400000));
      ensurePlan();
      sizes.push(store.state.plan.items.length);
      for (const i of [...store.state.plan.items]) { markPlayed(i.itemId, i); rate(i.itemId, Math.random() < 0.15 ? 'rough' : 'ok', i); }
    }
    expect(Math.max(...sizes)).toBeLessThanOrEqual(5);
    const days = new Map();
    for (const e of store.state.log) days.set(e.itemId, [...(days.get(e.itemId) || []), e.date]);
    const learning = [...days].filter(([id]) => id.startsWith('u'));
    expect(learning.length).toBeGreaterThan(8); // new ones started…
    expect(learning.length).toBeLessThan(35); // …a few a month
    expect([...days.keys()].filter((id) => id.startsWith('k')).length).toBeGreaterThan(24); // nearly all the known ones
    expect(learning.filter(([, ds]) => ds.length >= 3).length / learning.length).toBeGreaterThan(0.8); // days on each
    // Never more than four days running without your saying so.
    const all = [...new Set(store.state.log.map((e) => e.date))].sort();
    for (const ds of days.values()) {
      let run = 1;
      for (let i = 1; i < ds.length; i++) { run = all.indexOf(ds[i]) - all.indexOf(ds[i - 1]) === 1 ? run + 1 : 1; expect(run).toBeLessThanOrEqual(5); }
    }
  });
});

describe('the wrap-up’s commands', () => {
  it('keep only what you change, and put it back with Undo', () => {
    const t = withLog({}, [[0]]);
    const done = exec(setNext, { item: 'a', next: 'rest' });
    expect(store.state.wraps).toEqual([{ date: TODAY, next: { a: 'rest' } }]);
    expect(standings()(t)).toMatchObject({ next: 'rest', filled: 'again', said: true, why: 'First day on it' });
    undo(done.undo);
    expect(standings()(store.state.items[0]).next).toBe('again');
    exec(setNext, { item: 'a', next: 'rest' });
    exec(setNext, { item: 'a', next: 'again' }); // as filled in: nothing kept
    expect(store.state.wraps[0].next).toEqual({});
  });
  it('work for one not played: back in the next set', () => {
    const t = withLog({}, [[-20]]);
    exec(setNext, { item: 'a', next: 'again' });
    vi.setSystemTime(new Date(`${day(1)}T12:00:00`));
    expect(standings({ beforeToday: true })(t).again).toBe(true);
    exec(updateItem, { item: 'a', status: 'off' });
    expect(() => exec(setNext, { item: 'a', next: 'again' })).toThrow('Off');
  });
  it('the note for next time: one a day, shown from the next, until it’s done', () => {
    withLog({}, [[0]]);
    exec(setNextNote, { text: 'The bridge' });
    exec(setNextNote, { text: 'The bridge, slowly' });
    expect(store.state.diary.map((e) => e.text)).toEqual(['The bridge, slowly']);
    expect(noteFromLastTime()).toBe(null);
    vi.setSystemTime(new Date(`${day(3)}T12:00:00`));
    expect(noteFromLastTime().text).toBe('The bridge, slowly');
    expect(appSnapshot()).toContain('The bridge, slowly');
    exec(updateNote, { note: noteFromLastTime().id, done: true });
    expect(noteFromLastTime()).toBe(null);
    exec(setNextNote, { text: 'x' });
    exec(setNextNote, { text: ' ' });
    expect(store.state.diary).toHaveLength(1);
  });
  it('are the assistant’s too, with what’s filled in and why', () => {
    withLog({}, [[-1], [0]]);
    expect(runTool('get_wrap_up', {})).toEqual({ played: [{ item_id: 'a', name: store.state.items[0].name, type: 'tune', next: 'again', filled_in: 'again', why: '2 days in a row', they_said_so: false }], note_for_next_time: null });
    expect(runTool('set_next', { item: 'a', next: 'week' }).error).toBeUndefined();
    expect(runTool('get_item', { item: 'a' })).toMatchObject({ next: 'week', next_why: 'they said so' });
    expect(runTool('set_next', { item: 'a', next: 'later' }).error).toBeTruthy();
  });
});

describe('kept safely', () => {
  it('drops what it doesn’t know, one a day; and goes with a deleted tune', () => {
    const s = normalize({ version: 18, items: [tune({ id: 'a' })], log: [], wraps: [{ date: TODAY, next: { a: 'rest', gone: 'again', b: 1 } }, { date: TODAY, next: {} }, { date: 'x' }, null] });
    expect(s.wraps).toEqual([{ date: TODAY, next: { a: 'rest' } }]);
    store.state = s;
    deleteItem('a');
    expect(s.wraps[0].next).toEqual({});
  });
});
