import { kvGet, kvSet } from '../db.js';
import { withoutKeys } from './key.js';
import { chat, entriesIn, type Said } from './history.js';
import type { Conversation } from './agent.js';

// The chat, kept on this device, apart from the practice data: what was said (which is in backups too), and the
// conversation as it stands with the API, to go on with it if it's soon enough (see agent.ts goesOn).

const RECORD = 'assistantChat';
interface Kept { entries: Said[]; conv: Conversation | null }

/** conv: null while a reply is on its way (cut off then, the conversation is started again from what was said). */
export async function keepChat(entries: Said[], conv: Conversation | null): Promise<void> {
  chat.entries = entries;
  const kept: Kept = { entries: chat.entries.map((e) => ({ ...e, text: withoutKeys(e.text) })), conv };
  await kvSet(RECORD, kept, { spill: false }).catch(() => {}); // (storage full: it goes on for now)
}
export async function loadChat(): Promise<Kept> {
  const k = ((await kvGet(RECORD).catch(() => null)) || {}) as Partial<Kept>;
  chat.entries = entriesIn(k.entries);
  return { entries: chat.entries, conv: Array.isArray(k.conv?.messages) ? k.conv! : null };
}
/** What was said, for a backup: as it's kept, without any key that was pasted in. */
export async function chatToSave(): Promise<Said[]> {
  const k = (await kvGet(RECORD).catch(() => null)) as Partial<Kept> | null;
  return entriesIn(k?.entries).map((e) => ({ ...e, text: withoutKeys(e.text) }));
}
