import 'fake-indexeddb/auto';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { _resetDb } from '../src/db.js';
import { tune, setState } from './helpers.js';

// The Anthropic key is only for calling the API: the assistant can't read it, and it isn't in
// anything that leaves the device.

const KEY = 'sk-ant-api03-0123456789abcdefghij';
const requests = [], script = [];
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  constructor(opts) { requests.opts = opts; }
  beta = { messages: { stream: (params) => { requests.push(JSON.stringify(params)); return { on() {}, finalMessage: async () => script.shift() }; } } };
} }));
const { send, newConversation } = await import('../src/assistant/agent.js');
const { getApiKey, setApiKey, withoutKeys } = await import('../src/assistant/key.js');
const { QUERIES, runTool } = await import('../src/assistant/tools.js');
const { COMMANDS } = await import('../src/commands/index.js');
const { handoff } = await import('../src/assistant/memory.js');

const usage = { input_tokens: 1, output_tokens: 1 };
const says = (content, stop_reason = 'end_turn') => ({ model: 'claude-opus-5-5', content, stop_reason, usage });
const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');

beforeEach(async () => {
  await _resetDb();
  requests.length = script.length = 0;
  setState([tune({ id: 'a', name: 'Solar' })]);
  await setApiKey(KEY);
});

describe('the Anthropic key', () => {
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
  });

  it('pasted into a message, a note or a tune’s notes, is taken out before it’s sent', async () => {
    store.state.items[0].notes = `Key: ${KEY}`;
    store.state.memory = [{ id: 'm', date: '2026-10-06', text: `Remember ${KEY}` }];
    script.push(says([{ type: 'tool_use', id: 'x', name: 'get_item', input: { item: 'a' } }], 'tool_use'), says([{ type: 'text', text: 'Hello' }]));
    await send(newConversation(), `here it is: ${KEY}`);
    expect(requests.join().match(/API key removed/g).length).toBeGreaterThanOrEqual(3);
    expect(requests.join()).not.toContain(KEY);
    expect(withoutKeys('an older one, sk-ant-api03-zzzzzzzzzzzz, too')).toBe('an older one, [API key removed], too');
  });

  it('isn’t in the practice data (so not in backups or copies), nor in what’s shared', async () => {
    expect(await getApiKey()).toBe(KEY);
    expect(JSON.stringify(store.state)).not.toContain(KEY);
    expect(handoff()).not.toContain(KEY);
    for (const name of ['get_api_key', 'anthropicKey']) expect(runTool(name, {}).error).toBeTruthy();
  });

  it('can’t be stored: no copy is left in localStorage', async () => {
    const left = {};
    vi.stubGlobal('localStorage', { setItem: (k, v) => { left[k] = v; }, getItem: (k) => left[k] ?? null, removeItem: (k) => { delete left[k]; } });
    vi.stubGlobal('indexedDB', undefined);
    await _resetDb();
    await expect(setApiKey(KEY)).rejects.toThrow();
    expect(JSON.stringify(left)).not.toContain(KEY);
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
    expect(users.sort()).toEqual(['assistant/agent.ts', 'ui/assistant.ts', 'ui/settings.ts']);
  });
});
