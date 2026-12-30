import { describe, it, expect, beforeEach } from 'vitest';
import { chat, carried, lookBack, trimmed } from '../src/assistant/history.js';

const at = (d, h = 20) => new Date(2026, 9, d, h, 5).getTime();
const say = (role, text, when, more) => ({ role, text, at: when, ...more });
beforeEach(() => {
  chat.entries = [
    say('user', 'How do I practice the bridge of Solar?', at(1)),
    say('bot', 'Slowly, in halves.', at(1)),
    say('user', 'Add it to today', at(5)),
    say('bot', 'Done.', at(5), { changes: ['Added Solar'], undone: true }),
  ];
});

describe('the chat, from day to day', () => {
  it('hands on the last of it, with when, who and what changed', () => {
    expect(carried()).toBe([
      '2026-10-01 20:05 They: How do I practice the bridge of Solar?',
      '2026-10-01 20:05 You: Slowly, in halves.',
      '2026-10-05 20:05 They: Add it to today',
      '2026-10-05 20:05 You: Done. [You changed: Added Solar — they undid it]',
    ].join('\n'));
  });
  it('only since a new chat was started, and only so much of a long one', () => {
    chat.entries.push(say('new', '', at(6)));
    expect(carried()).toBe('');
    chat.entries.push(...Array.from({ length: 100 }, (_, i) => say('user', `${i} ${'x'.repeat(400)}`, at(7))));
    const lines = carried().split('\n');
    expect(carried().length).toBeLessThanOrEqual(12100);
    expect(lines.at(-1)).toContain('They: 99 ');
    expect(lines.length).toBeGreaterThan(20);
    chat.entries = [say('user', 'y'.repeat(9000), at(7))];
    expect(carried().length).toBeLessThan(1600);
  });
  it('can be looked back over, by words and by day', () => {
    expect(lookBack({ words: 'solar bridge', limit: 5 }).said[0]).toContain('the bridge of Solar');
    expect(lookBack({ from: '2026-10-02', limit: 5 })).toMatchObject({ found: 2, said: [expect.stringContaining('Done.'), expect.stringContaining('Add it')] });
    expect(lookBack({ to: '2026-10-01', limit: 1 })).toMatchObject({ found: 2, said: [expect.stringContaining('halves')] });
    expect(lookBack({ words: 'nope', limit: 5 }).found).toBe(0);
  });
  it('keeps the latest of a very long one', () => {
    expect(trimmed(Array.from({ length: 700 }, (_, i) => say('user', `${i}`, i)))).toHaveLength(600);
  });
});
