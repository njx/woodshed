import { store, save } from '../store.js';
import { dateStr } from '../dates.js';
import { uid } from '../util.js';
import { command, f, CommandError } from './core.js';
import type { Id, MemoryNote } from '../types.js';

// What the assistant keeps from one chat to the next: its memory (how they like things done, what
// their shorthand means), and its list of ideas and requests for the app itself, for whoever works
// on it. Both are the user's to see and change (Settings → Assistant).

const MAX_NOTES = 100;
const MAX_TEXT = 2000;
const short = (s: string) => `“${s.slice(0, 80)}${s.length > 80 ? '…' : ''}”`;
const noteOf = (id: Id): MemoryNote => store.state.memory.find((m) => m.id === id) ?? (() => { throw new CommandError(`Nothing in memory has id ${id}.`); })();
const words = (text: string): string => {
  const s = text.trim();
  if (!s) throw new CommandError('There’s nothing to remember.');
  return s;
};

export const remember = command<{ text: string }>({
  name: 'remember',
  description: 'Keep something for every later chat (your memory is given to you at the start of each): how they like things done, what they’re working toward, what their shorthand means, or a way of doing something, as steps, that you can follow next time they ask, or what to keep when the older chat is summed up (start it “When summing up the chat:”). Do it whenever they tell you a preference or correct you, without being asked. One subject to a note. Not for what happened in practice (that’s the diary), nor what the app already records. Change a note with update_memory rather than adding another about the same thing.',
  fields: { text: f.str('Written so it makes sense on its own later', MAX_TEXT) },
  run({ text }, { note }) {
    const s = words(text);
    if (store.state.memory.length >= MAX_NOTES) throw new CommandError(`Memory is full (${MAX_NOTES} notes). Put some together with update_memory and forget the rest.`);
    if (store.state.memory.some((m) => m.text === s)) throw new CommandError('That’s already remembered.');
    const m: MemoryNote = { id: uid(), date: dateStr(), text: s };
    store.state.memory.push(m);
    note(`Remembered: ${short(s)}`);
    return { remembered: m.id };
  },
});

export const updateMemory = command<{ memory: Id; text: string }>({
  name: 'update_memory',
  description: 'Change a note in your memory: put right, added to, or brought up to date.',
  fields: { memory: f.str('The note’s id, as given with your memory'), text: f.str('The whole note as it should be now', MAX_TEXT) },
  run({ memory, text }, { note }) {
    const m = noteOf(memory);
    m.text = words(text);
    m.date = dateStr();
    note(`Now remembers: ${short(m.text)}`);
    return { updated: m.id };
  },
});

export const forget = command<{ memory: Id }>({
  name: 'forget',
  description: 'Take a note out of your memory: they ask you to, or it’s no longer so.',
  fields: { memory: f.str('The note’s id, as given with your memory') },
  undoToast: true,
  run({ memory }, { note }) {
    const m = noteOf(memory);
    store.state.memory = store.state.memory.filter((x) => x !== m);
    note(`Forgot: ${short(m.text)}`);
    return { forgotten: true };
  },
});

// Something the assistant was asked for that it (or the app) can't do yet, for later.
export const reportUnsupported = command<{ request: string }>({
  name: 'report_unsupported',
  query: true, // (a note for later, not a change to undo: saved straight away)
  description: "Call this when the user asks for something the app or these tools can't do, so it can be added later. Then tell the user it isn't possible yet.",
  fields: { request: f.str('What they wanted, in a sentence', 500) },
  run({ request }) {
    store.state.assistantWishes.push({ date: dateStr(), request });
    save();
    return { noted: true };
  },
});

export const suggestImprovement = command<{ idea: string }>({
  name: 'suggest_improvement',
  query: true, // (the same)
  description: 'Write down an idea for making the app itself better, for the coding assistant that works on it (it reads this list, not the chat): something they wish were different, or a pattern you notice, like a thing they have to correct or do by hand again and again. Say what happens now, what would be better, and why. Your memory lists the ones already there: don’t repeat one.',
  fields: { idea: f.str(undefined, 1000) },
  run({ idea }) {
    const request = idea.trim();
    if (!request) throw new CommandError('There’s no idea there.');
    if (!store.state.assistantWishes.some((w) => w.request === request)) store.state.assistantWishes.push({ date: dateStr(), request, idea: true });
    save();
    return { noted: true };
  },
});

// Done with, or not wanted.
export const removeIdea = command<{ request: string }>({
  name: 'remove_idea',
  description: 'Take something off the list of ideas and requests for the app (it comes with your memory): the app does it now, or they no longer want it.',
  fields: { request: f.str('As it’s written on the list, in full', 2000) },
  undoToast: true,
  run({ request }, { note }) {
    if (!store.state.assistantWishes.some((w) => w.request === request)) throw new CommandError('That isn’t on the list, word for word.');
    store.state.assistantWishes = store.state.assistantWishes.filter((w) => w.request !== request);
    note(`Taken off the list for the app: ${short(request)}`);
    return {};
  },
});
