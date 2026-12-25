import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { markPlayed, unmarkPlayed, rate, setLevel, levelSuggestion, settleLevels, itemStats } from '../src/practice.js';
import { freezeToday, tune, setState, entry, TODAY } from './helpers.js';

beforeEach(() => freezeToday());
afterEach(() => vi.useRealTimers());

describe('logging', () => {
  it('marks played, rates, and takes it back', () => {
    const t = tune({ level: 2 });
    setState([t]);
    markPlayed(t.id, { key: 3 });
    expect(store.state.log).toHaveLength(1);
    expect(store.state.log[0]).toMatchObject({ itemId: t.id, date: TODAY, key: 3, rating: 'ok' });
    rate(t.id, 'rough');
    expect(store.state.log[0].rating).toBe('rough');
    unmarkPlayed(t.id);
    expect(store.state.log).toHaveLength(0);
  });

  it('only logs an item once per day', () => {
    const t = tune({ level: 1 });
    setState([t]);
    markPlayed(t.id);
    markPlayed(t.id);
    expect(store.state.log).toHaveLength(1);
  });
});

describe('level suggestions', () => {
  it('suggests moving up after three solid sessions in a row', () => {
    const t = tune({ level: 1 });
    setState([t], { log: ['2026-10-01', '2026-10-03', '2026-10-05'].map((d) => entry(t.id, d, { rating: 'solid' })) });
    expect(levelSuggestion(t)).toMatchObject({ to: 2, up: true });
  });

  const on = (id, days, rating = 'ok') => days.map((d) => entry(id, d, { rating }));

  it('familiar comes by itself, after three days on it (before today), from when its level was last set', () => {
    const [a, b, c, d] = [tune({ id: 'a' }), tune({ id: 'b' }), tune({ id: 'c', level: 2 }), tune({ id: 'd', levelSetAt: Date.parse('2026-10-03T20:00:00') })];
    const days = ['2026-10-02', '2026-10-03', '2026-10-04'];
    setState([a, b, c, d], { log: [...on('a', days, 'rough'), ...on('b', ['2026-10-04', '2026-10-05', TODAY]), ...on('c', days), ...on('d', days)] });
    expect(settleLevels()).toBe(true);
    expect(store.state.items.map((t) => t.level)).toEqual([1, 0, 2, 0]);
    expect(settleLevels()).toBe(false);
    // As a warm-up for another: not days on it.
    setState([tune({ id: 'w' })], { log: on('w', days) });
    for (const e of store.state.log) e.warmup = 'a';
    expect(settleLevels()).toBe(false);
  });

  it('asks about proficient once it’s been gone back to twice and isn’t rough lately, without a Solid', () => {
    const t = tune({ id: 'a', level: 1 });
    const spells = [...on('a', ['2026-08-01', '2026-08-02'], 'rough'), ...on('a', ['2026-09-01', '2026-09-02']), ...on('a', ['2026-10-04', '2026-10-05'])];
    setState([t], { log: spells });
    expect(levelSuggestion(t)).toMatchObject({ to: 2, up: true, text: 'Proficient now? Back to it twice, not rough lately' });
    setState([t], { log: spells.slice(2) }); // been back once
    expect(levelSuggestion(t)).toBe(null);
    setState([t], { log: spells.map((e) => (e.date === '2026-10-04' ? { ...e, rating: 'rough' } : e)) });
    expect(levelSuggestion(t)).toBe(null);
  });

  it('“Not yet” holds until the next time it’s gone back to', () => {
    const t = tune({ id: 'a', level: 1, levelSetAt: Date.parse(`2026-09-02T23:00:00`) });
    const log = [...on('a', ['2026-07-01', '2026-08-01', '2026-09-01', '2026-09-02'])];
    setState([t], { log });
    expect(levelSuggestion(t)).toBe(null);
    setState([t], { log: [...log, ...on('a', ['2026-10-03', '2026-10-04', '2026-10-05'])] });
    expect(levelSuggestion(t)).toBe(null); // (three days since)
    setState([t], { log: [...log, ...on('a', ['2026-10-03', '2026-10-04', '2026-10-05', TODAY])] });
    expect(levelSuggestion(t)).toMatchObject({ to: 2 });
    // Said on the first of these days, and played on: not asked again until the next time.
    const said = { ...t, levelSetAt: Date.parse('2026-10-01T20:00:00') };
    setState([said], { log: [...log, ...on('a', ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05'])] });
    expect(levelSuggestion(said)).toBe(null);
  });

  it('counts days and keeps each day’s last rating', () => {
    setState([tune({ id: 'a' })], { log: [...on('a', ['2026-10-01'], 'rough'), entry('a', '2026-10-02', { rating: 'rough', at: 1 }), entry('a', '2026-10-02', { rating: 'solid', at: 2 })] });
    expect(itemStats().get('a')).toMatchObject({ count: 3, days: 2, ratings: ['rough', 'solid'] });
  });

  it('suggests moving down after two rough sessions in a row', () => {
    const t = tune({ level: 2 });
    setState([t], { log: [entry(t.id, '2026-10-04', { rating: 'rough' }), entry(t.id, '2026-10-05', { rating: 'rough' })] });
    expect(levelSuggestion(t)).toMatchObject({ to: 1, up: false });
  });

  it('ignores sessions from before the level last changed', () => {
    const t = tune({ level: 1 });
    setState([t], { log: ['2026-10-01', '2026-10-03', '2026-10-05'].map((d) => entry(t.id, d, { rating: 'solid' })) });
    setLevel(t, 2);
    expect(levelSuggestion(t)).toBe(null);
  });

  it('does not suggest mastered, or below don’t know', () => {
    const top = tune({ level: 3 });
    const bottom = tune({ level: 0 });
    setState([top, bottom], {
      log: [
        ...['2026-10-01', '2026-10-03', '2026-10-05'].map((d) => entry(top.id, d, { rating: 'solid' })),
        ...['2026-10-04', '2026-10-05'].map((d) => entry(bottom.id, d, { rating: 'rough' })),
      ],
    });
    expect(levelSuggestion(top)).toBe(null);
    expect(levelSuggestion(bottom)).toBe(null);
  });
});
