import { itemById, isPlayedToday } from '../practice.js';
import { itemStatus } from '../plan.js';
import { standings, sayNext } from '../nextup.js';
import { addEntry, deleteEntry, todaysNextNote } from '../diary.js';
import { NEXT } from '../constants.js';
import { command, f, CommandError } from './core.js';
import type { Id, Next } from '../types.js';

// The wrap-up at the end of a session: what comes next for what was played, and a note for next
// time (see nextup.ts and ui/wrapup.ts).

const WORDS: Record<Next, string> = { again: 'again next time', week: 'back in about a week', rest: 'a rest, then back in its own time' };

export const setNext = command<{ item: Id; next: Next }>({
  name: 'set_next',
  description: 'Set what comes next for a tune or exercise, as in the wrap-up: again (in the next set, and kept there for a few days), week (back in about a week) or rest (back in its own time: a couple of weeks, longer each time). It overrides what the app filled in (see get_wrap_up). It works for one not played today too. Not for Always exercises (every day anyway); to leave something out for good, update_item status off.',
  fields: { item: f.item(), next: f.oneOf(NEXT.map((x) => x.v)) },
  run({ item, next }, { note }) {
    const t = itemById(item)!; // (checked by its field, or by the app)
    const status = itemStatus(t);
    if (status === 'always') throw new CommandError(`${t.name} is in every day’s set already.`);
    if (status === 'off') throw new CommandError(`${t.name} is Off: turn it on first (update_item).`);
    // (Back to what was filled in: nothing to keep.)
    sayNext(t.id, isPlayedToday(t.id) && standings()(t).filled === next ? null : next);
    note(`${t.name}: ${WORDS[next]}`);
    return { item: t.name, next };
  },
});

// Not proficient yet: asked about again once it's been gone back to. (The app's own: the assistant just
// leaves a level be.)
export const notYet = command<{ item: Id }>({
  name: 'level_not_yet',
  fields: { item: f.item() },
  run({ item }, { note }) {
    const t = itemById(item)!;
    t.levelSetAt = Date.now();
    note(`${t.name}: not yet`);
    return {};
  },
});

export const setNextNote = command<{ text: string }>({
  name: 'set_note_for_next_time',
  description: 'Write the note for next time: what got better, what didn’t, what to think about when they next practice. It shows at the top of Today then, and is kept in the diary. There’s one for a day: this replaces today’s (get_wrap_up has it), so keep what’s still wanted. Empty takes it off.',
  fields: { text: f.text() },
  coalesce: () => 'next_note',
  run({ text }, { note }) {
    const e = todaysNextNote();
    const s = text.trim();
    if (e && !s && !e.media.length) deleteEntry(e.id);
    else if (e) { e.text = text; e.at = Date.now(); }
    else if (s) addEntry({ text }).wrap = true;
    note(s ? 'Note for next time' : 'No note for next time');
    return {};
  },
});
