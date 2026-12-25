import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { stepUp, stepDown, tempoSuggestion, setTempo, tapBpm, tempoByKey, keyTempo } from '../src/tempo.js';
import { exec } from '../src/commands/core.js';
import { updateItem } from '../src/commands/index.js';
import { normalize } from '../src/store.js';
import { markPlayed, rate, playTempo } from '../src/practice.js';
import { freezeToday, tune, setState, entry } from './helpers.js';

beforeEach(() => freezeToday());
afterEach(() => vi.useRealTimers());

describe('tempo steps', () => {
  it('goes up about 5% and down about 10%, within limits', () => {
    expect(stepUp(120)).toBe(126);
    expect(stepUp(40)).toBe(42);
    expect(stepUp(150, 152)).toBe(152); // not past the goal
    expect(stepDown(120)).toBe(115); // by 5s
    expect(stepDown(123)).toBe(120); // onto the 5s
    expect(stepDown(32)).toBe(30);
  });
});

describe('tempo suggestions', () => {
  const at = (t, date, rating, bpm = t.tempo) => entry(t.id, date, { rating, bpm });

  it('speeds up after two solid sessions at the working tempo', () => {
    const t = tune({ tempo: 120 });
    setState([t], { log: [at(t, '2026-10-03', 'solid'), at(t, '2026-10-05', 'solid')] });
    expect(tempoSuggestion(t)).toMatchObject({ to: 126, up: true });
  });

  it('waits for a second solid one, and OK keeps the tempo', () => {
    const t = tune({ tempo: 120 });
    setState([t], { log: [at(t, '2026-10-03', 'ok'), at(t, '2026-10-05', 'solid')] });
    expect(tempoSuggestion(t)).toBe(null);
  });

  it('speeds up after three days that weren’t rough', () => {
    const t = tune({ tempo: 120 });
    const log = [at(t, '2026-10-03', 'ok'), at(t, '2026-10-04', 'ok'), at(t, '2026-10-05', 'solid')];
    setState([t], { log });
    expect(tempoSuggestion(t)).toMatchObject({ to: 126, up: true, text: '3 good days at 120 bpm — try 126?' });
    log[1].rating = 'rough';
    setState([t], { log });
    expect(tempoSuggestion(t)).toBe(null);
    // At the goal: said once.
    const g = tune({ tempo: 160, goalTempo: 160 });
    const days = ['2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05'].map((d) => at(g, d, 'ok'));
    setState([g], { log: days.slice(0, 3) });
    expect(tempoSuggestion(g)).toMatchObject({ done: true });
    setState([g], { log: days });
    expect(tempoSuggestion(g)).toBe(null);
  });

  it('slows down after a rough session', () => {
    const t = tune({ tempo: 120 });
    setState([t], { log: [at(t, '2026-10-03', 'solid'), at(t, '2026-10-05', 'rough')] });
    expect(tempoSuggestion(t)).toMatchObject({ to: 115, up: false });
  });

  it('only counts sessions at the current tempo, since it was last changed', () => {
    const t = tune({ tempo: 120 });
    setState([t], { log: [at(t, '2026-10-03', 'solid', 112), at(t, '2026-10-05', 'solid')] });
    expect(tempoSuggestion(t)).toBe(null);
    const u = tune({ tempo: 100 });
    setState([u], { log: [at(u, '2026-10-03', 'solid'), at(u, '2026-10-04', 'solid')] });
    setTempo(u, 100);
    expect(tempoSuggestion(u)).toBe(null);
  });

  it('celebrates reaching the goal', () => {
    const t = tune({ tempo: 160, goalTempo: 160 });
    setState([t], { log: [at(t, '2026-10-03', 'solid'), at(t, '2026-10-05', 'solid')] });
    expect(tempoSuggestion(t)).toMatchObject({ done: true, to: null });
  });

  it('records the working tempo when a session is logged, and follows changes made today', () => {
    const t = tune({ tempo: 96 });
    setState([t]);
    markPlayed(t.id);
    rate(t.id, 'solid');
    expect(store.state.log[0].bpm).toBe(96);
    setTempo(t, 104);
    expect(store.state.log[0].bpm).toBe(104);
    setTempo(t, 110, { nextTime: true }); // accepting a suggestion is for next time
    expect(store.state.log[0].bpm).toBe(104);
    expect(t.tempo).toBe(110);
  });

  it('still suggests from today’s session after adjusting the tempo mid-practice', () => {
    const t = tune({ tempo: 96 });
    setState([t]);
    markPlayed(t.id);
    setTempo(t, 100); // nudged on the metronome while playing
    rate(t.id, 'rough');
    expect(tempoSuggestion(t)).toMatchObject({ to: 95, up: false });
  });
});

describe('tap tempo', () => {
  it('averages the last few taps and restarts after a pause', () => {
    expect(tapBpm([0])).toBe(null);
    expect(tapBpm([0, 500, 1000, 1500])).toBe(120);
    expect(tapBpm([0, 500, 4000, 4600])).toBe(100);
  });
});

describe('a tempo for each key (scales and arpeggios)', () => {
  const ex = (over = {}) => tune({ type: 'exercise', name: 'Scale workout', category: 'scale', keyMode: 'weak', keysPerSession: 2, keys: [], abc: '', tempo: 80, ...over });
  it('is for scales and arpeggios played in keys', () => {
    expect(tempoByKey(ex())).toBe(true);
    expect(tempoByKey(ex({ category: 'arpeggio' }))).toBe(true);
    expect(tempoByKey(ex({ category: 'pattern' }))).toBe(false);
    expect(tempoByKey(ex({ keyMode: 'none' }))).toBe(false);
    expect(tempoByKey(tune({ name: 'Solar' }))).toBe(false);
  });
  it('each key keeps the last tempo set for it; keys new to it start at the exercise’s, which follows the last one set', () => {
    const t = ex();
    setState([t]);
    const x = store.state.items[0];
    expect(keyTempo(x, 4)).toBe(80);
    exec(updateItem, { item: x.id, tempo: 92, tempo_key: 4, tempo_today: true });
    exec(updateItem, { item: x.id, tempo: 84, tempo_key: 8, tempo_today: true });
    expect(x.keyTempos).toEqual({ 4: 92, 8: 84 });
    expect([keyTempo(x, 4), keyTempo(x, 8), keyTempo(x, 16), keyTempo(x, 1)]).toEqual([92, 84, 92, 84]); // (16: E minor’s root, E)
    expect(playTempo(x, null, 4)).toBe(92);
    // Another kind of exercise: one tempo.
    const p = ex({ id: 'p', category: 'pattern' });
    setState([p]);
    exec(updateItem, { item: 'p', tempo: 100, tempo_key: 4 });
    expect(store.state.items[0].keyTempos).toBeUndefined();
    expect(store.state.items[0].tempo).toBe(100);
  });
  it('a session records the tempo in each of its keys, and one changed today changes it', () => {
    const t = ex({ id: 's', keyTempos: { 4: 92 } });
    setState([t]);
    markPlayed('s', { keys: [4, 9] });
    expect(store.state.log[0]).toMatchObject({ keys: [4, 9], keyBpm: [92, 80] });
    exec(updateItem, { item: 's', tempo: 76, tempo_key: 9, tempo_today: true });
    expect(store.state.log[0].keyBpm).toEqual([92, 76]);
  });
  it('nudging a key’s tempo is one undo; no speed-up suggestions (a rating is for all the keys)', () => {
    const t = ex({ id: 's' });
    setState([t]);
    expect(updateItem.coalesce({ item: 's', tempo: 81, tempo_key: 4, tempo_today: true })).toBe('tempo:s:4');
    expect(updateItem.coalesce({ item: 's', tempo: 81, tempo_key: 9, tempo_today: true })).toBe('tempo:s:9');
    markPlayed('s', { keys: [4] }); rate('s', 'solid');
    expect(tempoSuggestion(store.state.items[0])).toBeNull();
  });
  it('checked on load', () => {
    const s = normalize({ version: 17, items: [ex({ id: 's', keyTempos: { 4: 92, 13: 50, 5: 'x', 7: 999 } })], log: [entry('s', '2026-10-01', { keys: [4, 9], keyBpm: [92, null] }), entry('s', '2026-10-02', { keys: [4], keyBpm: [1, 2] })], settings: {} });
    expect(s.items[0].keyTempos).toEqual({ 4: 92 }); // (out of range: dropped)
    expect(s.log[0].keyBpm).toEqual([92, null]);
    expect(s.log[1].keyBpm).toBeUndefined(); // (not one for each key)
  });
});
