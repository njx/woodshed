import { store } from '../store.js';
import { dateStr, niceDate } from '../dates.js';
import { uid } from '../util.js';
import { concertName, writtenNote } from '../pitch.js';
import { command, f, CommandError } from './core.js';
import type { Steadiness } from '../pitch.js';

// Long tones: notes held with the tuner's long-tone tracking on (see tuning.ts), for seeing
// whether they're getting longer.

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const dayName = (d: string) => (d === dateStr() ? 'today' : niceDate(d, { weekday: 'short', month: 'short', day: 'numeric' }));
export const noteLabel = (midi: number) => writtenNote(midi, store.state.settings.view);

export const logLongTone = command<{ midi: number; ms: number; steady: Steadiness | null }>({
  name: 'log_long_tone',
  fields: { midi: f.app(), ms: f.app(), steady: f.app() },
  undoToast: true,
  run({ midi, ms, steady }, { note }) {
    store.state.longTones.push({ id: uid(), date: dateStr(), at: Date.now(), midi, ms: Math.round(ms), ...(steady ? { steady: { ...steady } } : {}) });
    note(`Long tone: ${noteLabel(midi)}, ${secs(ms)}${steady ? ` · steadiness ${steady.score}` : ''}`);
    return { saved: true };
  },
});

export const removeLongTone = command<{ long_tone: string }>({
  name: 'remove_long_tone',
  description: 'Take out one of the long tones the tuner saved (one that wasn’t really a long tone: ids from get_long_tones).',
  fields: { long_tone: f.str('The long tone’s id') },
  undoToast: true,
  run({ long_tone }, { note }) {
    const t = store.state.longTones.find((x) => x.id === long_tone);
    if (!t) throw new CommandError('That long tone isn’t there any more.');
    store.state.longTones = store.state.longTones.filter((x) => x !== t);
    note(`Took out a long tone: ${noteLabel(t.midi)} (concert ${concertName(t.midi)}), ${secs(t.ms)}, ${dayName(t.date)}`);
    return { removed: true };
  },
});
