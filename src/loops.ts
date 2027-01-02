import type { Grid, Loop } from './types.js';

// Loops in a recording, to slow down and learn from (see slow.ts). A recording has one grid of bar lines:
// some are marked at a time, set by ear, and those between two marks are spaced evenly. Past the last one
// they go on at the same pace, so once one chorus is marked the next ones are there to start from. A loop
// is so many bars of it. So loops of any size share their bounds, and moving one moves it for them all.

const SMALLEST = 0.08; // seconds a bar can't be less than

const sorted = (marks: Grid['marks']) => [...marks].sort((a, b) => a.bar - b.bar);

/** When a bar starts (seconds). Bars count from 0, at the start of the first loop marked; before it, they're negative. */
export function timeOf({ marks, chorus }: Grid, bar: number): number {
  const first = marks[0], last = marks[marks.length - 1];
  // (Before or after them all: at the pace of the nearest chorus, or as much of one as there is.)
  let a = first, b = last;
  if (bar > last.bar) a = marks.findLast((m) => m.bar <= last.bar - chorus) ?? first;
  else if (bar < first.bar) b = marks.find((m) => m.bar >= first.bar + chorus) ?? last;
  else { b = marks.find((m) => m.bar >= bar && m !== first)!; a = marks[marks.indexOf(b) - 1]; }
  const from = bar > last.bar ? last : a;
  return from.at + ((bar - from.bar) * (b.at - a.at)) / (b.bar - a.bar);
}
/** The bar sounding at a time. */
export function barAt(g: Grid, t: number): number {
  const { marks } = g, first = marks[0], last = marks[marks.length - 1];
  if (t >= last.at) return last.bar + Math.floor((t - last.at) / (timeOf(g, last.bar + 1) - last.at) + 1e-6);
  if (t < first.at) return first.bar + Math.floor((t - first.at) / (first.at - timeOf(g, first.bar - 1)) + 1e-6);
  const i = marks.findLastIndex((m) => m.at <= t), a = marks[i], b = marks[i + 1];
  return a.bar + Math.floor(((t - a.at) / (b.at - a.at)) * (b.bar - a.bar) + 1e-6);
}
/** When the bar before a loop starts, to lead into it (or the start of the recording). */
export const leadTime = (g: Grid, l: Loop): number => Math.max(0, timeOf(g, l.from - 1));
export const bounds = (g: Grid, l: Loop): [number, number] => [timeOf(g, l.from), timeOf(g, l.from + l.bars)];

/** The loop of a size a bar is in: a chorus, or so many bars of one, counted from its start. */
export function loopAt({ chorus }: Grid, bar: number, size: number): Loop {
  const top = Math.floor(bar / chorus) * chorus, n = Math.min(size, chorus);
  const from = top + Math.floor((bar - top) / n) * n;
  return { from, bars: Math.min(n, top + chorus - from) }; // (the last of a chorus can be shorter)
}
/** The sizes to offer, for a chorus: 1, 2, 4… and a whole one. */
export const sizes = (chorus: number): number[] => [...[1, 2, 4, 8, 16].filter((n) => n < chorus), chorus];

/**
 * A loop's start or end, moved by so many seconds. rest: everything after moves along with it; otherwise only
 * that bound does. Either way its other bound stays, and so does all that's before. (One that had only been
 * worked out is marked where it was, so it holds.)
 */
export function nudge(g: Grid, l: Loop, edge: 'start' | 'end', by: number, rest: boolean): Grid {
  const bar = edge === 'start' ? l.from : l.from + l.bars;
  const marks = new Map(g.marks.map((m) => [m.bar, m.at]));
  const hold = (b: number) => { if (!marks.has(b) && timeOf(g, b) >= 0) marks.set(b, timeOf(g, b)); };
  hold(bar - l.bars);
  if (edge === 'start' || !rest) hold(bar + l.bars);
  const was = timeOf(g, bar), all = sorted([...marks].map(([b, at]) => ({ bar: b, at })));
  const before = all.findLast((m) => m.bar < bar), after = all.find((m) => m.bar > bar);
  let at = Math.max(0, was + by);
  if (before) at = Math.max(at, before.at + SMALLEST * (bar - before.bar));
  if (after && !rest) at = Math.min(at, after.at - SMALLEST * (after.bar - bar));
  marks.set(bar, at);
  if (rest) for (const m of all) if (m.bar > bar) marks.set(m.bar, m.at + at - was);
  return { ...g, marks: sorted([...marks].map(([b, t]) => ({ bar: b, at: t }))) };
}

/** A grid from the first loop marked: so many bars, in a tune with so many in a chorus. */
export const firstGrid = (start: number, end: number, bars: number, chorus: number): Grid =>
  ({ chorus, marks: [{ bar: 0, at: start }, { bar: bars, at: end }] });

/**
 * A grid from tapping on the 1 of each bar, for a few: evenly spaced, as near to them all as can be (nobody
 * taps exactly). One that was missed is allowed for. The first tap is the first bar. Null for too few.
 */
export function tappedGrid(taps: number[], chorus: number): Grid | null {
  if (taps.length < 3) return null;
  const gaps = taps.slice(1).map((t, i) => t - taps[i]), usual = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  if (!(usual > 0.3)) return null;
  const at = [0];
  for (const gap of gaps) at.push(at[at.length - 1] + Math.max(1, Math.round(gap / usual)));
  const n = taps.length, mid = at.reduce((a, b) => a + b) / n, mean = taps.reduce((a, b) => a + b) / n;
  const bar = at.reduce((sum, x, i) => sum + (x - mid) * (taps[i] - mean), 0) / at.reduce((sum, x) => sum + (x - mid) ** 2, 0);
  const start = Math.max(0, mean - mid * bar), last = at[n - 1];
  return { chorus, marks: [{ bar: 0, at: start }, { bar: last, at: start + last * bar }] };
}
/** The same lines, with the choruses counted from another bar. */
export const countFrom = (g: Grid, bar: number): Grid => ({ ...g, marks: g.marks.map((m) => ({ bar: m.bar - bar, at: m.at })) });

/** That loop is another number of bars than was thought: the same stretch of time, counted again. */
export function recount(g: Grid, l: Loop, bars: number): { grid: Grid; loop: Loop } {
  const [start, end] = bounds(g, l), to = l.from + l.bars;
  const marks = [
    ...g.marks.filter((m) => m.bar < l.from), { bar: l.from, at: start }, { bar: l.from + bars, at: end },
    ...g.marks.filter((m) => m.bar > to).map((m) => ({ bar: m.bar + bars - l.bars, at: m.at })),
  ];
  return { grid: { chorus: g.chorus === l.bars || g.chorus < bars ? bars : g.chorus, marks }, loop: { from: l.from, bars } };
}

/** How many bars a stretch probably is: a chorus of the tune if that makes sense, or else a round number. */
export function guessBars(seconds: number, chorus: number): number {
  const fits = (n: number) => seconds / n >= 0.8 && seconds / n <= 2.6; // (a bar of four, at 300 to 92)
  const likely = [chorus, 32, 12, 16, 8, 4, 2, 1, 24, 64].filter((n, i, all) => n > 0 && all.indexOf(n) === i);
  return likely.find(fits) ?? likely.reduce((a, b) => (Math.abs(seconds / b - 1.5) < Math.abs(seconds / a - 1.5) ? b : a));
}

/** Where a loop is, in words. */
export function placeOf({ chorus }: Grid, l: Loop): string {
  const n = Math.floor(l.from / chorus), at = l.from - n * chorus;
  const which = n >= 0 ? `Chorus ${n + 1}` : n === -1 ? 'Before the first chorus' : `${-n} choruses before`;
  if (l.bars >= chorus) return which;
  return `${which} · bar${l.bars > 1 ? 's' : ''} ${at + 1}${l.bars > 1 ? `–${at + l.bars}` : ''}`;
}
