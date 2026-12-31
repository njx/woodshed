import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { store, loadState, migrate, seedState, flush, setSaveErrorHandler, SCHEMA_VERSION, keepCopy, listCopies, restoreCopy } from '../src/store.js';
import { kvGet, _resetDb } from '../src/db.js';

const v1 = () => ({
  version: 1,
  tunes: [{ id: 'a', name: 'Solar', style: 'Jazz Standard', priority: 1, level: 2, keys: [12], notes: '', ivl: 4, due: '2026-10-08' }],
  log: [{ id: 'e1', date: '2026-10-04', tuneId: 'a', key: 12, rating: 'solid', prev: {} }],
  plan: { date: '2026-10-06', items: [{ tuneId: 'a', bucket: 'hone', key: 12 }], skipped: [], focusSkipped: [] },
  settings: { instruments: ['bb', 'c'], view: 'bb', instrumentsChosen: true },
});

beforeEach(async () => {
  await _resetDb();
  await new Promise((resolve) => { indexedDB.deleteDatabase('woodshed').onsuccess = resolve; });
  const data = new Map();
  globalThis.localStorage = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
});

describe('migration', () => {
  it('turns version 1 tunes into practice items', () => {
    const s = migrate(v1());
    expect(s.version).toBe(SCHEMA_VERSION);
    expect(s.tunes).toBeUndefined();
    expect(s.items[0]).toMatchObject({ id: 'a', type: 'tune', name: 'Solar', seedName: 'Solar', level: 2 });
    expect(s.log[0]).toMatchObject({ itemId: 'a' });
    expect(s.log[0].tuneId).toBeUndefined();
    expect(s.plan.items[0]).toMatchObject({ itemId: 'a', bucket: 'back' });
    // (v18: no review dates.)
    expect(s.items[0]).not.toHaveProperty('ivl');
    expect(s.items[0]).not.toHaveProperty('due');
    expect(s.log[0]).not.toHaveProperty('prev');
    expect(s.wraps).toEqual([]);
    expect(s.settings).toMatchObject({ view: 'tenor', instruments: ['tenor', 'c'], listen: 'apple', tunes: 4 }); // (B♭: tenor sax, to start with)
  });

  it('v13: the hone / learn / new numbers become a number of tunes (focus ones in it)', () => {
    const v12 = migrate(v1());
    Object.assign(v12, { version: 12, settings: { ...v12.settings, hone: 1, learn: 2, fresh: 0 } });
    delete v12.settings.tunes;
    const s = migrate(v12);
    expect(s.settings.tunes).toBe(3);
    for (const k of ['hone', 'learn', 'fresh', 'focusTunes', 'focusExercises']) expect(s.settings[k]).toBeUndefined(); // (v14, v15: focus ones, up to half)
  });

  it('v16: a place for long tones, kept as they are, and checked', () => {
    const v15 = { ...migrate(v1()), version: 15 };
    delete v15.longTones;
    expect(migrate(v15).longTones).toEqual([]);
    const s = migrate({ ...v15, longTones: [{ id: 'a1', date: '2026-10-01', at: 5, midi: 58, ms: 9000 }, { date: 'nope', midi: 58, ms: 1 }, { date: '2026-10-01', at: 5, midi: 'x', ms: 1 }] });
    expect(s.longTones).toEqual([{ id: 'a1', date: '2026-10-01', at: 5, midi: 58, ms: 9000 }]);
  });

  it('v17: the starter Long tones becomes the built-in one (fixed id, its name), history and all', () => {
    const v16 = { ...migrate(v1()), version: 16 };
    const old = v16.items.find((t) => t.name === 'Long tones');
    old.id = 'x123';
    old.notes = 'mine';
    v16.log.push({ id: 'lt-e1', date: '2026-10-01', itemId: 'x123', at: 1, key: null, rating: 'ok', prev: {} });
    v16.diary.push({ id: 'd1', date: '2026-10-01', at: 1, text: 'airy', flag: null, done: false, itemId: 'x123', media: [] });
    v16.plan = { date: '2026-10-01', items: [{ pid: 'p1', itemId: 'x123', bucket: 'exercise', key: null, alt: false, shift: null }], mode: 'own', skipped: ['x123'], focusSkipped: [] };
    const s = migrate(v16);
    expect(s.items.filter((t) => /long tones/i.test(t.name))).toEqual([expect.objectContaining({ id: 'long-tones', name: 'Long tones', notes: 'mine' })]);
    expect(s.log.find((e) => e.id === 'lt-e1').itemId).toBe('long-tones');
    expect(s.diary.find((e) => e.id === 'd1').itemId).toBe('long-tones');
    expect(s.plan.items[0].itemId).toBe('long-tones');
    expect(s.plan.skipped).toEqual(['long-tones']);
  });

  it('the built-in Long tones is always there with its name (added if it went, renamed back)', () => {
    const gone = migrate(v1());
    gone.items = gone.items.filter((t) => t.id !== 'long-tones');
    expect(migrate(gone).items.filter((t) => t.id === 'long-tones')).toHaveLength(1);
    const renamed = migrate(v1());
    renamed.items.find((t) => t.id === 'long-tones').name = 'Airy notes';
    expect(migrate(renamed).items.find((t) => t.id === 'long-tones').name).toBe('Long tones');
    expect(seedState().items.filter((t) => t.id === 'long-tones')).toHaveLength(1);
    expect(seedState().items.filter((t) => t.name === 'Long tones')).toHaveLength(1);
  });

  it('adds starter exercises to version 2 data once', () => {
    const s = migrate(migrate(v1()));
    expect(s.version).toBe(SCHEMA_VERSION);
    expect(s.items.filter((t) => t.type === 'exercise').length).toBe(15);
  });

  it('adds the exercises that vary scale or chord to version 3 data, once', () => {
    const v3 = migrate(v1());
    v3.version = 3;
    v3.items = v3.items.filter((t) => !t.vary); // as saved before version 4
    const s = migrate(migrate(v3));
    const varied = s.items.filter((t) => t.vary);
    expect(varied.map((t) => t.name)).toEqual(['Scales: major and minors', 'Scale patterns: 1-2-3-5', 'Seventh-chord arpeggios']);
    expect(varied[0].vary).toEqual({ kind: 'scale', types: ['major', 'dorian', 'aeolian', 'harmonic', 'melodic', 'dimHW'], shape: 'updown', pattern: '' });
    expect(s.items.filter((t) => t.type === 'exercise').length).toBe(15);
  });

  it('leaves current data alone', () => {
    const s = seedState();
    const before = JSON.stringify(s);
    expect(JSON.stringify(migrate(s))).toBe(before);
  });
});

describe('loading and saving', () => {
  it('seeds the tune list on first run', async () => {
    await loadState();
    const tunes = store.state.items.filter((t) => t.type === 'tune');
    const exercises = store.state.items.filter((t) => t.type === 'exercise');
    expect(tunes.length).toBe(301);
    expect(tunes.every((t) => t.seedName)).toBe(true);
    expect(exercises.map((x) => x.name)).toContain('Major scale');
  });

  it('picks up data saved by version 1 and moves it to IndexedDB', async () => {
    localStorage.setItem('woodshed.v1', JSON.stringify(v1()));
    await loadState();
    expect(store.state.items.filter((t) => t.type === 'tune').map((t) => t.name)).toEqual(['Solar']);
    expect(store.state.items.some((t) => t.type === 'exercise')).toBe(true); // starter exercises added
    expect((await kvGet('state')).items[0].name).toBe('Solar');
  });

  it('round-trips through IndexedDB', async () => {
    await loadState();
    store.state.items[0].notes = 'check the bridge';
    await flush();
    store.state = null;
    await loadState();
    expect(store.state.items[0].notes).toBe('check the bridge');
  });
});

describe('a save that’s cut off', () => {
  // iOS going to the background: the next n transactions that write are aborted.
  const { transaction } = IDBDatabase.prototype;
  const cutOff = (n) => {
    IDBDatabase.prototype.transaction = function (store, mode) {
      const t = transaction.call(this, store, mode);
      if (mode === 'readwrite' && n-- > 0) queueMicrotask(() => t.abort());
      return t;
    };
  };
  const errors = [];
  beforeEach(async () => {
    await loadState();
    errors.length = 0;
    setSaveErrorHandler((e) => errors.push(e.name));
  });
  afterEach(() => { IDBDatabase.prototype.transaction = transaction; setSaveErrorHandler(() => {}); });

  it('is tried again, without an error', async () => {
    store.state.items[0].notes = 'cut off twice';
    cutOff(2);
    expect(await flush()).toBe(true);
    expect(errors).toEqual([]);
    expect((await kvGet('state')).items[0].notes).toBe('cut off twice');
    expect(localStorage.getItem('woodshed.kv.state')).toBe(null);
  });
  it('doesn’t put back older data when something newer was saved meanwhile', async () => {
    const older = store.state;
    cutOff(2);
    const first = flush();
    store.state = { ...older, items: [{ ...older.items[0], notes: 'newer' }] };
    await flush();
    await first;
    expect((await kvGet('state')).items[0].notes).toBe('newer');
  });
  it('says so if it keeps failing, with the data kept in localStorage and picked up next time', async () => {
    store.state.items[0].notes = 'only just kept';
    cutOff(Infinity);
    expect(await flush()).toBe(false);
    expect(errors).toEqual(['AbortError']);
    IDBDatabase.prototype.transaction = transaction;
    store.state = null;
    await loadState();
    expect(store.state.items[0].notes).toBe('only just kept');
  });
  it('isn’t tried again when storage is full', async () => {
    let tries = 0;
    IDBDatabase.prototype.transaction = () => { tries++; throw new DOMException('full', 'QuotaExceededError'); };
    expect(await flush()).toBe(false);
    expect([tries, ...errors]).toEqual([1, 'QuotaExceededError']);
  });
});

describe('earlier copies', () => {
  it('keeps one before an update upgrades the data, and puts it back on request (keeping what was there)', async () => {
    localStorage.setItem('woodshed.v1', JSON.stringify(v1()));
    await loadState();
    let copies = await listCopies();
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ reason: 'Before an update', items: 1, log: 1 });
    store.state.items = store.state.items.filter((t) => t.name !== 'Solar'); // (something goes wrong)
    await flush();
    expect(await restoreCopy(copies[0].at)).toBe(true);
    expect(store.state.items.some((t) => t.name === 'Solar')).toBe(true);
    copies = await listCopies();
    expect(copies.map((c) => c.reason)).toEqual(['Before putting back an earlier copy', 'Before an update']);
  });
  it('doesn’t spill copies into localStorage when storage is full (that room is the state’s own)', async () => {
    const db = await import('../src/db.js');
    const { kvSet } = db;
    await expect(kvSet('copies', [1], { spill: false })).resolves.toBeUndefined(); // (fine when there's room)
    expect(localStorage.getItem('woodshed.kv.copies')).toBe(null);
  });
  it('keeps the last three, newest first; none for data that’s already current', async () => {
    await loadState(); // (first run: nothing to keep)
    expect(await listCopies()).toEqual([]);
    for (const r of ['a', 'b', 'c', 'd']) await keepCopy(r);
    expect((await listCopies()).map((c) => c.reason)).toEqual(['d', 'c', 'b']);
  });
});

describe('chord symbols for the starter exercises (v9)', () => {
  it('added to notation that hasn’t been changed, not to edited notation', () => {
    const s = migrate({
      version: 8,
      items: [
        { id: 'a', type: 'exercise', name: 'ii–V–I, 1-2-3-5', abc: 'D E F A G A B d | c8 |' },
        { id: 'b', type: 'exercise', name: 'Major scale', abc: 'C D E F G A B c | B A G F E D C4 |' }, // edited
      ],
      log: [],
    });
    expect(s.items.find((t) => t.id === 'a').abc).toBe('"Dm7"D E F A "G7"G A B d | "Cmaj7"c8 |');
    expect(s.items.find((t) => t.id === 'b').abc).toBe('C D E F G A B c | B A G F E D C4 |');
  });
});
