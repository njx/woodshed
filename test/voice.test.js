import { describe, it, expect } from 'vitest';
import { speakable, sentences } from '../src/voice.js';

describe('a reply, as it’s said', () => {
  it('drops the markup, with a pause after each thing in a list', () => {
    expect(speakable('Added **two** tunes:\n- *Solar*\n- Body and Soul')).toBe('Added two tunes:\nSolar.\nBody and Soul.');
  });
  it('says music symbols as words', () => {
    expect(speakable('Try B♭m7, then E♭7 and A♭Δ7.')).toBe('Try B flat minor 7, then E flat 7 and A flat major 7.');
    expect(speakable('F#m to Bø7')).toBe('F sharp minor to B half diminished');
    expect(speakable('Cmaj7 with a ♭9 in C♯')).toBe('C major 7 with a flat 9 in C sharp');
    expect(speakable('Work on ii–V–I, then a iii-VI-ii-V.')).toBe('Work on two five one, then a three six two five.');
  });
  it('leaves ordinary words alone', () => {
    const text = 'I’d play A Night in Tunisia at 120. Are you warmed up? Dmitri will be, I think — well-rested.';
    expect(speakable(text)).toBe(text);
  });
  it('is read a sentence at a time as it arrives', () => {
    expect(sentences('Play Solar. It’s in', 0)).toEqual({ said: 'Play Solar. ', to: 12 });
    expect(sentences('Play Solar. It’s in', 12)).toEqual({ said: '', to: 12 });
    expect(sentences('Play Solar. It’s in C', 12, true)).toEqual({ said: 'It’s in C', to: 21 });
  });
});
