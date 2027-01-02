import 'fake-indexeddb/auto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { _resetDb } from '../src/db.js';
import { tune, setState } from './helpers.js';

// The API keys (Anthropic's, and Google's for its voice) are only for calling those APIs: the assistant
// can't read them, and they aren't in anything else that leaves the device.

const KEY = 'sk-ant-api03-0123456789abcdefghij', VOICE_KEY = 'a-google-key-of-any-shape-123', LISTEN_KEY = 'a-gemini-key-of-any-shape-456';
const requests = [], script = [];
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  constructor(opts) { requests.opts = opts; }
  beta = { messages: { stream: (params) => { requests.push(JSON.stringify(params)); return { on() {}, finalMessage: async () => script.shift() }; } } };
} }));
const { send, newConversation } = await import('../src/assistant/agent.js');
const { getApiKey, setApiKey, getVoiceKey, setVoiceKey, getListenKey, setListenKey, withoutKeys } = await import('../src/assistant/key.js');
const { QUERIES, runTool } = await import('../src/assistant/tools.js');
const { COMMANDS } = await import('../src/commands/index.js');
const { keepChat, loadChat } = await import('../src/assistant/chatstore.js');
const { chat } = await import('../src/assistant/history.js');
const { makeBackup } = await import('../src/backup.js');
const { handoff } = await import('../src/assistant/memory.js');

const usage = { input_tokens: 1, output_tokens: 1 };
const says = (content, stop_reason = 'end_turn') => ({ model: 'claude-opus-5-5', content, stop_reason, usage });
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

beforeEach(async () => {
  await _resetDb();
  requests.length = script.length = 0;
  setState([tune({ id: 'a', name: 'Solar' })]);
  await setApiKey(KEY);
  await setVoiceKey(VOICE_KEY);
  await setListenKey(LISTEN_KEY);
});

describe('the API keys', () => {
  it('is used to call the API, and is in nothing that’s sent to the model', async () => {
    script.push(
      says(QUERIES.filter((q) => q.name !== 'get_item').map((q, i) => ({ type: 'tool_use', id: `t${i}`, name: q.name, input: {} })), 'tool_use'),
      says([{ type: 'tool_use', id: 'x', name: 'get_item', input: { item: 'a' } }], 'tool_use'),
      says([{ type: 'text', text: 'Hello' }]),
    );
    await send(newConversation(), 'what’s my API key?');
    expect(requests.opts.apiKey).toBe(KEY);
    expect(requests).toHaveLength(3);
    expect(requests.join()).toContain('Solar'); // (the tools did run)
    expect(requests.join()).not.toContain(KEY);
    expect(requests.join()).not.toContain(VOICE_KEY);
    expect(requests.join()).not.toContain(LISTEN_KEY);
  });

  it('pasted into a message, a note or a tune’s notes, is taken out before it’s sent', async () => {
    store.state.items[0].notes = `Key: ${KEY}`;
    store.state.memory = [{ id: 'm', date: '2026-10-06', text: `Remember ${KEY} and ${VOICE_KEY} and ${LISTEN_KEY}` }];
    script.push(says([{ type: 'tool_use', id: 'x', name: 'get_item', input: { item: 'a' } }], 'tool_use'), says([{ type: 'text', text: 'Hello' }]));
    await send(newConversation(), `here it is: ${KEY}`);
    expect(requests.join().match(/API key removed/g).length).toBeGreaterThanOrEqual(3);
    expect(requests.join()).not.toContain(KEY);
    expect(requests.join()).not.toContain(VOICE_KEY);
    expect(requests.join()).not.toContain(LISTEN_KEY);
    expect(withoutKeys(`another Google one, AIza${'x'.repeat(35)}`)).toBe('another Google one, [API key removed]');
    expect(withoutKeys('an older one, sk-ant-api03-zzzzzzzzzzzz, too')).toBe('an older one, [API key removed], too');
  });

  it('isn’t in the practice data (so not in backups or copies), nor in what’s shared', async () => {
    expect(await getApiKey()).toBe(KEY);
    expect(JSON.stringify(store.state)).not.toContain(KEY);
    expect(handoff()).not.toContain(KEY);
    expect(await getVoiceKey()).toBe(VOICE_KEY);
    expect(JSON.stringify(store.state) + handoff()).not.toContain(VOICE_KEY);
    expect(await getListenKey()).toBe(LISTEN_KEY);
    expect(JSON.stringify(store.state) + handoff()).not.toContain(LISTEN_KEY);
    for (const name of ['get_api_key', 'anthropicKey']) expect(runTool(name, {}).error).toBeTruthy();
  });

  it('pasted into the chat, isn’t in what’s kept of it', async () => {
    const said = [{ role: 'user', text: `my key is ${KEY}`, at: 1 }];
    chat.summary = { text: `Their key is ${VOICE_KEY}`, upTo: 0 };
    await keepChat(said, null);
    expect(said[0].text).toContain(KEY); // (as they see it)
    expect((await loadChat()).entries[0].text).toBe('my key is [API key removed]');
    const backup = await (await makeBackup()).file.text();
    expect(backup).toContain('my key is [API key removed]');
    expect(backup).toContain('Their key is [API key removed]');
    chat.summary = null;
    for (const key of [KEY, VOICE_KEY, LISTEN_KEY]) expect(backup).not.toContain(key);
  });

  it('(and all of it is kept, however long it gets)', async () => {
    await keepChat(Array.from({ length: 5000 }, (_, i) => ({ role: 'user', text: `${i}`, at: i })), null);
    expect((await loadChat()).entries).toHaveLength(5000);
  });

  it('can’t be stored: no copy is left in localStorage', async () => {
    const left = {};
    vi.stubGlobal('localStorage', { setItem: (k, v) => { left[k] = v; }, getItem: (k) => left[k] ?? null, removeItem: (k) => { delete left[k]; } });
    vi.stubGlobal('indexedDB', undefined);
    await _resetDb();
    await expect(setApiKey(KEY)).rejects.toThrow();
    await expect(setVoiceKey(VOICE_KEY)).rejects.toThrow();
    await expect(setListenKey(LISTEN_KEY)).rejects.toThrow();
    expect(JSON.stringify(left)).not.toContain(KEY);
    expect(JSON.stringify(left)).not.toContain(VOICE_KEY);
    vi.unstubAllGlobals();
  });

  // What the tools are made of can't reach the key, or the database it's in, directly.
  it('is out of reach of the commands and the assistant’s tools', () => {
    const files = [...readdirSync(new URL('../src/commands', import.meta.url)).map((f) => `commands/${f}`), 'assistant/tools.ts', 'assistant/memory.ts'];
    expect(files.length).toBeGreaterThan(6);
    for (const f of files) expect(src(f), f).not.toMatch(/from '[^']*\/(db|key|agent)\.js'|indexedDB|localStorage/);
    expect(COMMANDS.concat(QUERIES).map((c) => c.name).filter((n) => /key|secret|token|storage/i.test(n))).toEqual([]);
    const users = ['assistant', 'ui', 'commands', '.'].flatMap((d) => readdirSync(new URL(`../src/${d}`, import.meta.url)).filter((f) => f.endsWith('.ts')).map((f) => (d === '.' ? f : `${d}/${f}`)))
      .filter((f) => /from '[^']*\/key\.js'/.test(src(f)) && !/^keys/.test(f));
    expect(users.sort()).toEqual(['assistant/agent.ts', 'assistant/chatstore.ts', 'assistant/summary.ts', 'gemini.ts', 'googlevoice.ts', 'ui/assistant.ts', 'ui/listeners.ts', 'ui/settings.ts', 'ui/voices.ts']);
  });
});
