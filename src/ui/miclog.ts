import { audioState } from '../audio.js';

// How the last tries at listening (dictation.ts) went, to find out why when it stops hearing: when each
// part of it started, and how it ended. Never what was said. Kept on this device, and added to the file
// for Claude Code (Settings → Assistant → Memory and ideas).

const KEY = 'woodshed.miclog', KEEP = 40;

// (stuck: it was being made out, and never got further.)
export type MicEnd = 'heard' | 'nothing' | 'not started' | 'error' | 'stuck' | 'heard playing' | 'gave up waiting' | 'mic stopped';
export interface MicTry {
  at: number;
  /** What listened, if not the phone (see listen.ts). */
  by?: string;
  /** Started with the mic reset, after one that failed. */
  reset: boolean;
  /** The iPhone's audio session, and the app's own audio, as it started. */
  session: string;
  audio: string;
  /** How long after the tap (ms) it was listening, had sound, and noticed speech, if it got to them. */
  listening?: number;
  sound?: number;
  speech?: number;
  results: number;
  end?: MicEnd;
  error?: string;
  ms?: number;
}

function read(): MicTry[] {
  try { const x = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; }
}
export const newTry = (reset: boolean): MicTry => ({ at: Date.now(), reset, session: navigator.audioSession?.type ?? 'none', audio: audioState(), results: 0 });
// (Again for the same one: how it ended after all.)
export function keepTry(t: MicTry): void {
  try { localStorage.setItem(KEY, JSON.stringify([...read().filter((x) => x.at !== t.at), t].slice(-KEEP))); } catch { /* (not kept) */ }
}

/** For the file for Claude Code; nothing if it's never been used. */
export function micReport(): string {
  const tries = read();
  if (!tries.length) return '';
  const s = (ms?: number) => (ms == null ? 'never' : `${(ms / 1000).toFixed(1)} s`);
  return ['', '## How the mic has done lately', '', 'Its last tries at hearing them, oldest first: how each ended, not what was said. (See src/ui/miclog.ts.)', '',
    ...tries.map((t) => `- ${new Date(t.at).toISOString()}: ${t.by ? `${t.by}, ` : ''}${t.end}${t.error ? ` (${t.error})` : ''} after ${s(t.ms)}; listening ${s(t.listening)}, sound ${s(t.sound)}, speech ${s(t.speech)}, results ${t.results}; session ${t.session}, audio ${t.audio}${t.reset ? '; mic reset first' : ''}`), ''].join('\n');
}
