import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { store } from '../src/store.js';
import { exec, undo } from '../src/commands/core.js';
import { addLink, removeLink } from '../src/commands/index.js';
import { readLink, linkName, linkSite } from '../src/links.js';
import { irealName, irealUrl } from '../src/listen.js';
import { indexStandards, findStandard } from '../src/standards.js';
import { SEED_TUNES } from '../src/data/tunes.js';
import { freezeToday, tune, setState } from './helpers.js';

const DROPBOX = 'https://www.dropbox.com/scl/fi/a1b2c3/Autumn%20Leaves%20-%20Gm%20-%20140.mp3?rlkey=xyz&dl=0';

describe('reading a pasted link', () => {
  it('takes web and iReal Pro links, from the words around them', () => {
    expect(readLink(` ${DROPBOX}\n`)).toBe(DROPBOX);
    expect(readLink('Check this out: https://youtu.be/abc123 !')).toBe('https://youtu.be/abc123');
    expect(readLink('See https://example.com/a.pdf.')).toBe('https://example.com/a.pdf');
    expect(readLink('dropbox.com/scl/fi/a/b.mp3')).toBe('https://dropbox.com/scl/fi/a/b.mp3');
    expect(readLink('irealb://Solar=Davis%20Miles==Medium')).toBe('irealb://Solar=Davis%20Miles==Medium');
  });
  it('and nothing else: least of all one that would run', () => {
    for (const bad of ['', 'Autumn Leaves', 'javascript:alert(1)', 'javascript://x.com/%0Aalert(1)', 'javascript:https://x.com', 'data:text/html,<script>', 'file:///etc/passwd', 'https://']) {
      expect(readLink(bad), bad).toBeNull();
    }
  });
  it('names it from its file or song, or its site', () => {
    expect([linkName(DROPBOX), linkSite(DROPBOX)]).toEqual(['Autumn Leaves - Gm - 140', 'Dropbox']);
    expect(linkName('irealb://Girl%20From%20Ipanema%2C%20The=Jobim==Bossa')).toBe('Girl From Ipanema, The');
    expect(linkSite('irealb://Solar=Davis')).toBe('iReal Pro');
    expect(linkName('https://www.youtube.com/watch?v=abc')).toBe('YouTube');
    expect(linkName('https://www.example.com/lessons/12')).toBe('example.com');
    expect(linkName('https://example.com/100%.mp3')).toBe('100%'); // (not quite an address, but no matter)
  });
});

describe('links on a tune or exercise', () => {
  beforeEach(() => {
    freezeToday();
    setState([tune({ id: 'a', name: 'Solar' }), tune({ id: 'x', type: 'exercise', category: 'scale', keyMode: 'none' })]);
  });
  afterEach(() => vi.useRealTimers());
  const links = (n = 0) => store.state.items[n].links;

  it('are added, each with a name of its own, and removed, with undo', () => {
    exec(addLink, { item: 'a', url: DROPBOX, name: 'Slow one' });
    exec(addLink, { item: 'a', url: 'https://youtu.be/1' });
    exec(addLink, { item: 'a', url: 'https://youtu.be/2' });
    exec(addLink, { item: 'x', url: 'https://youtu.be/1' });
    expect(links().map((l) => l.name)).toEqual(['Slow one', 'YouTube', 'YouTube 2']);
    expect(links(1)).toHaveLength(1);
    expect(() => exec(addLink, { item: 'a', url: 'https://youtu.be/1' })).toThrow('already has');
    expect(() => exec(addLink, { item: 'a', url: 'javascript:alert(1)' })).toThrow('doesn’t look like a link');
    const gone = exec(removeLink, { item: 'a', name: 'YouTube' });
    expect(links().map((l) => l.url)).toEqual([DROPBOX, 'https://youtu.be/2']);
    undo(gone.undo);
    expect(links()).toHaveLength(3);
    expect(() => exec(removeLink, { item: 'a', name: 'Nope' })).toThrow('no link called');
  });
  it('are checked when loaded or imported', () => {
    setState([
      tune({ id: 'a', links: [{ name: 'Bad', url: 'javascript:alert(1)' }, { url: 'https://youtu.be/1' }, { name: 'YouTube', url: 'https://youtu.be/2' }, null, { name: 'No link' }] }),
      tune({ id: 'b', links: 'junk' }),
    ]);
    expect(links()).toEqual([{ name: 'YouTube', url: 'https://youtu.be/1' }, { name: 'YouTube 2', url: 'https://youtu.be/2' }]);
    expect(store.state.items[1]).not.toHaveProperty('links');
  });
});

describe('a tune in iReal Pro', () => {
  it('is searched for by its title there', () => {
    expect(irealUrl(tune({ name: 'So What' }))).toBe('irealb://search?So%20What');
    expect(irealName(tune({ name: 'The Girl from Ipanema' }))).toBe('Girl from Ipanema');
    expect(irealName(tune({ name: 'Trane’s tune', seedName: 'Mr PC' }))).toBe('Mr. P.C.');
    expect(irealName(tune({ name: 'A' }))).toBe('A');
  });
  it('found, for every tune in the starting list that’s in its playlists', () => {
    const index = indexStandards(JSON.parse(readFileSync('vendor/JazzStandards/JazzStandards.json', 'utf8')));
    const found = SEED_TUNES.map((t) => [t, findStandard(index, t.name)]).filter(([, x]) => x);
    expect(found.length).toBeGreaterThan(280);
    expect(found.filter(([t, x]) => !x.Title.toLowerCase().includes(irealName(t).toLowerCase())).map(([t, x]) => `${t.name}: ${x.Title}`)).toEqual([]);
  });
});
