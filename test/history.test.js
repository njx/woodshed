import { describe, it, expect, beforeEach } from 'vitest';
import { chat, bothSummaries, carried, entriesIn, joined, lookBack, toSumUp } from '../src/assistant/history.js';

const at = (d, h = 20) => new Date(2026, 9, d, h, 5).getTime();
const say = (role, text, when, more) => ({ role, text, at: when, ...more });
beforeEach(() => {
  chat.summary = null;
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
    chat.entries.push(...Array.from({ length: 200 }, (_, i) => say('user', `${i} ${'x'.repeat(400)}`, at(7))));
    const lines = carried().split('\n');
    expect(carried().length).toBeLessThanOrEqual(64300);
    expect(lines.at(-1)).toContain('They: 199 ');
    expect(lines.length).toBeGreaterThan(20);
    chat.entries = [say('user', 'y'.repeat(9000), at(7))];
    expect(carried().length).toBeLessThan(3100);
  });
  it('can be looked back over, by words and by day', () => {
    expect(lookBack({ words: 'solar bridge', limit: 5 }).said[0]).toContain('the bridge of Solar');
    expect(lookBack({ from: '2026-10-02', limit: 5 })).toMatchObject({ found: 2, said: [expect.stringContaining('Done.'), expect.stringContaining('Add it')] });
    expect(lookBack({ to: '2026-10-01', limit: 1 })).toMatchObject({ found: 2, said: [expect.stringContaining('halves')] });
    expect(lookBack({ words: 'nope', limit: 5 }).found).toBe(0);
  });
  describe('summed up as it gets long', () => {
    // A hundred messages and replies, some 400 characters each, a minute apart (each reply at the same time as its message).
    const long = (n = 100) => Array.from({ length: n }, (_, i) => [say('user', `ask ${i}. ${'x'.repeat(380)}`, at(7) + i * 60000), say('bot', `reply ${i}. ${'y'.repeat(380)}`, at(7) + i * 60000)]).flat();
    it('a short chat isn’t', () => expect(toSumUp()).toBe(null));
    it('the oldest of it, whole exchanges; the rest is still there word for word, with nothing between', () => {
      chat.entries = long();
      const due = toSumUp();
      const last = Number(/reply (\d+)\. y+$/.exec(due.said)[1]);
      expect(last).toBeGreaterThan(70); expect(last).toBeLessThan(90);
      expect(carried()).toContain('ask 30.'); // (till it's been summed up)
      chat.summary = { text: 'They like Solar.', upTo: due.upTo };
      const now = carried();
      expect(now).toMatch(/^Before, summed up \(to 2026-10-07 \d\d:\d\d\):\nThey like Solar\.\n\nSince then, word for word:\n/);
      expect(now).not.toContain(`reply ${last}.`);
      expect(now).toContain(`ask ${last + 1}.`);
      expect(now).toContain('reply 99.');
      expect(toSumUp()).toBe(null); // (not again until there's as much)
    });
    it('what was said before a new chat is, however short, and is still known about', () => {
      chat.entries.push(say('new', '', at(6)));
      const due = toSumUp();
      expect(due.said).toContain('the bridge of Solar');
      chat.summary = { text: 'Solar.', upTo: due.upTo };
      expect(toSumUp()).toBe(null);
      expect(carried()).toContain('Solar.');
      expect(carried()).not.toContain('word for word');
    });
    it('a very long one from before, a part at a time', () => {
      chat.entries = long(1000);
      let parts = 0;
      for (let due; (due = toSumUp()); parts++) { expect(due.said.length).toBeLessThan(202000); chat.summary = { text: 'x', upTo: due.upTo }; }
      expect(parts).toBe(4);
    });
    it('two chats’ summaries are both kept', () => {
      const a = { text: 'Old.', upTo: 5 }, b = { text: 'New.', upTo: 9 };
      expect(bothSummaries(b, a)).toEqual({ text: 'Old.\n\nNew.', upTo: 9 });
      expect(bothSummaries(null, a)).toBe(a);
      expect(bothSummaries(a, { ...a })).toEqual(a); // (the same backup again)
    });
  });
  it('two are joined in order, with what’s in both there once', () => {
    const [a, b, c, d] = chat.entries;
    expect(joined([c, d], [a, b, c])).toEqual([a, b, c, d]);
    expect(joined([], [a, b])).toEqual([a, b]); // (said at the same moment: as they were)
  });
  it('from a backup, only what makes sense is taken', () => {
    expect(entriesIn('x')).toEqual([]);
    expect(entriesIn([null, { role: 'system', text: 'x', at: 1 }, { role: 'user', text: 5, at: 1 }, { role: 'user', text: 'x' }])).toEqual([]);
    expect(entriesIn([{ role: 'bot', text: 'Hi', at: 5, tools: ['Looked', 7], changes: 'x', confirms: [{}], undo: {} }])).toEqual([{ role: 'bot', text: 'Hi', at: 5, tools: ['Looked'], changes: [] }]);
  });
});
