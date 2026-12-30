import { dateStr, today } from '../dates.js';
import type { DateStr } from '../types.js';

// The chat, which goes on from day to day: everything said is kept (chatstore.ts), to scroll back
// through. The assistant is given the last of it when a stretch of talking starts (all of it, each time,
// would soon cost more than the talking), and can look further back (get_earlier_chat).

/** A message, a reply, or where a new chat was started. */
export interface Said {
  role: 'user' | 'bot' | 'new';
  text: string;
  at: number;
  /** What a reply changed, in words; undone: and the user then took back. */
  changes?: string[];
  undone?: boolean;
}

const KEEP = 600; // entries kept
const CARRY_CHARS = 12000; // of the last of it, given at the start: about 3,000 tokens
const LONG = 1500; // a longer message is given cut short

export const chat: { entries: Said[] } = { entries: [] };
export const trimmed = <T extends Said>(entries: T[]): T[] => entries.slice(-KEEP);

const when = (at: number) => `${dateStr(new Date(at))} ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
function line(e: Said, most = LONG): string {
  const text = e.text.length > most ? `${e.text.slice(0, most)}… (cut)` : e.text;
  const did = e.changes?.length ? ` [You changed: ${e.changes.join('; ')}${e.undone ? ' — they undid it' : ''}]` : '';
  return `${when(e.at)} ${e.role === 'user' ? 'They' : 'You'}: ${text}${did}`;
}

/** The last of the chat, since a new one was started, as the assistant is given it ('' for none). */
export function carried(entries: Said[] = chat.entries): string {
  const from = entries.map((e) => e.role).lastIndexOf('new') + 1;
  const out: string[] = [];
  let size = 0;
  for (const e of entries.slice(from).reverse()) {
    if (!e.text && !e.changes?.length) continue;
    const s = line(e);
    if ((size += s.length) > CARRY_CHARS) break;
    out.unshift(s);
  }
  return out.join('\n');
}

/** What was said earlier: with these words in it (any of them, the most first), on these days, newest first. */
export function lookBack({ words, from, to, limit }: { words?: string; from?: DateStr; to?: DateStr; limit: number }): { found: number; said: string[] } {
  const want = (words || '').toLowerCase().split(/\s+/).filter(Boolean);
  const hits = chat.entries
    .map((e, i) => ({ e, i, n: want.filter((w) => e.text.toLowerCase().includes(w)).length }))
    .filter(({ e, n }) => e.role !== 'new' && e.text && (!want.length || n) && (!from || today(new Date(e.at)) >= from) && (!to || today(new Date(e.at)) <= to))
    .sort((a, b) => b.n - a.n || b.i - a.i);
  return { found: hits.length, said: hits.slice(0, limit).map(({ e }) => line(e, 600)) };
}
