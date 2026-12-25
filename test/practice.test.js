import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { markPlayed, unmarkPlayed, rate, setLevel, levelSuggestion } from '../src/practice.js';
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

  it('does not suggest going past mastered or below don’t know', () => {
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
