import type { Id } from './types.js';

// Built-in exercises: ones the app itself does something with, so each has a fixed id and keeps
// its name, and can't be deleted (set it to Off to leave it out). Long tones: the tuner records
// each long tone it saves as practice of it (see commands/tuner.ts). They're made from the starter
// exercise of the same name (see store.ts ensureBuiltins).

export const LONG_TONES = 'long-tones';
export const BUILTINS: Record<Id, { name: string }> = {
  [LONG_TONES]: { name: 'Long tones' },
};
export const isBuiltin = (id: Id): boolean => Object.hasOwn(BUILTINS, id);
