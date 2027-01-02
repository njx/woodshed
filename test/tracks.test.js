import { describe, it, expect, beforeEach } from 'vitest';
import { store, migrate, normalize } from '../src/store.js';
import * as cmd from '../src/commands/index.js';
import { tune, setState } from './helpers.js';

const clip = { id: 'song', kind: 'audio', mime: 'audio/mpeg', ms: 60000, size: 9 };
const track = (over = {}) => ({ id: 'tr', name: 'Solar', itemId: 'a', clip, added: '2026-10-06', rate: 0.7, pitch: -1, grid: { chorus: 12, marks: [{ bar: 0, at: 4 }, { bar: 12, at: 16.5 }] }, loop: { from: 4, bars: 4 }, lead: true, spots: [[1, 2.5]], spot: 0, ...over });
const loaded = (x) => normalize({ version: 19, items: [tune({ id: 'a' })], log: [], tracks: [x] }).tracks;

beforeEach(() => setState([tune({ id: 'a' })]));

describe('recordings to slow down', () => {
  it('come through a save unchanged', () => expect(loaded(track())).toEqual([track()]));
  it('what makes no sense is put right, and the recording kept', () => {
    expect(loaded(track({ grid: { chorus: 12, marks: [{ bar: 0, at: 9 }, { bar: 4, at: 5 }] } }))[0]).toMatchObject({ grid: null, loop: null }); // (out of order)
    expect(loaded(track({ spots: [[5, 2], 'x', [1, 2]], spot: 7 }))[0]).toMatchObject({ spots: [[1, 2]], spot: null });
    expect(loaded(track({ rate: 'x', itemId: 'gone', name: '' }))[0]).toMatchObject({ rate: 1, itemId: null, name: 'Recording' });
    expect(loaded({ id: 'x' })).toEqual([]);
  });
  it('data from before there were any gets none', () => {
    const s = migrate({ ...structuredClone(store.state), version: 18, tracks: undefined });
    expect(s.tracks).toEqual([]);
  });
  it('nudging is one undo; deleting the tune takes its recording, and Undo brings both back', () => {
    cmd.exec(cmd.addTrack, { track: track() });
    for (const at of [16.6, 16.7]) cmd.exec(cmd.updateTrack, { track: 'tr', grid: { chorus: 12, marks: [{ bar: 0, at: 4 }, { bar: 12, at }] } });
    const last = cmd.exec(cmd.updateTrack, { track: 'tr', grid: { chorus: 12, marks: [{ bar: 0, at: 4 }, { bar: 12, at: 17 }] } });
    cmd.undo(last.undo);
    expect(store.state.tracks[0].grid.marks[1].at).toBe(16.5);
    const gone = cmd.exec(cmd.deleteItem, { item: 'a' });
    expect(store.state.tracks).toEqual([]);
    cmd.undo(gone.undo);
    expect(store.state.tracks).toHaveLength(1);
  });
  it('none of it is a tool of the assistant’s', () => {
    expect(cmd.COMMANDS.filter((c) => /track/.test(c.name) && c.description)).toEqual([]);
  });
});
