import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store, normalize } from '../src/store.js';
import { runTool, validate, TOOLS, apiTools, appSnapshot, concertKey, takeConfirms } from '../src/assistant/tools.js';
import { beginGroup, endGroup, toolSchema } from '../src/commands/core.js';
import { buildPlan } from '../src/plan.js';
import { markPlayed } from '../src/practice.js';
import { freezeToday, tune, setState, entry } from './helpers.js';

let solar, stella, scale;
beforeEach(() => {
  freezeToday();
  solar = tune({ name: 'Solar', style: 'Jazz Standard', level: 1, keys: [12], priority: 1 }); // Cm
  stella = tune({ name: 'Stella by Starlight', style: 'Standard', level: 2, keys: [10] }); // B♭
  scale = tune({ type: 'exercise', name: 'Major scale', category: 'scale', keyMode: 'weak', keysPerSession: 2, keys: [], abc: 'C D E F |' });
  setState([solar, stella, scale, tune({ name: 'Naima', style: 'Ballad', level: 0 })], {
    settings: { instruments: ['tenor', 'c'], view: 'tenor', tunes: 2, exercises: 0 },
    log: [entry(stella.id, '2026-09-01', { key: 10, rating: 'solid', bpm: 120 })],
  });
  endGroup();
  takeConfirms();
});
afterEach(() => vi.useRealTimers());

// What the tools run inside do, in words (as the assistant's turn lists it).
function changes(fn) {
  beginGroup();
  fn();
  return endGroup().notes;
}

describe('tool definitions', () => {
  it('are schemas the API accepts: optional fields are the nullable ones, no extras', () => {
    for (const t of apiTools()) {
      // Strict mode would cap the tools at 16 nullable fields in total (the API answers 400).
      expect(t.strict).toBeUndefined();
      const check = (s) => {
        if (s.type === 'object' || (Array.isArray(s.type) && s.type.includes('object'))) {
          expect(s.additionalProperties).toBe(false);
          const required = Object.keys(s.properties).filter((k) => ![].concat(s.properties[k].type).includes('null'));
          expect([...s.required].sort()).toEqual(required.sort());
          Object.values(s.properties).forEach(check);
        }
        if (s.items) check(s.items);
        if (s.enum && [].concat(s.type).includes('null')) expect(s.enum).toContain(null);
      };
      check(t.input_schema);
    }
  });

  it('validates inputs', () => {
    const schema = toolSchema(TOOLS.find((t) => t.name === 'update_item'));
    const ok = { item: 'x', level: null, priority: 'high', status: null, tempo: 100, goal_tempo: null, keys: null, notes_append: null };
    expect(validate(schema, ok)).toBe(null);
    expect(validate(schema, { ...ok, priority: 'urgent' })).toMatch(/priority/);
    expect(validate(schema, { ...ok, tempo: '100' })).toMatch(/tempo/);
    expect(validate(schema, { item: 'x', priority: 'high' })).toBe(null); // optional fields left out
    expect(validate(schema, { priority: 'high' })).toMatch(/item is missing/);
    expect(runTool('update_item', { priority: 'high' }).error).toMatch(/Invalid input/);
  });

  it('are every command the app has with a description, and the app’s own ones only it can run', () => {
    const names = TOOLS.map((t) => t.name);
    for (const n of ['add_to_today', 'remove_from_today', 'swap_in_today', 'change_today', 'mark_played', 'rate_today', 'new_set', 'update_item', 'delete_item', 'create_exercise', 'add_diary_note', 'update_diary_note', 'change_settings', 'end_practice']) expect(names).toContain(n);
    for (const n of ['add_draft', 'add_warmup', 'set_chart']) expect(names).not.toContain(n);
    // Fields only the app sets aren't in the schemas.
    expect(Object.keys(toolSchema(TOOLS.find((t) => t.name === 'update_item')).properties)).not.toContain('pattern_unfinished');
  });
});

describe('reading', () => {
  it('names keys as written for the instrument being viewed', () => {
    expect(concertKey('Dm')).toBe(12); // written Dm on tenor = concert Cm
    const res = runTool('search_library', { query: 'solar', type: null, levels: null, style: null, key: null, focus_only: null, not_played_in_days: null, sort: null, limit: null });
    expect(res.items[0]).toMatchObject({ name: 'Solar', keys: ['Dm'], level: 'familiar', priority: 'critical' });
  });

  it('filters by key, level and how long ago', () => {
    const base = { query: null, type: 'tune', levels: null, style: null, key: null, focus_only: null, not_played_in_days: null, sort: null, limit: null };
    expect(runTool('search_library', { ...base, key: 'C' }).items.map((i) => i.name)).toEqual(['Stella by Starlight']); // concert B♭
    expect(runTool('search_library', { ...base, levels: ["don't know"] }).items.map((i) => i.name)).toEqual(['Naima']);
    expect(runTool('search_library', { ...base, not_played_in_days: 14 }).total).toBe(3); // never played, or Stella a month ago
  });

  it('says how well something’s known: days played and recent ratings, with its level', () => {
    const t = store.state.items.find((x) => x.name === 'Solar');
    store.state.log.push(...['rough', 'ok', 'ok'].map((rating, i) => entry(t.id, `2026-10-0${i + 1}`, { rating })));
    expect(runTool('search_library', { query: 'solar' }).items[0]).toMatchObject({ level: 'familiar', days_played: 3, recent_ratings: 'rough, ok, ok' });
  });

  it('draws at random: from a list it gives, or from everything that fits a search', () => {
    for (let i = 0; i < 20; i++) store.state.items.push(tune({ id: `r${i}`, name: `Random ${i}`, level: 1 }));
    const from = Array.from({ length: 20 }, (_, i) => `r${i}`);
    const draws = Array.from({ length: 40 }, () => runTool('pick_at_random', { from, count: 3 }));
    for (const d of draws) {
      expect(d.out_of).toBe(20);
      expect(new Set(d.picked.map((x) => x.id)).size).toBe(3);
      expect(d.picked[0].name).toMatch(/^Random /);
    }
    expect(new Set(draws.flatMap((d) => d.picked.map((x) => x.id))).size).toBe(20); // (all of them come up)
    expect(runTool('pick_at_random', { from: ['F', 'F', 'B♭'], count: 9 }).picked.sort()).toEqual(['B♭', 'F']);
    expect(runTool('pick_at_random', { from: ['a'] }).picked).toHaveLength(1);
    expect(runTool('pick_at_random', { from: [] }).error).toBeTruthy();
    const firsts = new Set(Array.from({ length: 30 }, () => runTool('search_library', { query: 'random', sort: 'random', limit: 1 }).items[0].id));
    expect(firsts.size).toBeGreaterThan(10);
  });

  it('gives every exercise unless told otherwise, and as many tunes as asked for, in brief if wanted', () => {
    for (let i = 0; i < 30; i++) store.state.items.push(tune({ name: `More ${i}` }), { ...scale, id: `x${i}`, name: `Exercise ${i}` });
    const exercises = store.state.items.filter((t) => t.type === 'exercise').length;
    expect(runTool('search_library', { type: 'exercise' }).items).toHaveLength(exercises);
    expect(runTool('search_library', { type: 'exercise', limit: 5 }).items).toHaveLength(5);
    expect(runTool('search_library', { type: 'tune' }).items).toHaveLength(25);
    for (let i = 0; i < 100; i++) store.state.items.push(tune({ name: `Yet more ${i}` }));
    const all = runTool('search_library', { type: 'tune', limit: 1000, brief: true });
    expect(all.items).toHaveLength(all.total);
    expect(all.items.find((t) => t.name === 'Solar')).toEqual({ id: solar.id, name: 'Solar', keys: ['Dm'], level: 'familiar', days_played: 0, last_played: null });
  });

  it('describes an item with its history', () => {
    const res = runTool('get_item', { item: stella.id });
    expect(res.history[0]).toMatchObject({ date: '2026-09-01', keys: ['C'], rating: 'solid', tempo: 120 });
    expect(runTool('get_item', { item: 'nope' }).error).toMatch(/No item/);
  });

  it('summarizes the app for each message', () => {
    buildPlan();
    expect(appSnapshot()).toMatch(/written for tenor sax \(a B♭ instrument\)/);
    expect(appSnapshot()).toMatch(/Today's set: /);
  });
});

describe('changing things', () => {
  it('adds to today with a chosen key, and reports what changed', () => {
    buildPlan();
    let res;
    expect(changes(() => { res = runTool('add_to_today', { item: scale.id, keys: ['F', 'G'] }); })).toEqual(['Added Major scale to today’s set']);
    expect(res.added).toBe('Major scale');
    expect(runTool('add_to_today', { item: 'nope', keys: null }).error).toMatch(/No item with id nope/);
    expect(runTool('add_to_today', { item: scale.id }).error).toMatch(/already in today's set/);
    const item = store.state.plan.items.find((i) => i.itemId === scale.id);
    expect(item.keys).toEqual([3, 5]); // concert E♭ and F
    expect(res.entry_id).toBe(item.pid);
  });

  it('removes unplayed items and keeps played ones', () => {
    buildPlan();
    const [a, b] = store.state.plan.items;
    markPlayed(a.itemId, a);
    expect(runTool('remove_from_today', { entry: a.pid }).error).toMatch(/has been played today/);
    expect(runTool('remove_from_today', { entry: b.pid }).removed).toBeTruthy();
    expect(store.state.plan.items.map((i) => i.itemId)).toEqual([a.itemId]);
    expect(store.state.plan.skipped).toContain(b.itemId);
    expect(runTool('remove_from_today', { entry: 'nope' }).error).toMatch(/entry_id/);
  });

  it('updates items', () => {
    runTool('update_item', { item: solar.id, level: 'proficient', priority: 'low', status: 'focus', tempo: 132, goal_tempo: 180, keys: ['Dm', 'Em'], notes_append: 'Watch the bridge' });
    expect(solar).toMatchObject({ level: 2, priority: 4, focus: true, tempo: 132, goalTempo: 180, keys: [12, 14] });
    expect(solar.notes).toBe('Watch the bridge');
  });

  it('marks a tune as one to transcribe, and finds those', () => {
    const found = () => runTool('search_library', { transcribe_only: true }).items.map((t) => t.name);
    expect(found()).toEqual([]);
    runTool('update_item', { item: solar.id, transcribe: true });
    expect(solar.transcribe).toBe(true);
    expect(found()).toEqual(['Solar']);
    expect(runTool('get_item', { item: solar.id }).to_transcribe).toBe(true);
    expect(normalize(structuredClone(store.state)).items.find((t) => t.id === solar.id).transcribe).toBe(true); // (kept)
    runTool('update_item', { item: solar.id, transcribe: false });
    expect(found()).toEqual([]);
    const x = store.state.items.find((t) => t.type === 'exercise');
    expect(runTool('update_item', { item: x.id, transcribe: true }).error).toMatch(/Only tunes/);
  });

  it('creates exercises and tunes, optionally adding them to today', () => {
    buildPlan();
    const res = runTool('create_exercise', { name: 'Enclosures', category: 'pattern', key_mode: 'fourths', keys_per_session: 3, keys: null, abc: 'B c ^c d |', meter: null, tempo: 90, notes: null, add_to_today: true });
    const x = store.state.items.find((t) => t.id === res.created);
    expect(x).toMatchObject({ type: 'exercise', keyMode: 'fourths', keysPerSession: 3, abc: 'B c ^c d |', tempo: 90 });
    expect(store.state.plan.items.some((i) => i.itemId === x.id)).toBe(true);
    runTool('create_tune', { name: 'Moanin’', style: 'Jazz Standard', keys: ['G'], level: null, priority: 'high', add_to_today: false });
    expect(store.state.items.find((t) => t.name === 'Moanin’')).toMatchObject({ keys: [5], priority: 2, mine: true });
  });

  it('writes diary notes and remembers unsupported requests', () => {
    runTool('add_diary_note', { text: 'Ask about altissimo', flag: 'teacher', item: null });
    expect(store.state.diary[0]).toMatchObject({ text: 'Ask about altissimo', flag: 'teacher' });
    // …and marks its to-do done, by its id from get_diary.
    const [note] = runTool('get_diary', { open_todos_only: true });
    runTool('update_diary_note', { note: note.id, done: true });
    expect(store.state.diary[0].done).toBe(true);
    runTool('report_unsupported', { request: 'Email my teacher' });
    expect(store.state.assistantWishes[0].request).toBe('Email my teacher');
  });
});

describe('deleting', () => {
  it('deletes an item with its history, keeps notes about it, and lists the change', () => {
    setState([tune({ id: 'a', name: 'Solar' }), { id: 'x', type: 'exercise', name: 'Oops exercise' }], {
      log: [entry('x', '2026-10-05'), entry('a', '2026-10-05')],
    });
    store.state.diary.push({ id: 'n1', date: '2026-10-05', text: 'about it', itemId: 'x', media: [] });
    buildPlan(true);
    // With practice history: the user confirms with a tap first.
    const asked = runTool('delete_item', { item: 'x' });
    expect(asked.needs_confirmation).toMatch(/Delete Oops exercise and its 1 practice session/);
    expect(store.state.items).toHaveLength(2);
    const [confirm] = takeConfirms();
    let r;
    expect(changes(() => { r = confirm.run().result; })).toEqual(['Deleted Oops exercise (and 1 practice session)']);
    expect(r).toEqual({ deleted: 'Oops exercise', practice_sessions_removed: 1 });
    expect(store.state.items.map((t) => t.id)).toEqual(['a']);
    expect(store.state.log.map((e) => e.itemId)).toEqual(['a']);
    expect(store.state.plan.items.some((i) => i.itemId === 'x')).toBe(false);
    expect(store.state.diary[0]).toMatchObject({ text: 'about it', itemId: null });
  });

  it('deletes one with no history straight away', () => {
    setState([tune({ id: 'a', name: 'Solar' })]);
    expect(runTool('delete_item', { item: 'a' })).toEqual({ deleted: 'Solar', practice_sessions_removed: 0 });
    expect(takeConfirms()).toEqual([]);
  });

  it('reports an unknown item instead of failing', () => {
    setState([tune({ id: 'a' })]);
    expect(runTool('delete_item', { item: 'nope' }).error).toMatch(/No item/);
    expect(store.state.items).toHaveLength(1);
  });
});

describe('long tones', () => {
  const lt = (id, date, midi, ms) => ({ id, date, at: Date.parse(`${date}T10:00:00`) + ms, midi, ms });
  beforeEach(() => {
    store.state.longTones = [lt('l1', '2026-10-01', 58, 9000), { ...lt('l2', '2026-10-03', 58, 12340), steady: { avg: 6, drift: -9, wobble: 2, score: 78 } }, { ...lt('l3', '2026-10-03', 58, 8000), steady: { avg: 4, drift: -6, wobble: 3, score: 82 } }, lt('l4', '2026-10-03', 62, 20000), lt('old', '2026-08-01', 58, 5000)];
  });
  it('reads them by note (as written for the instrument) and day, with each one’s id', () => {
    const { notes } = runTool('get_long_tones', { days: null });
    expect(notes.map((n) => `${n.note} ${n.concert}`)).toEqual(['C5 B♭3', 'E5 D4']); // (tenor sax)
    expect(notes[0].days).toEqual([
      { date: '2026-10-01', longest_seconds: 9, average_steadiness: null, long_tones: [{ id: 'l1', seconds: 9 }] },
      { date: '2026-10-03', longest_seconds: 12.3, average_steadiness: 80, long_tones: [{ id: 'l3', seconds: 8, steadiness: { avg: 4, drift: -6, wobble: 3, score: 82 } }, { id: 'l2', seconds: 12.3, steadiness: { avg: 6, drift: -9, wobble: 2, score: 78 } }] },
    ]);
    expect(runTool('get_long_tones', { days: 100 }).notes[0].days[0].date).toBe('2026-08-01');
  });
  it('can take one out (saving one is the tuner’s alone)', () => {
    expect(changes(() => runTool('remove_long_tone', { long_tone: 'l2' }))).toEqual(['Took out a long tone: C5 (concert B♭3), 12.3 s, Sat, Oct 3']);
    expect(store.state.longTones.map((t) => t.id)).toEqual(['l1', 'l3', 'l4', 'old']);
    expect(runTool('remove_long_tone', { long_tone: 'l2' }).error).toMatch(/isn’t there/);
    expect(TOOLS.some((t) => t.name === 'log_long_tone')).toBe(false);
  });
});

describe('exercises that vary the scale or chord', () => {
  const blank = { category: 'scale', key_mode: 'weak', keys_per_session: 3, keys: null, abc: null, meter: null, tempo: null, notes: null, add_to_today: false };
  const noChange = { level: null, priority: null, status: null, tempo: null, goal_tempo: null, keys: null, notes_append: null };

  it('creates one, with chosen types in catalogue order', () => {
    setState([]);
    const r = runTool('create_exercise', { ...blank, name: 'Minor scales', vary: 'scale', types: ['melodic', 'dorian', 'harmonic'], shape: 'thirds', pattern: null });
    expect(r.created).toBeTruthy();
    expect(store.state.items[0].vary).toEqual({ kind: 'scale', types: ['dorian', 'harmonic', 'melodic'], shape: 'thirds', pattern: '' });
  });

  it('refuses unknown types, shapes that don’t fit, and bad patterns', () => {
    setState([]);
    expect(runTool('create_exercise', { ...blank, name: 'X', vary: 'chord', types: ['dorian'] }).error).toMatch(/Not chord types: dorian/);
    expect(runTool('create_exercise', { ...blank, name: 'X', vary: 'chord', shape: 'thirds' }).error).toMatch(/isn't available/);
    expect(runTool('create_exercise', { ...blank, name: 'X', vary: 'chord', shape: 'custom', pattern: '1 2' }).error).toMatch(/chord tones/);
    expect(runTool('create_exercise', { ...blank, name: 'X', types: ['major'] }).error).toMatch(/Set vary/);
    expect(store.state.items).toHaveLength(0);
  });

  it('turns variation on, changes it, and turns it off; today’s types follow', () => {
    setState([{ id: 'x', type: 'exercise', name: 'Arps', keyMode: 'random', keysPerSession: 2, abc: 'C E G c' }]);
    buildPlan(true);
    const did = changes(() => runTool('update_item', { ...noChange, item: 'x', vary: 'chord', types: ['m7', 'dom7'] }));
    expect(store.state.items[0].vary).toMatchObject({ kind: 'chord', types: ['m7', 'dom7'], shape: 'updown' });
    const item = store.state.plan.items.find((i) => i.itemId === 'x');
    expect(item.types).toHaveLength(2);
    expect(item.types.every((id) => ['m7', 'dom7'].includes(id))).toBe(true);
    expect(did[0]).toMatch(/varies chord: Minor 7, Dominant 7/);
    // Only the types change; the kind stays.
    runTool('update_item', { ...noChange, item: 'x', types: ['dim7'] });
    expect(store.state.items[0].vary.types).toEqual(['dim7']);
    expect(item.types).toEqual(['dim7', 'dim7']);
    runTool('update_item', { ...noChange, item: 'x', vary: 'none' });
    expect(store.state.items[0].vary).toBe(null);
    expect(item.types).toBeUndefined();
    expect(store.state.items[0].abc).toBe('C E G c'); // its own notation is kept
  });

  it('adds one to today with chosen keys and types, and reports them', () => {
    setState([{ id: 'x', type: 'exercise', name: 'Scales', keyMode: 'weak', keysPerSession: 2, vary: { kind: 'scale', types: ['major', 'dorian', 'harmonic'], shape: 'updown' } }]);
    store.state.settings.view = 'c';
    buildPlan(true);
    store.state.plan.items = [];
    const r = runTool('add_to_today', { item: 'x', keys: ['F', 'Bb'], types: ['harmonic', 'lydian'] });
    expect(r.note).toMatch(/lydian isn't turned on/);
    const item = store.state.plan.items[0];
    expect(item.keys).toEqual([5, 10]);
    expect(item.types[0]).toBe('harmonic');
    expect(item.types).toHaveLength(2);
    const today = runTool('get_today', {});
    const listed = today.items ? today.items.find((i) => i.item_id === 'x') : today.find?.((i) => i.item_id === 'x');
    expect(listed.types[0]).toBe('Harmonic minor');
  });
});

describe('chords and warm-ups', () => {
  it('shows a tune’s chart and adds warm-ups for it', async () => {
    const { loadSeedCharts } = await import('../src/charts.js');
    const { seedState } = await import('../src/store.js');
    await loadSeedCharts();
    store.state = seedState();
    store.state.settings.view = 'c';
    const t = store.state.items.find((x) => x.name === 'Autumn Leaves');
    const item = runTool('get_item', { item: t.id });
    expect(item.chords).toMatch(/^In Gm, 4\/4:\nA ×2: Cm7 \| F7 \| Bbmaj7/);
    let r;
    expect(changes(() => { r = runTool('add_warmups', { tune: t.id, count: 2 }); })[0]).toMatch(/^Warm-ups for Autumn Leaves/);
    expect(r.added).toContain('Seventh-chord arpeggios');
    const today = runTool('get_today', {});
    const list = today.items || today;
    expect(list.some((i) => i.warm_up_for === 'Autumn Leaves')).toBe(true);
  });

  it('changes today’s keys for an exercise already played (the log follows), keeping types it had', () => {
    setState([{ id: 'x', type: 'exercise', name: 'Scales', keyMode: 'weak', keysPerSession: 2, vary: { kind: 'scale', types: ['major', 'dorian'], shape: 'updown' } }]);
    store.state.settings.view = 'c';
    buildPlan(true);
    store.state.plan.items = [];
    const { entry_id } = runTool('add_to_today', { item: 'x', keys: ['F', 'Bb'], types: ['dorian', 'major'] });
    expect(runTool('mark_played', { item: 'x', entry: entry_id, rating: 'solid' })).toMatchObject({ rating: 'solid' });
    runTool('change_today', { entry: entry_id, keys: ['F', 'Bb', 'Eb'], types: null });
    expect(runTool('get_today', {}).items[0].keys).toEqual(['F', 'B♭', 'E♭']);
    const e = store.state.log.at(-1);
    expect(e.keys).toEqual([5, 10, 3]);
    expect(e.types.slice(0, 2)).toEqual(['dorian', 'major']);
    expect(e.types).toHaveLength(3);
  });
});

describe('a scale or arpeggio’s tempo in each key', () => {
  it('shows it, and sets one key’s', () => {
    setState([tune({ id: 's', type: 'exercise', name: 'Scales', category: 'scale', keyMode: 'weak', keysPerSession: 2, keys: [], abc: '', tempo: 80, keyTempos: { 3: 72 } })]);
    expect(runTool('get_item', { item: 's' })).toMatchObject({ tempo: 80, tempo_in_key: { 'E♭': 72 } });
    runTool('update_item', { item: 's', tempo: 90, tempo_key: 'F' });
    expect(store.state.items[0].keyTempos).toEqual({ 3: 72, 5: 90 });
    markPlayed('s', { keys: [3, 7] });
    expect(runTool('get_item', { item: 's' }).history[0]).toMatchObject({ keys: ['E♭', 'G'], tempo_in_each_key: [72, 90] });
  });
});
