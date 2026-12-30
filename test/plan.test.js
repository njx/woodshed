import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { buildPlan, chooseKey, ensurePlan, itemStatus, syncFocus } from '../src/plan.js';
import { exec } from '../src/commands/core.js';
import { updateItem, removeFromToday, swapInToday } from '../src/commands/index.js';
import { itemStats, markPlayed } from '../src/practice.js';
import { isMinor } from '../src/keys.js';
import { freezeToday, tune, setState, entry, TODAY } from './helpers.js';

beforeEach(() => freezeToday());
afterEach(() => vi.useRealTimers());

const library = () => [
  ...Array.from({ length: 6 }, () => tune({ level: 2 })),
  ...Array.from({ length: 6 }, () => tune({ level: 1 })),
  ...Array.from({ length: 6 }, () => tune({ level: 0 })),
];
const buckets = (plan) => plan.items.map((i) => i.bucket);

describe('daily set', () => {
  it('has the number of tunes set (four by default), no repeats', () => {
    setState(library());
    buildPlan();
    const plan = store.state.plan;
    expect(plan.date).toBe(TODAY);
    expect(plan.items).toHaveLength(4);
    expect(new Set(plan.items.map((i) => i.itemId)).size).toBe(4);
  });

  // How often the one free place goes to a new tune, out of 600.
  const newShare = (items, settings) => {
    let n = 0;
    for (let i = 0; i < 600; i++) {
      setState(items, { settings: { tunes: 1, ...settings } });
      buildPlan();
      if (buckets(store.state.plan)[0] === 'fresh') n++;
    }
    return n;
  };

  it('a critical new tune gets in sooner', () => {
    const items = library();
    const before = newShare(items, { priority: 'strong' });
    items[17].priority = 1;
    expect(newShare(items, { priority: 'strong' })).toBeGreaterThan(before + 100);
  });

  it('a free place goes to a new tune about one time in four, or as Settings → New tunes says', () => {
    const share = (newTunes) => newShare(library(), { priority: 'off', newTunes });
    const some = share('some');
    expect(some).toBeGreaterThan(110); expect(some).toBeLessThan(190); // (about 150)
    expect(share('more')).toBeGreaterThan(250); // (about 300)
    expect(share('fewer')).toBeLessThan(110); // (about 72)
  });

  it('gives focus tunes all but one of the places, taking turns', () => {
    const items = library();
    for (const i of [0, 7, 13]) items[i].focus = true;
    const focusIn = (tunes) => {
      setState(items, { settings: { tunes } });
      buildPlan();
      expect(store.state.plan.items).toHaveLength(tunes);
      return buckets(store.state.plan).filter((b) => b === 'focus').length;
    };
    expect(focusIn(4)).toBe(3);
    expect(focusIn(3)).toBe(2);
    expect(focusIn(2)).toBe(1);
    expect(focusIn(1)).toBe(1);
    expect(focusIn(8)).toBe(3); // (all there are)
  });

  it('fills up with focus tunes when there are no others to pick', () => {
    const items = Array.from({ length: 5 }, () => tune({ level: 1, focus: true }));
    setState(items, { settings: { tunes: 4 } });
    buildPlan();
    expect(buckets(store.state.plan)).toEqual(['focus', 'focus', 'focus', 'focus']);
  });

  it('mixes the tunes up by default, in an order that holds for the day', () => {
    const seen = new Set();
    for (let n = 0; n < 12; n++) {
      setState(library(), { settings: { tunes: 4 } });
      buildPlan();
      seen.add(buckets(store.state.plan).join());
    }
    expect(seen.size).toBeGreaterThan(1); // not always the same one first
    const order = store.state.plan.items.map((i) => i.itemId);
    ensurePlan();
    syncFocus();
    expect(store.state.plan.items.map((i) => i.itemId)).toEqual(order);
  });

  it('fills up with new ones when there are no others', () => {
    setState([tune({ level: 2 }), ...Array.from({ length: 5 }, () => tune({ level: 0 }))]);
    buildPlan();
    expect(store.state.plan.items).toHaveLength(4);
  });

  it('puts focus items first, unless skipped today', () => {
    const items = library();
    items[15].focus = true;
    setState(items);
    buildPlan();
    expect(buckets(store.state.plan)[0]).toBe('focus'); // focus first, even mixed
    expect(store.state.plan.items).toHaveLength(4);

    store.state.plan.focusSkipped.push(items[15].id);
    store.state.plan.items.shift();
    syncFocus();
    expect(store.state.plan.items.some((i) => i.itemId === items[15].id)).toBe(false);
  });

  it('keeps what you have played when rebuilding', () => {
    setState(library());
    buildPlan();
    const played = store.state.plan.items[2].itemId;
    markPlayed(played);
    buildPlan(true);
    expect(store.state.plan.items.map((i) => i.itemId)).toContain(played);
    expect(store.state.plan.items).toHaveLength(4);
  });

  it('starts a new set on a new day', () => {
    setState(library(), { plan: { date: '2026-10-05', items: [], skipped: [], focusSkipped: [] } });
    ensurePlan();
    expect(store.state.plan.date).toBe(TODAY);
    expect(store.state.plan.items).toHaveLength(4);
  });

  it('prefers one whose rest is up to one still resting', () => {
    const resting = tune({ level: 2 }), rested = tune({ level: 2 });
    setState([resting, rested], { log: [entry(resting.id, '2026-10-03'), entry(rested.id, '2026-09-10')], settings: { tunes: 1 } });
    for (let i = 0; i < 20; i++) { buildPlan(); expect(store.state.plan.items[0].itemId).toBe(rested.id); }
  });
});

describe('key choice', () => {
  it('rotates through the usual keys, least practiced first', () => {
    const t = tune({ level: 1, keys: [19, 16] }); // Gm, Em
    setState([t], { log: [entry(t.id, '2026-10-01', { key: 19 })] });
    expect(chooseKey(t, itemStats())).toEqual({ key: 16, alt: false, shift: null });
  });

  it('suggests a different key of the same quality for mastered tunes', () => {
    const t = tune({ level: 3, keys: [19, 16] });
    setState([t]);
    for (let i = 0; i < 20; i++) {
      const c = chooseKey(t, itemStats());
      expect(c.alt).toBe(true);
      expect(t.keys).not.toContain(c.key);
      expect(isMinor(c.key)).toBe(true);
    }
  });

  it('falls back to an interval when a mastered tune has no keys set', () => {
    const t = tune({ level: 3 });
    setState([t]);
    const c = chooseKey(t, itemStats());
    expect(c.key).toBe(null);
    expect(c.shift).toBeGreaterThanOrEqual(1);
  });
});

describe('always exercises', () => {
  const ex = (over = {}) => tune({ type: 'exercise', category: 'scale', keyMode: 'weak', keysPerSession: 1, ...over });
  const set = () => store.state.plan.items;
  const status = (id, status) => exec(updateItem, { item: id, status });

  it('are all in every day’s set, first, on top of the day’s number of exercises', () => {
    const items = [...library(), ex({ id: 'f', focus: true }), ...Array.from({ length: 6 }, () => ex()), ex({ id: 'a1', always: true }), ex({ id: 'a2', always: true }), ex({ id: 'a3', always: true })];
    for (const exercises of [2, 0]) {
      setState(items, { settings: { exercises, tunes: 4 } });
      for (const day of ['2026-10-07', '2026-10-08']) {
        freezeToday(day);
        ensurePlan();
        expect(set().slice(0, 3).map((i) => i.itemId)).toEqual(['a1', 'a2', 'a3']);
        expect(buckets(store.state.plan).filter((b) => ['focus', 'exercise'].includes(b))).toEqual(exercises ? ['focus', 'exercise'] : []);
        expect(set()).toHaveLength(3 + exercises + 4);
      }
    }
  });
  it('don’t hold back others of their kind, in today’s set or played every day', () => {
    for (const log of [[], [1, 2, 3, 4, 5].map((d) => entry('a1', `2026-10-0${d}`))]) {
      let n = 0;
      for (let i = 0; i < 300; i++) {
        setState([ex({ id: 'a1', always: true }), ex({ id: 'a2', always: true }), ex({ id: 's' }), ex({ id: 'p', category: 'pattern' })], { settings: { exercises: 1, tunes: 0 }, log });
        buildPlan();
        if (set().some((x) => x.itemId === 's')) n++;
      }
      expect(n).toBeGreaterThan(110); // (even: about 150. Counted in today's, about 25; in the days before, about 85)
    }
  });
  it('stay when the set’s picked again, unless taken out for today; back tomorrow; not swapped', () => {
    setState([ex({ id: 'a', always: true }), ex(), ex(), ex()], { settings: { exercises: 1, tunes: 0 } });
    buildPlan();
    buildPlan(true);
    expect(set().map((i) => i.bucket)).toEqual(['always', 'exercise']);
    expect(() => exec(swapInToday, { entry: set()[0].pid })).toThrow('always in the set');
    exec(removeFromToday, { entry: set()[0].pid });
    ensurePlan();
    buildPlan(true);
    expect(buckets(store.state.plan)).toEqual(['exercise']); // (its place isn't filled either)
    freezeToday('2026-10-07');
    ensurePlan();
    expect(set().map((i) => i.bucket)).toEqual(['always', 'exercise']);
  });
  it('made one, it’s in today’s set straight away (even if taken out earlier); no longer one, it stays for today as an ordinary one', () => {
    setState([ex({ id: 'a' }), ex({ id: 'b' })], { settings: { exercises: 0, tunes: 0 } });
    buildPlan();
    status('a', 'always');
    exec(removeFromToday, { entry: set()[0].pid });
    status('a', 'on');
    expect(set()).toHaveLength(0);
    status('a', 'always');
    expect(set().map((i) => [i.itemId, i.bucket])).toEqual([['a', 'always']]);
    status('a', 'on');
    expect(set().map((i) => [i.itemId, i.bucket])).toEqual([['a', 'exercise']]);
  });
  it('is one of four: always, focus, on, off', () => {
    setState([ex({ id: 'a' })]);
    buildPlan();
    for (const s of ['always', 'focus', 'always', 'off', 'always', 'on']) {
      status('a', s);
      const x = store.state.items[0];
      expect(itemStatus(x)).toBe(s);
      expect([x.always, x.focus, x.off].filter(Boolean)).toHaveLength(s === 'on' ? 0 : 1);
    }
  });
  it('not for a tune, or an exercise that only goes with tunes', () => {
    setState([tune({ id: 't' }), ex({ id: 'g', tunesOnly: true }), ex({ id: 'a', always: true })], { settings: { exercises: 0, tunes: 0 } });
    buildPlan();
    expect(() => status('t', 'always')).toThrow('Only exercises');
    expect(() => status('g', 'always')).toThrow('only goes with a tune');
    exec(updateItem, { item: 'a', use: 'tunes' });
    expect(itemStatus(store.state.items[2])).toBe('on');
    // Loaded: kept for an exercise, dropped for a tune.
    setState([tune({ id: 't', always: true }), ex({ id: 'a', always: true })]);
    expect(store.state.items.map((t) => t.always)).toEqual([undefined, true]);
  });
});

describe('exercises with a place in the set', () => {
  const ex = (id, more) => tune({ id, name: id, type: 'exercise', category: 'other', keyMode: 'none', keysPerSession: 1, keys: [], abc: '', vary: null, ...more });
  const order = () => store.state.plan.items.map((it) => it.itemId);
  const place = (item, n) => exec(updateItem, { item, place: n });
  const places = () => Object.fromEntries(store.state.items.filter((t) => t.place).map((t) => [t.id, t.place]));

  it('start it, in order, before the always and focus ones', () => {
    setState([ex('tones', { always: true }), ex('scales', { focus: true }), ex('breath'), ex('arps'), tune({ id: 't' })], { settings: { exercises: 4, tunes: 1 } });
    ensurePlan();
    expect(order()[0]).toBe('tones');
    place('breath', 1);
    expect(order().slice(0, 2)).toEqual(['breath', 'tones']);
    place('arps', 2);
    expect(order().slice(0, 4)).toEqual(['breath', 'arps', 'tones', 'scales']);
    expect(order().at(-1)).toBe('t');
    // The next day's set too.
    buildPlan();
    expect(order().slice(0, 2)).toEqual(['breath', 'arps']);
  });

  it('one put in between moves the others along; one taken out closes the gap', () => {
    setState([ex('a'), ex('b'), ex('c')]);
    ensurePlan();
    place('a', 1); place('b', 2); place('c', 1);
    expect(places()).toEqual({ c: 1, a: 2, b: 3 });
    place('c', 9); // (past the end: last)
    expect(places()).toEqual({ a: 1, b: 2, c: 3 });
    place('a', 0);
    expect(places()).toEqual({ b: 1, c: 2 });
    expect(() => { setState([tune({ id: 't' })]); place('t', 1); }).toThrow(/Only exercises/);
  });
});
