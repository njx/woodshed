import { kvGet, kvSet } from '../db.js';
import { withoutKeys } from './key.js';
import { chat, trimmed, type Said } from './history.js';
import type { Conversation } from './agent.js';

// The chat, kept on this device (apart from the practice data, so not in backups): what was said, and the
// conversation as it stands with the API, to go on with it if it's soon enough (see agent.ts goesOn).

const RECORD = 'assistantChat';
interface Kept { entries: Said[]; conv: Conversation | null }

/** conv: null while a reply is on its way (cut off then, the conversation is started again from what was said). */
export async function keepChat(entries: Said[], conv: Conversation | null): Promise<void> {
  chat.entries = trimmed(entries);
  const kept: Kept = { entries: chat.entries.map((e) => ({ ...e, text: withoutKeys(e.text) })), conv };
  await kvSet(RECORD, kept, { spill: false }).catch(() => {}); // (storage full: it goes on for now)
}
export async function loadChat(): Promise<Kept> {
  const k = ((await kvGet(RECORD).catch(() => null)) || {}) as Partial<Kept>;
  chat.entries = (Array.isArray(k.entries) ? k.entries : []).filter((e) => e && typeof e.text === 'string' && ['user', 'bot', 'new'].includes(e.role) && Number.isFinite(e.at));
  return { entries: chat.entries, conv: Array.isArray(k.conv?.messages) ? k.conv! : null };
}
