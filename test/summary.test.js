import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { store } from '../src/store.js';
import { _resetDb } from '../src/db.js';
import { tune, setState } from './helpers.js';

const asked = [];
let answer;
vi.mock('@anthropic-ai/sdk', () => ({ default: class {
  beta = { messages: { stream: (params) => { asked.push(params); return { on() {}, abort() {}, finalMessage: async () => answer(params) }; } } };
} }));
const { sumUp } = await import('../src/assistant/summary.js');
const { chat } = await import('../src/assistant/history.js');
const { setApiKey } = await import('../src/assistant/key.js');

const KEY = 'sk-ant-api03-0123456789abcdefghij';
const usage = { input_tokens: 1, output_tokens: 1 };
const says = (text, stop_reason = 'end_turn') => ({ model: 'claude-opus-5-5', content: [{ type: 'text', text }], stop_reason, usage });
const text = (i = -1) => asked.at(i).messages[0].content.map((c) => c.text).join('\n');
const kept = vi.fn(async () => {});

beforeEach(async () => {
  await _resetDb();
  await setApiKey(KEY);
  setState([tune({ id: 'a', name: 'Solar' })]);
  store.state.memory = [{ id: 'm', date: '2026-10-06', text: 'When summing up the chat: always keep the week’s transcription.' }];
  asked.length = 0;
  kept.mockClear();
  answer = () => says('**Open**\n- The bridge.');
  chat.summary = { text: 'They play tenor.', upTo: 0 };
  chat.entries = Array.from({ length: 100 }, (_, i) => ({ role: i % 2 ? 'bot' : 'user', text: `${i} ${KEY} ${'x'.repeat(500)}`, at: i + 1 }));
});

describe('summing up the chat', () => {
  it('works the older part into the summary so far, by what the memory asks for', async () => {
    await sumUp(kept);
    expect(asked).toHaveLength(1);
    expect(text()).toContain('<summary_so_far>\nThey play tenor.');
    expect(text()).toContain('always keep the week’s transcription');
    expect(text()).toMatch(/<chat>\n.*They: 0 /);
    expect(text()).not.toContain(KEY);
    expect(asked[0].tools).toBeUndefined();
    expect(chat.summary.text).toBe('**Open**\n- The bridge.');
    expect(chat.summary.upTo).toBeGreaterThan(50);
    expect(chat.entries).toHaveLength(100); // (all still there)
    expect(kept).toHaveBeenCalledTimes(1);
    await sumUp(kept); // (nothing more to, yet)
    expect(asked).toHaveLength(1);
  });
  it('that fails, is cut short or comes to nothing leaves things as they were, to try again', async () => {
    for (const a of [() => { throw new Error('offline'); }, () => says('Half of', 'max_tokens'), () => says(' ')]) {
      answer = a;
      await sumUp(kept);
      expect(chat.summary).toEqual({ text: 'They play tenor.', upTo: 0 });
    }
    expect(kept).not.toHaveBeenCalled();
    answer = () => says('Better.');
    await sumUp(kept);
    expect(chat.summary.text).toBe('Better.');
  });
  it('a chat cleared meanwhile isn’t brought back by it', async () => {
    chat.summary = null;
    answer = async () => { chat.entries = [{ role: 'user', text: 'Hi', at: 999 }]; return says('Everything they said.'); };
    await sumUp(kept);
    expect(chat.summary).toBe(null);
  });
});
