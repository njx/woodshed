import { dateStr, today } from '../dates.js';
import type { DateStr } from '../types.js';

// The chat, which goes on from day to day: everything said is kept (chatstore.ts), to scroll back
// through. When a stretch of talking starts, the assistant is given the last of it word for word, and what came
// before that summed up (all of it, each time, would soon cost more than the talking). It can look
// further back (get_earlier_chat). The summing up (summary.ts) goes on a piece at a time, as the last of it gets
// long; until a piece has been summed up it's given word for word, so nothing falls between the two.

/** A message, a reply, or where a new chat was started. */
export interface Said {
  role: 'user' | 'bot' | 'new';
  text: string;
  at: number;
  /** What a reply changed, in words; undone: and the user then took back. */
  changes?: string[];
  undone?: boolean;
}

// Word for word, this much of it (characters; four or so to a token): over the first, the oldest is summed up until it's down to the second.
const FULL = 32000, LEFT = 16000;
const MOST = 64000; // given at the start, if it couldn't be summed up for a while
const AT_ONCE = 200000; // the most to sum up in one go
const LONG = 3000; // a longer message is given cut short

/** What was said up to a moment, summed up. */
export interface Summary { text: string; upTo: number }
export const chat: { entries: Said[]; summary: Summary | null } = { entries: [], summary: null };

// What's kept of an entry, from storage or a backup (so not to be trusted to be right); null if it isn't one.
function entry(x: unknown): Said | null {
  const e = x as Said & { tools?: unknown; stop?: unknown; error?: unknown };
  if (!e || typeof e.text !== 'string' || !['user', 'bot', 'new'].includes(e.role) || !Number.isFinite(e.at)) return null;
  const words = (a: unknown) => (Array.isArray(a) ? a.filter((w): w is string => typeof w === 'string') : []);
  return {
    role: e.role, text: e.text, at: e.at, changes: words(e.changes), tools: words(e.tools), ...(e.undone ? { undone: true } : {}),
    ...(typeof e.stop === 'string' ? { stop: e.stop } : {}), ...(typeof e.error === 'string' ? { error: e.error } : {}),
  } as Said;
}
export const entriesIn = (x: unknown): Said[] => (Array.isArray(x) ? x : []).map(entry).filter((e): e is Said => !!e);
/** Two chats as one, in order: what's in both is there once. */
export function joined(a: Said[], b: Said[]): Said[] {
  const seen = new Set<string>();
  return [...a, ...b]
    .filter((e) => { const k = `${e.at} ${e.role} ${e.text}`; return !seen.has(k) && !!seen.add(k); })
    .map((e, i) => ({ e, i })).sort((x, y) => x.e.at - y.e.at || x.i - y.i).map(({ e }) => e);
}

const when = (at: number) => `${dateStr(new Date(at))} ${new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
function line(e: Said, most = LONG): string {
  const text = e.text.length > most ? `${e.text.slice(0, most)}… (cut)` : e.text;
  const did = e.changes?.length ? ` [You changed: ${e.changes.join('; ')}${e.undone ? ' — they undid it' : ''}]` : '';
  return `${when(e.at)} ${e.role === 'user' ? 'They' : 'You'}: ${text}${did}`;
}

const isSaid = (e: Said) => e.role !== 'new' && !!(e.text || e.changes?.length);
// What hasn't been summed up yet: before the last new chat was started, and since.
function fresh(): { before: Said[]; since: Said[] } {
  const rest = chat.entries.filter((e) => e.at > (chat.summary?.upTo ?? -Infinity)), at = rest.map((e) => e.role).lastIndexOf('new');
  return { before: rest.slice(0, Math.max(0, at)).filter(isSaid), since: rest.slice(at + 1).filter(isSaid) };
}
/** The chat before now, as the assistant is given it ('' for none): summed up, then the last of it, since a new one was started. */
export function carried(): string {
  const out: string[] = [];
  let size = 0;
  for (const e of fresh().since.reverse()) {
    const s = line(e);
    if ((size += s.length) > MOST) break;
    out.unshift(s);
  }
  const { summary } = chat;
  return [...(summary ? [`Before, summed up (to ${when(summary.upTo)}):\n${summary.text}`] : []), ...(out.length ? [`${summary ? 'Since then, word for word:\n' : ''}${out.join('\n')}`] : [])].join('\n\n');
}
/** What's to be summed up now, if anything: what was said, and up to when. */
export function toSumUp(): { said: string; upTo: number } | null {
  const { before, since } = fresh();
  const lines = [...before, ...since].map((e) => line(e)), sizes = lines.map((l) => l.length);
  let left = sizes.slice(before.length).reduce((a, n) => a + n, 0), n = before.length;
  if (left > FULL) while (left > LEFT) left -= sizes[n++];
  for (let i = 0, size = 0; i < n; i++) if ((size += sizes[i]) > AT_ONCE) n = Math.max(1, i);
  // (A reply goes with what it's to. They can have the same time, too.)
  const all = [...before, ...since];
  while (n && n < all.length && (all[n].role === 'bot' || all[n].at === all[n - 1].at)) n++;
  return n ? { said: lines.slice(0, n).join('\n'), upTo: all[n - 1].at } : null;
}
export const summaryIn = (x: unknown): Summary | null => {
  const s = x as Summary | null;
  return s && typeof s.text === 'string' && s.text.trim() && Number.isFinite(s.upTo) ? { text: s.text, upTo: s.upTo } : null;
};
/** Two chats' summaries, for the two put together. (Made one the next time there's some to sum up.) */
export function bothSummaries(a: Summary | null, b: Summary | null): Summary | null {
  if (!a || !b || a.text.includes(b.text)) return a ?? b;
  if (b.text.includes(a.text)) return b;
  const [first, then] = a.upTo <= b.upTo ? [a, b] : [b, a];
  return { text: `${first.text}\n\n${then.text}`, upTo: then.upTo };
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
