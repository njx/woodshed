import { kvGet, kvSet } from '../db.js';

// The user's Anthropic API key. It has a record of its own on this device, apart from the practice
// data, so it isn't in backups or the earlier copies. It's for calling the API and nothing else: only
// agent.ts and the two screens that set it use this module; never a command or one of the
// assistant's tools, which is how the assistant can't come to read it (see test/key.test.js).

const RECORD = 'anthropicKey';
let current = ''; // when it was last looked up

/** Whether there's a key, without waiting to look (the mic has to start straight from a tap). */
export const hasKey = (): boolean => !!current;
export async function getApiKey(): Promise<string> {
  return (current = ((await kvGet(RECORD)) as string | undefined) || '');
}
// Throws if it can't be stored. (No copy of it is left in localStorage then: spill.)
export async function setApiKey(key: string): Promise<void> {
  await kvSet(RECORD, key || '', { spill: false });
  current = key || '';
}

/** Text for the assistant, without any key in it: one pasted into a note or a message, say. */
export function withoutKeys(text: string): string {
  const s = current ? text.replaceAll(current, '[API key removed]') : text;
  return s.replace(/sk-ant-[\w-]{8,}/g, '[API key removed]');
}
