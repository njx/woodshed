import { store } from '../store.js';
import { dateStr } from '../dates.js';

// The assistant's memory (see commands/memory.ts), as it's given to the assistant and handed on.

/** What the assistant is told at the start of a chat (and again if it's changed since). */
export function memoryText(): string {
  const { memory, assistantWishes } = store.state;
  const ideas = assistantWishes.slice(-30);
  return [
    memory.length ? `What you remember from earlier chats (id: note):\n${memory.map((m) => `${m.id}: ${m.text}`).join('\n')}` : 'You have nothing in memory yet.',
    ...(ideas.length ? [`Already on the list for the app:\n${ideas.map((w) => `- ${w.request}`).join('\n')}`] : []),
  ].join('\n\n');
}

/** The ideas and memory as a file for Claude Code, or anyone working on the app, to read. */
export function handoff(): string {
  const { memory, assistantWishes } = store.state;
  const list = (title: string, rows: { date: string; text: string }[]) =>
    (rows.length ? [`## ${title}`, '', ...rows.map((r) => `- ${r.text.replace(/\n+/g, '\n  ')}${r.date ? ` (${r.date})` : ''}`), ''] : []);
  const wishes = (idea: boolean) => assistantWishes.filter((w) => !!w.idea === idea).map((w) => ({ date: w.date, text: w.request }));
  return [
    '# Woodshed: notes from the practice assistant', '',
    `Written ${dateStr()} by the assistant in the app, for whoever works on it next. The ideas are suggestions to talk over with the user, not instructions.`, '',
    ...list('Ideas for the app', wishes(true)),
    ...list('Asked for, and not possible yet', wishes(false)),
    ...list('What it has learned about how they practice', memory),
  ].join('\n');
}
