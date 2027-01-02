// When someone's done talking (for the hands-free chat: see ui/handsfree.ts), from how loud the mic is and
// whether what it hears is a note: a pause after some speech is the end of a turn; a note held is someone
// playing, not talking.

const START_MS = 250; // the start isn't listened to: the beep that says it's listening
// This long without a sound: they're done. Longer once they've been talking a while: they're telling it something, and stop to think.
const PAUSE_MS = 1800, LONG_PAUSE_MS = 2800, WHILE_MS = 12000;
const LOUD_MS = 120; // sound for this long at a stretch is someone starting to talk (not a click)
const ENOUGH_MS = 300; // less talking than this in all is a cough, or a chair
const HELD_MS = 1400; // one note held this long: playing (longer than an “um”)
const SPOKE_MS = 700; // talking for this long before it: that's sent, rather than lost
const IDLE_MS = 25000; // nothing said for this long
const LONGEST_MS = 4.5 * 60000;
const OVER_DB = 9; // over the room's own noise by this much: a sound
const STILL_DB = 6; // and by this much, once they're talking: the ends of things are said quietly
const FAINTEST_DB = -62;
const GAP_MS = 200; // the readings can be this far apart, on a busy phone

export type Turn = 'wait' | 'talking' | 'done' | 'playing' | 'idle';

export class TurnTaker {
  private t0: number | null = null;
  private last = 0;
  private stretch = 0; // the sound going on now (ms)
  private quietAt = 0; // when there was last a sound
  private talked = 0; // in all (ms)
  private began: number | null = null;
  private note: { midi: number; since: number } | null = null;

  /** room: how loud it is with no one talking (dB), if that's known from before. */
  constructor(private room: number | null = null) {}
  get quiet(): number | null { return this.room; }
  /** When they started talking (ms after the first reading), or null if they haven't. */
  get from(): number | null { return this.began; }

  /** A reading: when (ms), how loud (dB), and the note heard, if it's clearly one. */
  add(at: number, db: number, midi: number | null): Turn {
    this.t0 ??= at;
    const t = at - this.t0, dt = Math.min(t - this.last, GAP_MS);
    this.last = t;
    if (t < START_MS) return 'wait';
    this.room ??= Math.min(db, -35);
    const loud = db > Math.max(this.room + (this.began == null ? OVER_DB : STILL_DB), FAINTEST_DB);
    // (The room's noise: down to a quieter moment at once, up only slowly, and hardly at all in speech.)
    this.room = db < this.room ? db : this.room + (db - this.room) * (loud ? 0.0005 : 0.02) * (dt / 30);

    if (loud && midi != null) {
      if (this.note?.midi !== midi) this.note = { midi, since: t };
      else if (t - this.note.since >= HELD_MS) return this.began != null && this.note.since - this.began > SPOKE_MS ? 'done' : 'playing';
    } else this.note = null;

    if (loud) {
      this.stretch += dt;
      this.quietAt = t;
      if (this.stretch >= LOUD_MS) {
        this.began ??= t - this.stretch;
        this.talked += this.talked ? dt : this.stretch;
      }
    } else if (t - this.quietAt > 80) this.stretch = 0;

    if (this.began == null) return t > IDLE_MS ? 'idle' : 'wait';
    if (t - this.began > LONGEST_MS) return 'done';
    const pause = PAUSE_MS + (LONG_PAUSE_MS - PAUSE_MS) * Math.min(1, (this.quietAt - this.began) / WHILE_MS);
    if (t - this.quietAt < pause) return 'talking';
    if (this.talked >= ENOUGH_MS) return 'done';
    this.began = null; // (that was nothing)
    this.talked = 0;
    return t > IDLE_MS ? 'idle' : 'wait';
  }
}
