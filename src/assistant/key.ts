import { kvGet, kvSet } from '../db.js';

// The user's API keys: Anthropic's, and Google's two if they use its voices or Gemini to listen. Each has a record of its
// own on this device, apart from the practice data, so it isn't in backups or the earlier copies. They're
// for calling those APIs and nothing else: only agent.ts, googlevoice.ts, gemini.ts and the screens that set them
// use this module; never a command or one of the assistant's tools, which is how the assistant can't
// come to read them (see test/key.test.js).

const RECORD = 'anthropicKey', VOICE_RECORD = 'googleVoiceKey', LISTEN_RECORD = 'geminiKey';
let current = '', voice = '', listen = ''; // when they were last looked up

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

/** The same, for Google's (the voice that reads replies: see googlevoice.ts). */
export const hasVoiceKey = (): boolean => !!voice;
export async function getVoiceKey(): Promise<string> {
  return (voice = ((await kvGet(VOICE_RECORD)) as string | undefined) || '');
}
export async function setVoiceKey(key: string): Promise<void> {
  await kvSet(VOICE_RECORD, key || '', { spill: false });
  voice = key || '';
}

/** The same, for Gemini (what's said to the assistant, as text: see gemini.ts). */
export const hasListenKey = (): boolean => !!listen;
export async function getListenKey(): Promise<string> {
  return (listen = ((await kvGet(LISTEN_RECORD)) as string | undefined) || '');
}
export async function setListenKey(key: string): Promise<void> {
  await kvSet(LISTEN_RECORD, key || '', { spill: false });
  listen = key || '';
}

/** Text for the assistant, without any key in it: one pasted into a note or a message, say. */
export function withoutKeys(text: string): string {
  let s = text;
  for (const key of [current, voice, listen]) if (key) s = s.replaceAll(key, '[API key removed]');
  return s.replace(/sk-ant-[\w-]{8,}|AIza[\w-]{30,}|\bAQ\.[\w-]{20,}/g, '[API key removed]');
}
