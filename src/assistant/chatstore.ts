import { kvGet, kvSet } from '../db.js';
import { withoutKeys } from './key.js';
import { chat, entriesIn, summaryIn, type Said, type Summary } from './history.js';
import type { Conversation } from './agent.js';

// The chat, kept on this device, apart from the practice data: what was said and what it comes to, summed up
// (which are in backups too), and the conversation as it stands with the API, to go on with it if it's soon
// enough (see agent.ts goesOn).

const RECORD = 'assistantChat';
interface Kept { entries: Said[]; summary: Summary | null; conv: Conversation | null }
const keyless = (entries: Said[], summary: Summary | null) => ({
  entries: entries.map((e) => ({ ...e, text: withoutKeys(e.text) })),
  summary: summary && { ...summary, text: withoutKeys(summary.text) },
});

/** conv: null while a reply is on its way (cut off then, the conversation is started again from what was said). */
export async function keepChat(entries: Said[], conv: Conversation | null): Promise<void> {
  chat.entries = entries;
  const kept: Kept = { ...keyless(entries, chat.summary), conv };
  await kvSet(RECORD, kept, { spill: false }).catch(() => {}); // (storage full: it goes on for now)
}
export async function loadChat(): Promise<Kept> {
  const k = ((await kvGet(RECORD).catch(() => null)) || {}) as Partial<Kept>;
  chat.entries = entriesIn(k.entries);
  chat.summary = summaryIn(k.summary);
  return { entries: chat.entries, summary: chat.summary, conv: Array.isArray(k.conv?.messages) ? k.conv! : null };
}
/** What was said, for a backup: as it's kept, without any key that was pasted in. */
export async function chatToSave(): Promise<{ chat: Said[]; chatSummary: Summary | null }> {
  const k = (await kvGet(RECORD).catch(() => null)) as Partial<Kept> | null;
  const { entries, summary } = keyless(entriesIn(k?.entries), summaryIn(k?.summary));
  return { chat: entries, chatSummary: summary };
}
