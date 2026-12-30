import 'fake-indexeddb/auto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { mediaPut, mediaGet, mediaKeys, _resetDb } from '../src/db.js';
import { makeBackup, readBackup, storeRecordings } from '../src/backup.js';
import { addEntry } from '../src/diary.js';
import { tune, setState } from './helpers.js';

const fresh = async () => {
  await _resetDb();
  await new Promise((resolve) => { indexedDB.deleteDatabase('woodshed').onsuccess = resolve; });
};
const clip = (id) => ({ id, kind: 'audio', mime: 'audio/mp4', ms: 1000, size: 1 });
const sounds = { a: new Uint8Array(700).fill(7), b: new Uint8Array(1024).fill(0), c: Uint8Array.from([1, 2, 3]) };
const read = async (blob) => new Uint8Array(await blob.arrayBuffer());

beforeEach(async () => {
  await fresh();
  setState([tune({ name: 'Solar' })]);
  addEntry({ text: 'two takes — ♭9', media: [clip('a'), clip('b')] });
  addEntry({ text: 'another', media: [clip('c')] });
  for (const [id, x] of Object.entries(sounds)) await mediaPut(id, new Blob([x], { type: 'audio/mp4' }));
});
afterEach(() => vi.restoreAllMocks());

describe('a backup with recordings', () => {
  it('brings the data and every recording back, on a phone with none', async () => {
    const { file, missing } = await makeBackup(true);
    expect(missing).toBe(0);
    expect(file.name).toMatch(/^woodshed-backup-[\d-]+-with-recordings\.tar$/);
    await fresh();
    const { data, recordings } = await readBackup(file);
    expect(data).toMatchObject({ app: 'woodshed', items: [{ name: 'Solar' }], version: store.state.version });
    expect(data.diary).toEqual(JSON.parse(JSON.stringify(store.state.diary)));
    expect(data.recordings).toBeUndefined();
    await storeRecordings(recordings);
    for (const [id, x] of Object.entries(sounds)) {
      const blob = await mediaGet(id);
      expect(blob.type).toBe('audio/mp4');
      expect(await read(blob)).toEqual(x);
    }
  });

  it('is an ordinary tar, which other programs open', async () => {
    const { file } = await makeBackup(true), dir = mkdtempSync(join(tmpdir(), 'woodshed-'));
    try {
      writeFileSync(join(dir, 'b.tar'), await read(file));
      execFileSync('tar', ['-xf', 'b.tar'], { cwd: dir });
      const { recordings, items } = JSON.parse(readFileSync(join(dir, 'backup.json'), 'utf8'));
      expect(items[0].name).toBe('Solar');
      expect(recordings).toHaveLength(3);
      for (const r of recordings) {
        expect(r.file).toMatch(/^recordings\/[\d-]+ \d\.m4a$/);
        expect(new Uint8Array(readFileSync(join(dir, r.file)))).toEqual(sounds[r.id]);
      }
    } finally { rmSync(dir, { recursive: true }); }
  });

  it('cut short, isn’t taken for a whole one', async () => {
    const { file } = await makeBackup(true);
    // (In the last recording; before it; and earlier.)
    for (const size of [file.size - 1534, file.size - 2048, 6000]) await expect(readBackup(file.slice(0, size)), size).rejects.toThrow('incomplete');
  });

  it('says how many recordings aren’t on this device', async () => {
    addEntry({ text: 'from another phone', media: [clip('gone')] });
    const { file, missing } = await makeBackup(true);
    expect(missing).toBe(1);
    expect((await readBackup(file)).recordings).toHaveLength(3);
  });

  it('that can’t all be stored leaves none of them, and those here already alone', async () => {
    const { recordings } = await readBackup((await makeBackup(true)).file);
    await fresh();
    await mediaPut('a', new Blob(['mine']));
    const full = { id: 'c', blob: { type: '', arrayBuffer: () => Promise.reject(new Error('full')) } };
    await expect(storeRecordings([recordings[0], recordings[1], full])).rejects.toThrow('full');
    expect(await mediaKeys()).toEqual(['a']);
    await storeRecordings(recordings);
    expect(new TextDecoder().decode(await read(await mediaGet('a')))).toBe('mine');
    expect(await mediaKeys()).toEqual(['a', 'b', 'c']);
  });

  it('without them, is the JSON file it was; both kinds are read', async () => {
    const { file } = await makeBackup();
    expect(file.name).toMatch(/\.json$/);
    expect(JSON.parse(await file.text())).toMatchObject({ app: 'woodshed', items: [{ name: 'Solar' }] });
    expect(await readBackup(file)).toMatchObject({ data: { items: [{ name: 'Solar' }] }, recordings: [] });
    await expect(readBackup(new Blob(['hello']))).rejects.toThrow();
  });
});
