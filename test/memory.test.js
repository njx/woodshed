import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store, normalize } from '../src/store.js';
import { runTool } from '../src/assistant/tools.js';
import { memoryText, handoff } from '../src/assistant/memory.js';
import { undo, beginGroup, endGroup } from '../src/commands/index.js';
import { ensurePlan } from '../src/plan.js';
import { tune, entry, setState, freezeToday } from './helpers.js';

const solar = tune({ id: 'solar', name: 'Solar', level: 1 });
const naima = tune({ id: 'naima', name: 'Naima', level: 1 });
beforeEach(() => { freezeToday(); setState([solar, naima]); }); // (a Tuesday: 2026-10-06)
afterEach(() => vi.useRealTimers());

describe('the assistant’s memory', () => {
  it('keeps, changes and forgets notes, each with an undo', () => {
    const { remembered: id } = runTool('remember', { text: ' A plain exercise has no keys (key_mode none). ' });
    expect(store.state.memory).toEqual([{ id, date: '2026-10-06', text: 'A plain exercise has no keys (key_mode none).' }]);
    expect(memoryText()).toContain(`${id}: A plain exercise`);
    expect(runTool('remember', { text: 'A plain exercise has no keys (key_mode none).' }).error).toMatch(/already/);
    runTool('update_memory', { memory: id, text: 'Plain exercises: no keys, no tempo.' });
    beginGroup();
    runTool('forget', { memory: id });
    const { undo: entryUndo, notes } = endGroup();
    expect(notes[0]).toMatch(/^Forgot: “Plain exercises/);
    expect(store.state.memory).toEqual([]);
    expect(undo(entryUndo)).toBe(true);
    expect(store.state.memory[0].text).toBe('Plain exercises: no keys, no tempo.');
    expect(runTool('forget', { memory: 'nope' }).error).toMatch(/nope/);
  });

  it('comes through a backup, without anything broken in it', () => {
    const s = normalize({ version: 17, items: [], log: [], memory: [{ id: 'a', date: 'x', text: 'ok' }, { id: 'a', text: 'again' }, { text: 'no id' }, null, { id: 'b', text: ' ' }], assistantWishes: [{ date: '2026-10-01', request: 'r', idea: 1 }] });
    expect(s.memory).toEqual([{ id: 'a', date: '', text: 'ok' }]);
    expect(s.assistantWishes).toEqual([{ date: '2026-10-01', request: 'r', idea: true }]);
    expect(normalize({ version: 17, items: [], log: [] }).memory).toEqual([]);
  });

  it('writes ideas down once, and hands everything on as a file', () => {
    runTool('suggest_improvement', { idea: 'A template for plain exercises' });
    runTool('suggest_improvement', { idea: 'A template for plain exercises' });
    runTool('report_unsupported', { request: 'Email my teacher' });
    runTool('remember', { text: '“brg” means the bridge' });
    expect(store.state.assistantWishes).toHaveLength(2);
    expect(memoryText()).toContain('- A template for plain exercises');
    const file = handoff();
    expect(file).toMatch(/## Ideas for the app\n\n- A template for plain exercises \(2026-10-06\)/);
    expect(file).toMatch(/## Asked for, and not possible yet\n\n- Email my teacher/);
    expect(file).toContain('“brg” means the bridge');
  });

  it('the assistant takes ideas off the list once the app does them, with an undo', () => {
    runTool('report_unsupported', { request: 'Email my teacher' });
    expect(runTool('remove_idea', { request: 'Email' }).error).toMatch(/word for word/);
    beginGroup();
    runTool('remove_idea', { request: 'Email my teacher' });
    const { undo: entryUndo } = endGroup();
    expect(store.state.assistantWishes).toEqual([]);
    expect(undo(entryUndo)).toBe(true);
    expect(store.state.assistantWishes).toHaveLength(1);
  });
});

describe('looking further back', () => {
  it('gives what was played week by week, and what’s been dropped', () => {
    setState([solar, naima], { log: [
      ...['2026-09-07', '2026-09-08', '2026-09-13'].map((d) => entry('solar', d, { rating: 'solid' })), // Monday to Sunday: one week
      entry('naima', '2026-09-14'), entry('naima', '2026-10-05', { rating: 'rough' }),
    ] });
    const h = runTool('get_history', {});
    expect(h.weeks.map((w) => [w.week_of, w.played.map((p) => `${p.name} ${p.days}`)])).toEqual([
      ['2026-10-05', ['Naima 1']], ['2026-09-14', ['Naima 1']], ['2026-09-07', ['Solar 3']],
    ]);
    expect(h.weeks[2].played[0].ratings).toBe('solid, solid, solid');
    expect(h.stopped).toMatchObject([{ name: 'Solar', days: 3, last_played: '2026-09-13' }]);
    expect(runTool('get_history', { weeks: 1 }).weeks).toHaveLength(1);
    expect(runTool('get_history', { item: 'solar' }).weeks).toHaveLength(1);
  });

  it('reads the whole diary, or part of it, and can say what a note is about', () => {
    for (let i = 0; i < 40; i++) runTool('add_diary_note', { text: `note ${i}`, date: i < 20 ? '2026-08-01' : '2026-09-20', item: i ? null : 'solar' });
    expect(runTool('get_diary', {})).toHaveLength(30);
    expect(runTool('get_diary', { limit: 500 })).toHaveLength(40);
    expect(runTool('get_diary', { until: '2026-08-31', limit: 500 })).toHaveLength(20);
    expect(runTool('get_diary', { since: '2026-09-01', limit: 500 })).toHaveLength(20);
    const [n] = runTool('get_diary', { search: 'SOLAR' });
    expect(n.text).toBe('note 0');
    runTool('update_diary_note', { note: n.id, item: 'naima' });
    expect(runTool('get_diary', { search: 'naima' })[0].text).toBe('note 0');
  });
});

describe('how to practice it today', () => {
  it('goes on its place in today’s set, and into its history once it’s played', () => {
    ensurePlan();
    store.state.plan.items = [];
    const { entry_id: entry } = runTool('add_to_today', { item: 'solar', how: ' Just the bridge, at 90 ' });
    expect(runTool('get_today', {}).items[0].how_today).toBe('Just the bridge, at 90');
    runTool('mark_played', { item: 'solar', entry });
    expect(runTool('get_item', { item: 'solar' }).history[0].how).toBe('Just the bridge, at 90');
    // Said afterwards: that's how it was done.
    runTool('set_how_today', { entry, how: 'Backed down to 80' });
    expect(runTool('get_item', { item: 'solar' }).history[0].how).toBe('Backed down to 80');
    const again = normalize(structuredClone(store.state));
    expect([again.plan.items[0].how, again.log[0].how]).toEqual(['Backed down to 80', 'Backed down to 80']);
    runTool('set_how_today', { entry, how: '' });
    expect(store.state.plan.items[0]).not.toHaveProperty('how');
    expect(store.state.log[0]).not.toHaveProperty('how');
  });

  it('comes with its notes, which the assistant picks from', () => {
    runTool('update_item', { item: 'solar', notes_append: 'Bridge alone; whole form; in 3rds' });
    ensurePlan();
    expect(runTool('get_today', {}).items.find((i) => i.name === 'Solar').notes).toBe('Bridge alone; whole form; in 3rds');
  });
});
