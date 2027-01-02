import { store } from '../store.js';
import { command, f, CommandError } from './core.js';
import type { Grid, Id, Loop, Track } from '../types.js';

// Recordings to slow down and loop (see slow.ts and ui/slow.ts). All of them the app's own, for now: none is a
// tool of the assistant's.

export const RATES = { min: 0.25, max: 1.5 } as const;
const trackOf = (id: Id): Track => store.state.tracks.find((t) => t.id === id) ?? (() => { throw new CommandError('That recording isn’t there any more.'); })();

export const addTrack = command<{ track: Track }>({
  name: 'add_track',
  fields: { track: f.app() },
  run({ track }, { note }) {
    store.state.tracks.push(track);
    note(`Added ${track.name}`);
    return { added: track.id };
  },
});

interface Change { track: Id; name?: string; rate?: number; pitch?: number; grid?: Grid | null; loop?: Loop | null; lead?: boolean; spots?: [number, number][]; spot?: number | null }
export const updateTrack = command<Change>({
  name: 'update_track',
  fields: { track: f.app(), name: f.app(), rate: f.app(), pitch: f.app(), grid: f.app(), loop: f.app(), lead: f.app(), spots: f.app(), spot: f.app() },
  // (Nudging, or turning it down, is one undo.)
  coalesce: (a) => `track:${a.track}:${Object.keys(a).filter((k) => k !== 'track').sort().join()}`,
  run({ track, ...a }, { note }) {
    const t = trackOf(track);
    if (a.name != null && !a.name.trim()) throw new CommandError('The name is empty.');
    if (a.name != null) t.name = a.name.trim();
    if (a.rate != null) t.rate = Math.round(Math.max(RATES.min, Math.min(RATES.max, a.rate)) * 100) / 100;
    if (a.pitch != null) t.pitch = Math.round(Math.max(-12, Math.min(12, a.pitch)) * 100) / 100;
    if (a.grid !== undefined) t.grid = a.grid;
    if (a.loop !== undefined) t.loop = a.loop;
    if (a.lead != null) t.lead = a.lead;
    if (a.spots) t.spots = a.spots;
    if (a.spot !== undefined) t.spot = a.spot;
    note(t.name);
    return {};
  },
});

export const removeTrack = command<{ track: Id }>({
  name: 'remove_track',
  fields: { track: f.app() },
  undoToast: true,
  run({ track }, { note }) {
    const t = trackOf(track);
    store.state.tracks = store.state.tracks.filter((x) => x !== t);
    note(`Took out ${t.name}`);
    return {};
  },
});
