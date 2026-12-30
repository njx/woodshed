import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { _resetDb } from '../src/db.js';
import { setVoiceKey } from '../src/assistant/key.js';
import { synthesize, pieces, googleOn, usedUp, charsUsed, keySite, chooseVoice, chosenVoice, choosePace, chosenPace } from '../src/googlevoice.js';

const KEY = 'google-key-123';
let asked, answer, left;
beforeEach(async () => {
  asked = [];
  left = {};
  answer = () => new Response(JSON.stringify({ audioContent: btoa('sound') }));
  vi.stubGlobal('localStorage', { setItem: (k, v) => { left[k] = v; }, getItem: (k) => left[k] ?? null, removeItem: (k) => { delete left[k]; } });
  vi.stubGlobal('location', { origin: 'https://example.test' });
  vi.stubGlobal('fetch', async (url, opts) => { asked.push({ url, ...opts }); return answer(); });
  await _resetDb();
  await setVoiceKey(KEY);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('Google’s voice', () => {
  it('asks for the words in the voice chosen, with the key in a header (not in the address)', async () => {
    chooseVoice('Puck');
    expect(new TextDecoder().decode(await synthesize('Play Solar.'))).toBe('sound');
    expect(asked[0].url).toBe('https://texttospeech.googleapis.com/v1/text:synthesize');
    expect(asked[0].headers['x-goog-api-key']).toBe(KEY);
    expect(asked[0].body).not.toContain(KEY);
    expect(JSON.parse(asked[0].body)).toMatchObject({ input: { text: 'Play Solar.' }, voice: { name: 'en-US-Chirp3-HD-Puck' }, audioConfig: { speakingRate: 1 } });
    expect(JSON.stringify(left)).not.toContain(KEY);
  });

  it('can have its key limited to the website, but not in the iPhone app, which isn’t on one', async () => {
    const blocked = () => new Response('{"error":{"details":[{"reason":"API_KEY_HTTP_REFERRER_BLOCKED"}]}}', { status: 403 });
    answer = blocked;
    expect(keySite()).toBe('https://example.test/*');
    await expect(synthesize('Play Solar.')).rejects.toThrow('https://example.test/*');
    vi.stubGlobal('location', { origin: 'woodshed://app' });
    expect(keySite()).toBe(null);
    await expect(synthesize('Play Solar.')).rejects.toThrow('limited to a website');
  });

  it('talks at the pace chosen, and keeps it with another voice', async () => {
    choosePace(0.9);
    chooseVoice('Charon');
    await synthesize('Play Solar.');
    expect(JSON.parse(asked[0].body)).toMatchObject({ voice: { name: 'en-US-Chirp3-HD-Charon' }, audioConfig: { speakingRate: 0.9 } });
    left['woodshed.voice'] = JSON.stringify({ voice: 'toString', pace: 7 }); // (nonsense)
    expect([chosenVoice(), chosenPace()]).toEqual(['Kore', 1]);
  });

  it('is on with a key, unless the phone’s voice is chosen', async () => {
    expect(chosenVoice()).toBe('Kore');
    expect(googleOn()).toBe(true);
    chooseVoice(null);
    expect(googleOn()).toBe(false);
    chooseVoice('Leda');
    await setVoiceKey('');
    expect(googleOn()).toBe(false);
  });

  it('counts the characters each month, and stops before the free ones run out', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-30T12:00:00Z') });
    await synthesize('x'.repeat(100));
    expect(charsUsed()).toBe(100);
    left['woodshed.voice'] = JSON.stringify({ voice: 'Kore', month: '2026-10', chars: 949_990 });
    expect(googleOn()).toBe(true);
    await synthesize('Play Solar.');
    expect(usedUp()).toBe(true);
    expect(googleOn()).toBe(false);
    vi.setSystemTime(new Date('2026-11-02T12:00:00Z'));
    expect(charsUsed()).toBe(0);
    expect(googleOn()).toBe(true);
  });

  it('says what’s wrong with a key, in words; what failed isn’t counted', async () => {
    const no = (status, why) => { answer = () => new Response(JSON.stringify({ error: { details: [{ reason: why }] } }), { status }); return expect(synthesize('Hi.')).rejects; };
    await no(400, 'API_KEY_INVALID').toThrow('doesn’t recognize that key');
    await no(403, 'API_KEY_HTTP_REFERRER_BLOCKED').toThrow('https://example.test/*');
    await no(403, 'SERVICE_DISABLED').toThrow('isn’t enabled');
    answer = () => { throw new TypeError('Failed to fetch'); };
    await expect(synthesize('Hi.')).rejects.toThrow('couldn’t reach Google');
    expect(charsUsed()).toBe(0);
  });

  it('takes a reply in pieces: the first sentence alone, then a few together, none too long', () => {
    expect(pieces('Play Solar. It’s in C minor. Then “Alone Together.” Ready?')).toEqual(['Play Solar.', 'It’s in C minor. Then “Alone Together.” Ready?']);
    expect(pieces('Two tunes:\nSolar.\nBody and Soul')).toEqual(['Two tunes:', 'Solar. Body and Soul.']);
    const long = `${'and so on it goes, '.repeat(60)}the end`;
    const cut = pieces(long);
    expect(cut.length).toBeGreaterThan(3);
    expect(Math.max(...cut.map((p) => p.length))).toBeLessThanOrEqual(301);
    expect(cut.join(' ').replace(/\s+/g, ' ')).toBe(`${long}.`);
    expect(pieces(' \n ')).toEqual([]);
    expect(pieces('Nice work! Ready for another?! Go!!')).toEqual(['Nice work.', 'Ready for another? Go.']);
  });
});
