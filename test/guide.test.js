import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { GUIDE } from '../src/assistant/guide.js';

// What the assistant is told about where things are: names no longer in the app would send the user
// looking for them.
describe('the assistant’s guide to the app', () => {
  const dir = new URL('../src/ui/', import.meta.url);
  const screens = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
  it('names things as they are on the screen', () => {
    const names = [...new Set([...GUIDE.matchAll(/“([^”]+)”/g)].map((m) => m[1]))].filter((n) => n !== 'quotes');
    expect(names.length).toBeGreaterThan(25);
    expect(names.filter((n) => !screens.includes(n))).toEqual([]);
  });
});
