import { store } from '../store.js';
import { dateStr, niceDate } from '../dates.js';
import { uid } from '../util.js';
import { concertName, writtenNote } from '../pitch.js';
import { itemById, markPlayed } from '../practice.js';
import { LONG_TONES } from '../builtins.js';
import { command, f, CommandError } from './core.js';
import type { Loudness, Steadiness } from '../pitch.js';

// Long tones: notes held with the tuner's long-tone tracking on (see tuning.ts), for seeing
// whether they're getting longer. Each is practice of the built-in Long tones exercise.

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const dayName = (d: string) => (d === dateStr() ? 'today' : niceDate(d, { weekday: 'short', month: 'short', day: 'numeric' }));
export const noteLabel = (midi: number) => writtenNote(midi, store.state.settings.view);

export const logLongTone = command<{ midi: number; ms: number; steady: Steadiness | null; loud?: Loudness }>({
  name: 'log_long_tone',
  fields: { midi: f.app(), ms: f.app(), steady: f.app(), loud: f.opt(f.app()) },
  undoToast: true,
  run({ midi, ms, steady, loud }, { note }) {
    store.state.longTones.push({ id: uid(), date: dateStr(), at: Date.now(), midi, ms: Math.round(ms), ...(steady ? { steady: { ...steady } } : {}), ...(loud ? { loud: { ...loud, curve: [...loud.curve] } } : {}) });
    note(`Long tone: ${noteLabel(midi)}, ${secs(ms)}${steady ? ` · steadiness ${steady.score}` : ''}`);
    // Long tones played today (from today's set, if it's there), the first time.
    const plan = store.state.plan?.date === dateStr() ? store.state.plan : null;
    const it = plan?.items.find((i) => i.itemId === LONG_TONES) ?? null;
    const before = store.state.log.length;
    markPlayed(LONG_TONES, it);
    if (store.state.log.length > before) note(`Played ${itemById(LONG_TONES)!.name}`);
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
