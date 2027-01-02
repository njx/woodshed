import { uid } from './util.js';
import { dateStr } from './dates.js';
import { readLinks } from './links.js';
import { VARY, SHAPES, CHORDS } from './theory.js';
import { SOUNDS, SWING } from './sounds.js';
import { LEVELS, BUCKETS, NEXT, RATINGS, CATEGORIES, KEY_MODES, TRANSPOSITIONS, LEGACY_INSTRUMENTS, LISTEN_SERVICES, DEFAULT_SETTINGS } from './constants.js';
import type { Chart, DateStr, DiaryEntry, Id, Item, Key, LogEntry, LongTone, Plan, PracticeSession, Progression, Settings, Shape, State, Vary, Track } from './types.js';

// Makes saved or imported state safe to use: every field the app reads gets the type it expects.
// Ids and enum values end up in HTML attributes and class names, so anything unexpected is
// replaced (or the record dropped) rather than trusted. Runs on every load and import.

// Saved or imported data, before it's checked here: anything at all.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const ID = /^[\w-]{1,64}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isId = (x: unknown): x is Id => typeof x === 'string' && ID.test(x);
const isDate = (x: unknown): x is DateStr => typeof x === 'string' && DATE.test(x);
// (Limits only guard against junk: well beyond anything typed — a long diary entry, a solo in ABC.)
const str = (x: unknown, max = 500000): string => (typeof x === 'string' ? x.slice(0, max) : x == null ? '' : String(x).slice(0, max));
const num = (x: unknown, min: number, max: number): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : null);
const int = (x: Raw, min: number, max: number): number | null => (Number.isInteger(x) && x >= min && x <= max ? x : null);
// A table's own key (not one every object has, like 'constructor').
const has = (table: object, k: unknown): boolean => typeof k === 'string' && Object.hasOwn(table, k);
const oneOf = <T, F>(x: Raw, allowed: readonly T[], fallback: F): T | F => (allowed.includes(x) ? x : fallback);
const keyList = (a: unknown, max: number): Key[] => (Array.isArray(a) ? a.filter((k) => int(k, 0, max) != null) : []);

function item(t: Raw, ids: Set<Id>): Item | null {
  if (!t || typeof t !== 'object') return null;
  if (!isId(t.id) || ids.has(t.id)) t.id = uid();
  ids.add(t.id);
  t.type = oneOf(t.type, ['tune', 'exercise'], 'tune');
  t.name = str(t.name, 200);
  t.priority = int(t.priority, 1, 4) ?? 2;
  t.level = int(t.level, 0, LEVELS.length - 1) ?? 0; // unrated = don't know
  t.notes = str(t.notes);
  t.focus = !!t.focus;
  if (t.type === 'exercise' && t.always && !t.focus) t.always = true; // in every day's set (see plan.js itemStatus)
  else delete t.always;
  if (t.type === 'exercise' && t.solo) t.solo = true; // not for tunes: technical, on its own only
  else delete t.solo;
  if (t.type === 'exercise' && t.tunesOnly && !t.solo) t.tunesOnly = true; // only over a tune's chords (see plan.js)
  else delete t.tunesOnly;
  if (t.type === 'tune' && t.transcribe) t.transcribe = true; // one to transcribe from
  else delete t.transcribe;
  if (t.off && !t.focus && !t.always) t.off = true; // left out of the pool (see plan.js itemStatus)
  else delete t.off;
  delete t.ivl; delete t.due; // (review dates, from earlier versions)
  t.tempo = int(Math.round(t.tempo), 10, 400);
  t.goalTempo = int(Math.round(t.goalTempo), 10, 400);
  if (t.links) t.links = readLinks(t.links);
  if (!t.links?.length) delete t.links;
  if (t.type === 'tune' && t.warmupTempo != null) t.warmupTempo = int(Math.round(t.warmupTempo), 10, 400);
  if (t.warmupTempo == null) delete t.warmupTempo;
  if (t.type === 'exercise') {
    t.keys = keyList(t.keys, 11);
    t.keyMode = oneOf(t.keyMode, Object.keys(KEY_MODES), 'weak');
    t.keysPerSession = int(t.keysPerSession, 1, 12) ?? 1;
    t.abc = str(t.abc);
    t.meter = /^\d{1,2}\/\d{1,2}$/.test(t.meter) ? t.meter : '4/4';
    t.category = oneOf(t.category, Object.keys(CATEGORIES), 'other');
    t.vary = vary(t.vary);
    t.fromTune = !!t.fromTune;
    if (t.harmony != null) t.harmony = str(t.harmony, 200) || undefined; // chords it goes with (see warmups.js)
    if (t.harmony === undefined) delete t.harmony;
    if (int(t.home, 1, 23) == null) delete t.home; // the key it's written in (see abc.js homeKey)
    if (t.asWritten) t.asWritten = true; // notation shown only in C (see ui/exercise.js)
    else delete t.asWritten;
    if (int(t.timer, 1, 180) == null) delete t.timer; // minutes (see extimer.ts)
    if (int(t.place, 1, 999) == null) delete t.place;
    // A scale or arpeggio's tempo in each key (see tempo.ts).
    if (t.keyTempos && typeof t.keyTempos === 'object') {
      const kt: Record<number, number> = {};
      for (let k = 0; k < 12; k++) { const b = int(Math.round(t.keyTempos[k]), 10, 400); if (b != null) kt[k] = b; }
      if (Object.keys(kt).length) t.keyTempos = kt; else delete t.keyTempos;
    } else delete t.keyTempos;
  } else {
    t.keys = keyList(t.keys, 23);
    t.style = str(t.style || 'Standard', 60);
    t.chart = chart(t.chart);
    t.chartEdited = !!t.chartEdited && !!t.chart;
    t.mine = !!t.mine;
    if (typeof t.seedName !== 'string') delete t.seedName;
    if (Array.isArray(t.recordings)) {
      t.recordings = t.recordings.filter((r: Raw) => r && typeof r === 'object' && typeof r.artist === 'string' && r.artist.trim())
        .map((r: Raw) => ({ artist: str(r.artist, 200), album: typeof r.album === 'string' ? str(r.album, 200) : null, year: int(r.year, 1000, 3000) }));
    } else delete t.recordings;
  }
  return t;
}

// A progression for a warm-up: { name, chords: [{ d, family }] }.
function prog(p: Raw): Progression | null {
  const chords = (Array.isArray(p?.chords) ? p.chords : []).slice(0, 16)
    .filter((c: Raw) => int(c?.d, 0, 11) != null && has(CHORDS, c.family)).map((c: Raw) => ({ d: c.d, family: c.family }));
  return chords.length ? { name: str(p.name, 60), chords } : null;
}

// A tune's own chord chart (see chords.js), or null.
const Q = /^[\w#()+/]{0,40}$/;
function chart(c: Raw): Chart | null {
  if (!c || typeof c !== 'object' || !Array.isArray(c.sections) || !c.sections.length) return null;
  const chord = (x: Raw) => (x && int(x.root, 0, 11) != null && typeof x.q === 'string' && Q.test(x.q)
    ? { root: x.root, q: x.q, ...(int(x.bass, 0, 11) != null ? { bass: x.bass } : {}) } : null);
  const bar = (b: Raw) => ({ chords: (Array.isArray(b?.chords) ? b.chords : []).map(chord).filter(Boolean), alts: (Array.isArray(b?.alts) ? b.alts : []).map(chord).filter(Boolean) });
  const bars = (a: unknown) => (Array.isArray(a) ? a.slice(0, 200).map(bar) : []);
  return {
    key: int(c.key, 0, 23),
    meter: /^\d{1,2}\/\d{1,2}$/.test(c.meter) ? c.meter : '4/4',
    sections: c.sections.slice(0, 40).map((s: Raw) => ({
      label: str(s?.label, 20), repeats: int(s?.repeats, 0, 9) ?? 0, bars: bars(s?.bars),
      endings: (Array.isArray(s?.endings) ? s.endings.slice(0, 4) : []).map(bars),
    })),
  };
}

// An exercise's scale or chord variation, or null.
function vary(v: Raw): Vary | null {
  if (!v || typeof v !== 'object' || !has(VARY, v.kind)) return null;
  const known: Record<string, object> = VARY[v.kind as Vary['kind']].types;
  const types = (Array.isArray(v.types) ? v.types : []).filter((id: Raw, i: number, a: Raw[]) => has(known, id) && a.indexOf(id) === i);
  const shape = has(SHAPES, v.shape) && SHAPES[v.shape as Shape].kinds.includes(v.kind) ? v.shape : 'updown';
  return { kind: v.kind, types: types.length ? types : [...VARY[v.kind as Vary['kind']].defaults], shape, pattern: str(v.pattern, 200) };
}
const typeList = (a: unknown): string[] => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && ID.test(x)) : []);

function logEntry(e: Raw, ids: Set<Id>): LogEntry | null {
  if (!e || typeof e !== 'object' || !isDate(e.date) || !ids.has(e.itemId)) return null;
  if (!isId(e.id)) e.id = uid();
  e.at = num(e.at, 0, 8.64e15) ?? 0;
  e.key = int(e.key, 0, 23);
  if (e.keys != null) e.keys = keyList(e.keys, 11);
  if (e.types != null) e.types = typeList(e.types);
  if (e.progName != null) e.progName = str(e.progName, 60);
  if (typeof e.how === 'string' && e.how) e.how = str(e.how, 500); else delete e.how;
  if (e.pid != null && !isId(e.pid)) delete e.pid;
  if (e.warmup != null && !ids.has(e.warmup)) delete e.warmup;
  e.rating = oneOf(e.rating, RATINGS.map((r) => r.v), null);
  e.bpm = e.bpm == null ? null : int(Math.round(e.bpm), 10, 400);
  if (Array.isArray(e.keyBpm) && e.keys?.length === e.keyBpm.length) e.keyBpm = e.keyBpm.map((b: unknown) => (b == null ? null : int(Math.round(Number(b)), 10, 400)));
  else delete e.keyBpm;
  e.alt = !!e.alt;
  e.shift = int(e.shift, -11, 11);
  delete e.prev; // (from earlier versions)
  return e;
}

function diaryEntry(e: Raw, ids: Set<Id>): DiaryEntry | null {
  if (!e || typeof e !== 'object' || !isDate(e.date)) return null;
  if (!isId(e.id)) e.id = uid();
  e.at = num(e.at, 0, 8.64e15) ?? 0;
  e.text = str(e.text);
  e.flag = oneOf(e.flag, ['remember', 'teacher'], null);
  e.done = !!e.done;
  if (e.take) e.take = true; else delete e.take;
  if (e.wrap) e.wrap = true; else delete e.wrap;
  if (e.lesson) e.lesson = true; else delete e.lesson;
  e.lessonMs = e.lesson ? num(e.lessonMs, 0, 12 * 3600000) ?? undefined : undefined;
  if (e.lessonMs == null) delete e.lessonMs;
  e.itemId = ids.has(e.itemId) ? e.itemId : null;
  e.media = (Array.isArray(e.media) ? e.media : [])
    .filter((c: Raw) => c && isId(c.id))
    .map(clipOf);
  return e;
}

// A stretch of practice time (see practicetime.js).
function session(x: Raw): PracticeSession | null {
  if (!x || typeof x !== 'object' || !isDate(x.date)) return null;
  const start = num(x.start, 0, 8.64e15);
  if (start == null) return null;
  const out: PracticeSession = { id: isId(x.id) ? x.id : uid(), date: x.date, start, end: num(x.end, start, start + 86400000) ?? start };
  if (x.away) out.away = true;
  return out;
}

function longTone(x: Raw): LongTone | null {
  if (!x || typeof x !== 'object' || !isDate(x.date)) return null;
  const at = num(x.at, 0, 8.64e15), midi = num(x.midi, 0, 127), ms = num(x.ms, 0, 3600000);
  if (at == null || midi == null || ms == null) return null;
  const out: LongTone = { id: isId(x.id) ? x.id : uid(), date: x.date, at, midi: Math.round(midi), ms: Math.round(ms) };
  const st = x.steady;
  if (st && typeof st === 'object') {
    const avg = num(st.avg, -50, 50), drift = num(st.drift, -200, 200), wobble = num(st.wobble, 0, 100), score = num(st.score, 0, 100);
    if (avg != null && drift != null && wobble != null && score != null) out.steady = { avg, drift, wobble, score: Math.round(score) };
  }
  const l = x.loud;
  if (l && typeof l === 'object') {
    const avg = num(l.avg, -120, 20), spread = num(l.spread, 0, 100), curve = Array.isArray(l.curve) ? l.curve.map((v: Raw) => num(v, -120, 120)) : [];
    if (avg != null && spread != null && curve.length > 1 && curve.length <= 20 && curve.every((v: number | null) => v != null)) out.loud = { avg, spread, curve };
  }
  return out;
}

// A stored clip, as a note or a recording to slow down has it.
const clipOf = (c: Raw) => ({ id: c.id, kind: oneOf(c.kind, ['audio', 'video'], 'audio'), mime: str(c.mime, 100), ms: num(c.ms, 0, 1e9) ?? 0, size: num(c.size, 0, 1e12) ?? 0 });

// A recording to slow down (see loops.ts for its bar lines: in order, or they're no use).
function track(x: Raw, ids: Set<Id>): Track | null {
  if (!x || typeof x !== 'object' || !isId(x.id) || !x.clip || !isId(x.clip.id)) return null;
  const marks = (Array.isArray(x.grid?.marks) ? x.grid.marks : []).map((m: Raw) => ({ bar: int(m?.bar, -9999, 9999), at: num(m?.at, 0, 86400) }));
  const good = marks.length > 1 && marks.every((m: Raw, i: number) => m.bar != null && m.at != null && (!i || (m.bar > marks[i - 1].bar && m.at > marks[i - 1].at)));
  const chorus = int(x.grid?.chorus, 1, 999), from = int(x.loop?.from, -9999, 9999), bars = int(x.loop?.bars, 1, 999);
  const spots = (Array.isArray(x.spots) ? x.spots : []).filter((p: Raw) => Array.isArray(p) && num(p[0], 0, 86400) != null && num(p[1], 0, 86400) != null && p[1] > p[0]).map((p: Raw) => [p[0], p[1]]);
  const grid = good && chorus != null ? { chorus, marks } : null;
  return {
    ...x, name: str(x.name, 200).trim() || 'Recording', itemId: ids.has(x.itemId) ? x.itemId : null, clip: clipOf(x.clip),
    added: isDate(x.added) ? x.added : dateStr(), rate: num(x.rate, 0.25, 1.5) ?? 1, pitch: num(x.pitch, -12, 12) ?? 0,
    grid, loop: grid && from != null && bars != null ? { from, bars } : null,
    lead: !!x.lead, spots, spot: int(x.spot, 0, spots.length - 1),
  };
}

function plan(p: Raw, ids: Set<Id>): Plan | null {
  if (!p || typeof p !== 'object' || !isDate(p.date) || !Array.isArray(p.items)) return null;
  const pids = new Set<Id>();
  p.items = p.items.filter((it: Raw) => it && ids.has(it.itemId)).map(({ warmup, tempo, how, ...it }: Raw) => ({
    ...(ids.has(warmup) ? { warmup } : {}), // a warm-up for this tune
    ...it,
    pid: isId(it.pid) && !pids.has(it.pid) ? (pids.add(it.pid), it.pid) : (() => { const x = uid(); pids.add(x); return x; })(),
    bucket: oneOf(it.bucket, Object.keys(BUCKETS), 'back'),
    key: int(it.key, 0, 23),
    keys: it.keys == null ? it.keys : keyList(it.keys, 11),
    ...(it.types != null ? { types: typeList(it.types) } : {}),
    ...(it.prog != null ? { prog: prog(it.prog) } : {}),
    shift: int(it.shift, -11, 11),
    alt: !!it.alt,
    ...(num(it.mix, 0, 1) != null ? { mix: it.mix } : {}),
    ...(typeof it.over === 'string' ? { over: str(it.over, 60) } : {}),
    ...(int(it.overKey, 0, 23) != null ? { overKey: it.overKey } : {}),
    ...(it.form ? { form: true } : {}), // an exercise through a tune's form (see warmups.js)
    ...(ids.has(warmup) && int(Math.round(tempo), 10, 400) != null ? { tempo: Math.round(tempo) } : {}), // a warm-up's own
    ...(Array.isArray(it.parts) ? { parts: it.parts.slice(0, 12).map((n: Raw) => int(n, 1, 16)) } : {}),
    ...(['setup', 'changes'].includes(it.slot) ? { slot: it.slot } : {}),
    ...(typeof how === 'string' && how ? { how: str(how, 500) } : {}),
  }));
  p.skipped = (Array.isArray(p.skipped) ? p.skipped : []).filter(isId);
  if (p.dayKeys != null) p.dayKeys = keyList(p.dayKeys, 11);
  delete p.warmupFor; // from an earlier version
  delete p.prepped; // (from when warm-ups were added automatically)
  p.mode = oneOf(p.mode, ['own', 'day', 'tunes'], null); // ('tunes': an earlier version's, made again)
  p.focusSkipped = (Array.isArray(p.focusSkipped) ? p.focusSkipped : []).filter(isId);
  return p;
}

function settings(s: Raw): Settings {
  s = { ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) };
  for (const k of ['exercises', 'tunes'] as const) s[k] = int(s[k], 0, 8) ?? DEFAULT_SETTINGS[k];
  // (B♭, E♭, F, as earlier versions saved them: an instrument in that key, which can be changed.)
  const legacy = (x: Raw) => (typeof x === 'string' && has(LEGACY_INSTRUMENTS, x) ? LEGACY_INSTRUMENTS[x] : x);
  s.view = legacy(s.view);
  s.instruments = [...new Set((Array.isArray(s.instruments) ? s.instruments : []).map(legacy))].filter((x: Raw) => has(TRANSPOSITIONS, x));
  if (!s.instruments.length) s.instruments = ['c'];
  if (!s.instruments.includes(s.view)) s.view = s.instruments[0];
  s.listen = oneOf(s.listen, Object.keys(LISTEN_SERVICES), DEFAULT_SETTINGS.listen);
  s.priority = str(s.priority, 20);
  s.newKeys = oneOf(s.newKeys, ['mastered', 'proficient', 'never'], DEFAULT_SETTINGS.newKeys);
  s.newTunes = oneOf(s.newTunes, ['fewer', 'some', 'more'], 'some');
  s.a4 = int(s.a4, 430, 450) ?? 440;
  s.tuneOrder = oneOf(s.tuneOrder, ['mixed', 'group'], DEFAULT_SETTINGS.tuneOrder);
  s.exerciseFocus = oneOf(s.exerciseFocus, ['own', 'day'], DEFAULT_SETTINGS.exerciseFocus); // ('tunes' is gone: own)
  s.sound = oneOf(s.sound, Object.keys(SOUNDS), DEFAULT_SETTINGS.sound);
  s.swing = oneOf(s.swing, Object.keys(SWING), DEFAULT_SETTINGS.swing);
  s.recordKind = oneOf(s.recordKind, ['audio', 'video'], 'audio');
  s.recordMic = typeof s.recordMic === 'string' && s.recordMic.length < 300 ? s.recordMic : null;
  s.recordMicLabel = typeof s.recordMicLabel === 'string' && s.recordMicLabel.length < 200 ? s.recordMicLabel : null;
  if (s.metroBpm != null) s.metroBpm = int(Math.round(s.metroBpm), 10, 400) ?? 100;
  if (s.metroBeats != null) s.metroBeats = int(s.metroBeats, 1, 12) ?? 4;
  if (s.bassClick != null) s.bassClick = oneOf(s.bassClick, ['all', 'twofour', 'off'], 'twofour');
  if (s.metroBass != null) s.metroBass = !!s.metroBass;
  if (s.bassCountIn != null) s.bassCountIn = int(s.bassCountIn, 0, 2) ?? 1;
  return s;
}

export function sanitizeState(s: Raw): State {
  const ids = new Set<Id>();
  s.items = (Array.isArray(s.items) ? s.items : []).map((t: Raw) => item(t, ids)).filter(Boolean);
  s.log = (Array.isArray(s.log) ? s.log : []).map((e: Raw) => logEntry(e, ids)).filter(Boolean);
  s.diary = (Array.isArray(s.diary) ? s.diary : []).map((e: Raw) => diaryEntry(e, ids)).filter(Boolean);
  s.plan = plan(s.plan, ids);
  s.settings = settings(s.settings);
  s.sessions = (Array.isArray(s.sessions) ? s.sessions : []).map(session).filter(Boolean);
  const DAY_MS = 24 * 3600000;
  s.times = (Array.isArray(s.times) ? s.times : []).filter((x: Raw) => x && isId(x.id) && isDate(x.date) && ids.has(x.itemId) && isId(x.pid)
    && num(x.start, 0, 1e14) != null && num(x.end, 0, 1e14) != null && x.end >= x.start && x.end - x.start < DAY_MS)
    .map((x: Raw) => ({ id: x.id, date: x.date, itemId: x.itemId, pid: x.pid, start: x.start, end: x.end }));
  s.active = s.timing && s.times.some((x: Raw) => x.id === s.active) ? s.active : null;
  s.tracks = (Array.isArray(s.tracks) ? s.tracks : []).map((t: Raw) => track(t, ids)).filter(Boolean);
  s.longTones = (Array.isArray(s.longTones) ? s.longTones : []).map(longTone).filter(Boolean);
  // What was said in each day's wrap-up (one for a day).
  const wrapped = new Set<DateStr>();
  s.wraps = (Array.isArray(s.wraps) ? s.wraps : [])
    .filter((w: Raw) => w && isDate(w.date) && w.next && typeof w.next === 'object' && !wrapped.has(w.date) && wrapped.add(w.date))
    .map((w: Raw) => ({ date: w.date, next: Object.fromEntries(Object.entries(w.next).filter(([id, n]) => ids.has(id) && NEXT.some((x) => x.v === n))) }));
  s.greetedOn = isDate(s.greetedOn) ? s.greetedOn : null;
  // Hints dismissed (or done): shown no more (see ui/shell.js hintHtml).
  s.hintsSeen = (Array.isArray(s.hintsSeen) ? s.hintsSeen : []).filter((h: unknown) => typeof h === 'string' && /^[a-z-]{1,30}$/.test(h));
  s.timing = s.sessions.some((x: PracticeSession) => x.id === s.timing) ? s.timing : null;
  s.assistantWishes = (Array.isArray(s.assistantWishes) ? s.assistantWishes : [])
    .filter((w: Raw) => w && typeof w === 'object')
    .map((w: Raw) => ({ date: isDate(w.date) ? w.date : '', request: str(w.request, 1000), ...(w.idea ? { idea: true } : {}) }));
  const seen = new Set<Id>();
  s.memory = (Array.isArray(s.memory) ? s.memory : [])
    .filter((m: Raw) => m && typeof m === 'object' && isId(m.id) && !seen.has(m.id) && seen.add(m.id) && typeof m.text === 'string' && m.text.trim())
    .map((m: Raw) => ({ id: m.id, date: isDate(m.date) ? m.date : '', text: str(m.text, 2000) }));
  return s;
}
