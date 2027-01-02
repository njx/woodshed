import { active, activeNow, timeOn, timeOnEach } from '../active.js';
import { running, practicedMs, timeByDay, practiceDays, streak, lessonsByDay } from '../practicetime.js';
import { store } from '../store.js';
import { LEVELS, PRIORITIES, TRANSPOSITIONS, CATEGORIES, KEY_MODES } from '../constants.js';
import { dateStr, daysBetween, addDays, parseDate } from '../dates.js';
import { lookBack } from './history.js';
import { shapeOf, concertName, writtenNote } from '../pitch.js';
import { toneDays } from '../longtones.js';
import { keyName } from '../keys.js';
import { itemStats, itemById, planEntry, playTempo } from '../practice.js';
import { standings, wrapItems } from '../nextup.js';
import { tempoByKey, keyTempo } from '../tempo.js';
import { ensurePlan, itemStatus } from '../plan.js';
import { chartFor } from '../charts.js';
import { chartToText, chartShift, usesSharps, progressions, noteName } from '../chords.js';
import { SHAPES, typeInfo } from '../theory.js';
import { keyFamiliarity, keySessions, entryKeys } from '../keystats.js';
import { openTodos, entriesFor, FLAGS, noteFromLastTime, todaysNextNote } from '../diary.js';
import { recordingsFor } from '../listen.js';
import { linkSite } from '../links.js';
import { alphabetical, shuffled } from '../util.js';
import { COMMANDS, exec, type Done } from '../commands/index.js';
import { command, f, toolSchema, forAssistant, readInput, CommandError, type Command } from '../commands/core.js';
import type Anthropic from '@anthropic-ai/sdk';
import type { DateStr, Exercise, Id, Item, Key, Level, LogEntry, LongTone, Tune, Vary } from '../types.js';

// The practice assistant's tools: a few queries (below) that look things up, and every command in
// the registry (commands/) that has a description — the same ones the app's buttons run, so the
// assistant does exactly what a tap would. Each one's input schema is made from its fields (strict
// in the sense that every property is listed; optional ones accept null). Key names going in and
// out are as written for the instrument the user is viewing, which is what they see in the app.

export { validate, concertKey } from '../commands/core.js';

// What a tool returns, sent back to the model as JSON (an object, or a list): `error` is set when
// it couldn't do what was asked.
export interface ToolResult { error?: string }

// An item, as the tools read it: `vary`, `style` and `category` on either type (undefined on the
// type that doesn't have it).
type AnyItem = (Tune & { vary?: undefined; category?: undefined }) | (Exercise & { style?: undefined });

const view = () => store.state.settings.view;
const levelLabel = (l: Level) => LEVELS[l ?? 0].label.toLowerCase();
const writtenName = (k: Key) => keyName(k, view());
const rootName = (r: number) => keyName(r % 12, view());
const typeLabel = (kind: Vary['kind'], id: string) => typeInfo(kind, id)?.label || id;
const varySummary = (t: { vary: Vary | null }) => (t.vary ? {
  varies: t.vary.kind,
  types: t.vary.types.map((id) => typeLabel(t.vary!.kind, id)),
  shape: SHAPES[t.vary.shape]?.label,
  ...(t.vary.shape === 'custom' ? { pattern: t.vary.pattern } : {}),
} : {});

function itemSummary(t: Item, stats: ReturnType<typeof itemStats>) {
  const s = stats.get(t.id);
  return {
    id: t.id,
    name: t.name,
    type: t.type,
    ...(t.type === 'tune' ? { style: t.style, keys: t.keys.map(writtenName) } : {
      category: CATEGORIES[t.category],
      key_mode: KEY_MODES[t.keyMode]?.label,
      keys_per_session: t.keyMode === 'none' ? 0 : t.keysPerSession,
      ...(t.timer ? { timer_minutes: t.timer } : {}),
      ...(t.place ? { place_in_set: t.place } : {}),
      has_notation: !!(t.abc || t.vary),
      ...varySummary(t),
      ...(t.notes ? { notes: t.notes } : {}),
      use: t.solo ? 'own' : t.tunesOnly || t.fromTune ? 'tunes' : 'either',
    }),
    level: levelLabel(t.level),
    priority: PRIORITIES[(t.priority || 3) - 1].label.toLowerCase(),
    status: itemStatus(t),
    ...(t.type === 'tune' && t.transcribe ? { to_transcribe: true } : {}),
    last_played: s?.last || null,
    times_played: s?.count || 0,
    days_played: s?.days || 0,
    ...(s?.ratings.length ? { recent_ratings: s.ratings.slice(-5).map((r) => r || 'none').join(', ') } : {}), // (oldest first)
    tempo: t.tempo || null,
    // A scale or arpeggio: its tempo in each key (others start at tempo).
    ...(tempoByKey(t) && t.keyTempos ? { tempo_in_key: Object.fromEntries(Object.entries(t.keyTempos).map(([k, b]) => [rootName(Number(k)), b])) } : {}),
  };
}

// Just enough to pick one out of a long list.
const briefly = (t: Item, stats: ReturnType<typeof itemStats>) => ({
  id: t.id, name: t.name, ...(t.type === 'tune' ? { keys: t.keys.map(writtenName) } : {}),
  level: levelLabel(t.level), days_played: stats.get(t.id)?.days || 0, last_played: stats.get(t.id)?.last || null,
});

// A tune's chart as text, in its first usual key, written for the instrument being viewed.
function chartText(t: Tune) {
  const chart = chartFor(t);
  if (!chart) return null;
  const key = t.keys?.[0] ?? chart.key ?? 0;
  const written = (((key % 12) + TRANSPOSITIONS[view()].offset) % 12) + (key >= 12 ? 12 : 0);
  return `In ${writtenName(key)}, ${chart.meter}:\n${chartToText(chart, { shift: chartShift(chart, key, view()), sharps: usesSharps(written) })}`;
}

// A tune's main progressions, named by Roman numeral, in its first usual key (written).
function progressionList(t: Tune) {
  const chart = chartFor(t);
  if (!chart) return null;
  const key = t.keys?.[0] ?? chart.key ?? 0;
  const shift = chartShift(chart, key, view());
  const sharps = usesSharps((((key % 12) + TRANSPOSITIONS[view()].offset) % 12) + (key >= 12 ? 12 : 0));
  return progressions(chart).slice(0, 6).map((p) => `${p.name} in ${noteName(p.target + shift, sharps).replace('♭', 'b').replace('♯', '#')}${p.minor ? 'm' : ''} (×${p.count})`);
}

function planSummary() {
  ensurePlan();
  const now = active();
  const stats = itemStats();
  const ask = standings({ beforeToday: true });
  return store.state.plan!.items.map((it) => { // (ensurePlan made it)
    const t: AnyItem | undefined = itemById(it.itemId);
    if (!t) return null;
    const e = planEntry(it);
    return {
      entry_id: it.pid,
      item_id: t.id,
      name: t.name,
      type: t.type,
      group: it.bucket,
      ...(it.warmup || it.bucket === 'always' ? {} : { why: ask(t).label }),
      key: it.key != null ? writtenName(it.key) : null,
      new_key: !!it.alt,
      ...(it.how ? { how_today: it.how } : {}),
      ...(t.notes ? { notes: t.notes } : {}),
      keys: it.keys?.map(rootName),
      ...(it.types?.length && t.vary ? { types: it.types.map((id) => typeLabel(t.vary!.kind, id)) } : {}),
      tempo: playTempo(t, it), // (a warm-up's own)
      ...(tempoByKey(t) && !it.warmup && it.keys?.length ? { tempo_in_each_key: it.keys.map((k) => keyTempo(t, k)) } : {}),
      ...(it.warmup ? { warm_up_for: itemById(it.warmup)?.name } : {}),
      ...(it.prog ? { progression: it.prog.name } : {}),
      played: !!e,
      ...(now?.pid === it.pid ? { going_now: true } : {}),
      ...(!it.warmup && timeOn(t.id) >= 30000 ? { minutes_today: Math.round(timeOn(t.id) / 60000) } : {}),
      rating: e?.rating || null,
      level: levelLabel(t.level),
      last_played: stats.get(t.id)?.last || null,
    };
  }).filter((p) => p !== null);
}

// A short snapshot added to each message so the assistant starts with the basics.
export function appSnapshot(): string {
  const s = store.state.settings;
  const today = dateStr();
  const last = noteFromLastTime();
  const plan = planSummary(), now = activeNow();
  const tunes = store.state.items.filter((t) => t.type === 'tune');
  return [
    `Today is ${today}. Keys and notes are shown as written for ${s.view === 'c' ? 'concert pitch' : `${TRANSPOSITIONS[s.view].label.toLowerCase()} (a ${TRANSPOSITIONS[s.view].key} instrument)`}; the instruments they play: ${s.instruments.map((i) => TRANSPOSITIONS[i].label).join(', ')}.`,
    `Library: ${tunes.length} tunes, ${store.state.items.length - tunes.length} exercises.`,
    `Today's set: ${plan.map((p) => `${p.name}${p.played ? ' (played)' : ''}`).join('; ') || 'empty'}.`,
    ...(now ? [`Practicing now: ${now.t.name} (entry ${now.it.pid}), ${Math.round(timeOn(now.t.id) / 60000)} min today.`] : []),
    ...(last ? [`Their note for next time, from ${last.date}: ${last.text}`] : []),
    `Open to-dos: ${openTodos().length}. Diary: ${store.state.diary.length} notes.`,
  ].join('\n');
}

// What comes next for an item, as in the wrap-up.
function nextUp(t: Item) {
  const s = standings()(t);
  return itemStatus(t) === 'always' ? {} : s.next ? { next: s.next, next_why: s.said ? 'they said so' : s.why } : {};
}

// What was played, by week, and what's been dropped.
const STOPPED_DAYS = 14;
function history(weeks: number, only?: Id) {
  const today = dateStr();
  const monday = (d: DateStr) => addDays(d, -((parseDate(d).getDay() + 6) % 7));
  const from = addDays(monday(today), -7 * (weeks - 1));
  const log = store.state.log.filter((e) => e.date >= from && (!only || e.itemId === only) && itemById(e.itemId))
    .sort((x, y) => x.date.localeCompare(y.date) || x.at - y.at);
  const byWeek = new Map<DateStr, Map<Id, LogEntry[]>>();
  const all = new Map<Id, Set<DateStr>>();
  for (const e of log) {
    const w = monday(e.date);
    if (!byWeek.has(w)) byWeek.set(w, new Map());
    const items = byWeek.get(w)!;
    items.set(e.itemId, [...(items.get(e.itemId) || []), e]);
    all.set(e.itemId, (all.get(e.itemId) || new Set()).add(e.date));
  }
  const played = (id: Id, es: LogEntry[]) => ({ name: itemById(id)!.name, type: itemById(id)!.type, days: new Set(es.map((e) => e.date)).size, ratings: es.map((e) => e.rating || 'none').join(', ') });
  return {
    weeks: [...byWeek].reverse().map(([week_of, items]) => ({ week_of, played: [...items].map(([id, es]) => played(id, es)).sort((x, y) => y.days - x.days) })),
    stopped: [...all].map(([id, days]) => ({ id, name: itemById(id)!.name, type: itemById(id)!.type, status: itemStatus(itemById(id)!), days: days.size, last_played: [...days].at(-1)! }))
      .filter((x) => x.days >= 2 && daysBetween(x.last_played, today) >= STOPPED_DAYS)
      .sort((x, y) => y.days - x.days).slice(0, 50),
  };
}

// ---------- Queries ----------
// Looking things up: commands that change nothing (run straight, not saved or undone).

const query = <I>(c: Omit<Command<I, object>, 'query'>): Command<I, object> => command<I, object>({ ...c, query: true });

interface SearchInput {
  query?: string; type?: Item['type']; levels?: Level[]; style?: string; key?: Key;
  focus_only?: boolean; transcribe_only?: boolean; not_played_in_days?: number;
  sort?: 'priority' | 'longest_ago' | 'recent' | 'most_played' | 'name' | 'random'; limit?: number; brief?: boolean;
}
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export const QUERIES: Command[] = [
  query<Record<string, never>>({
    name: 'get_today',
    description: "Today's practice set: each item with its entry_id (for the commands that change today's set), its group (always = an exercise in every day's set, focus, exercise, again = a tune they're working on, back = one coming back, fresh = new), why it's in the set (as its card says), suggested key(s), working tempo, and whether it's been played and how it was rated.",
    fields: {},
    run: () => ({ items: planSummary(), minutes_practiced_today: Math.round(practicedMs() / 60000), timer_running: !!running() }),
  }),
  query<{ date?: string }>({
    name: 'get_practice_sessions',
    description: "The practice timer's sessions on a day (today, the default, or an earlier one like 2026-10-24): each with its id (for set_session_minutes and remove_session), start and end (24-hour), minutes, and whether it's running; and the day's lessons' minutes.",
    fields: { date: f.opt(f.str('The day, like 2026-10-24')) },
    run: ({ date }) => {
      const day = date || dateStr();
      return {
        date: day,
        sessions: (store.state.sessions || []).filter((s) => s.date === day).map((s) => {
          const on = s.id === store.state.timing;
          const end = on ? Math.max(s.end, Date.now()) : s.end;
          return { id: s.id, start: clock(s.start), end: on ? null : clock(end), minutes: Math.round((end - s.start) / 60000), running: on };
        }),
        lesson_minutes: Math.round((lessonsByDay().get(day) || 0) / 60000),
      };
    },
  }),
  query<Record<string, never>>({
    name: 'get_wrap_up',
    description: 'The wrap-up of today’s practice: each tune and exercise played (not Always exercises), what comes next for it (again, week or rest: see set_next), why the app filled that in, or that they’ve said so; and today’s note for next time, if there is one.',
    fields: {},
    run: () => {
      const ask = standings();
      return {
        played: wrapItems().map((t) => {
          const s = ask(t);
          return { item_id: t.id, name: t.name, type: t.type, ...(itemStatus(t) === 'off' ? { left_out: true } : { next: s.next, filled_in: s.filled, why: s.why, they_said_so: s.said }) };
        }),
        note_for_next_time: todaysNextNote()?.text || null,
      };
    },
  }),
  query<{ days?: number }>({
    name: 'get_long_tones',
    description: 'Long tones the tuner timed (with its long-tone tracking on), over the last so many days (14 by default): for each note (written for the instrument, and concert), each day’s longest, average steadiness, and every one with its id (for remove_long_tone), seconds and steadiness. Steadiness (none on the first ones saved) is in cents from the note: avg (+ sharp), drift (start to end), wobble (spread around that drift); and a score 0–100 from all three (100 dead on, 2 points off for each cent off, root-mean-square). Volume (loudness, on later ones) is in dB as the mic heard it, so compare days only if it was as far away: level; spread (how uneven, around that level); shape in words; and curve, its parts in order from the level.',
    fields: { days: f.opt(f.int('1–365')) },
    run: ({ days }) => {
      const from = addDays(dateStr(), -Math.max(1, Math.min(365, days ?? 14)) + 1);
      const notes = new Map<number, Map<DateStr, LongTone[]>>();
      for (const t of store.state.longTones.filter((x) => x.date >= from).sort((a, b) => a.at - b.at)) {
        const byDay = notes.get(t.midi) ?? notes.set(t.midi, new Map()).get(t.midi)!;
        (byDay.get(t.date) ?? byDay.set(t.date, []).get(t.date)!).push(t);
      }
      const s1 = (ms: number) => Math.round(ms / 100) / 10;
      return {
        notes: [...notes].sort(([a], [b]) => a - b).map(([midi, byDay]) => ({
          note: writtenNote(midi, store.state.settings.view), concert: concertName(midi),
          days: toneDays(store.state.longTones, midi, from).map((d) => ({
            date: d.date, longest_seconds: s1(d.ms), average_steadiness: d.steady, ...(d.spread != null ? { average_volume_spread: d.spread } : {}),
            long_tones: byDay.get(d.date)!.map((t) => ({ id: t.id, seconds: s1(t.ms), ...(t.steady ? { steadiness: t.steady } : {}), ...(t.loud ? { volume: { level: t.loud.avg, spread: t.loud.spread, shape: shapeOf(t.loud).text, curve: t.loud.curve } } : {}) })),
          })),
        })),
      };
    },
  }),
  query<{ words?: string; from?: DateStr; to?: DateStr; limit?: number }>({
    name: 'get_earlier_chat',
    description: 'Look back over what you and they said in this chat, further than what you were given of it (it goes back weeks): by words in it, by day, or just the latest. Newest first, or with words, those with the most of them first.',
    fields: { words: f.opt(f.str('Words to look for, any of them', 200)), from: f.opt(f.str('From this day on, like 2026-10-24')), to: f.opt(f.str('Up to this day')), limit: f.opt(f.int('How many (20 by default, 60 at most)')) },
    run: ({ words, from, to, limit }) => lookBack({ words, from, to, limit: Math.max(1, Math.min(60, limit ?? 20)) }),
  }),
  query<SearchInput>({
    name: 'search_library',
    description: 'Search tunes and exercises. All filters are optional (null = any). Returns summaries with ids to use in other tools, and the total found. How well something is known: its level, with days_played and recent_ratings (the last five days’, oldest first), which can say more than the level. How much to read is up to you: a few that fit, or the whole list when that’s what the question needs (brief keeps a long one short).',
    fields: {
      query: f.opt(f.str('Words in the name, style or category')),
      type: f.opt(f.oneOf(['tune', 'exercise'] as const)),
      levels: f.opt(f.list(f.level())),
      style: f.opt(f.str('Tune style, e.g. Ballad, Latin, Blues, Standard')),
      key: f.opt(f.key('Only tunes usually played in this key (as written for the current instrument), e.g. "F" or "Gm"')),
      focus_only: f.opt(f.bool()),
      transcribe_only: f.opt(f.bool('Only tunes marked as ones they want to transcribe from')),
      not_played_in_days: f.opt(f.int('Only items not played in at least this many days (never played counts)')),
      sort: f.opt(f.oneOf(['priority', 'longest_ago', 'recent', 'most_played', 'name', 'random'] as const, 'random: in a random order, so with a limit it’s a draw from everything that fits')),
      limit: f.opt(f.int('How many at most, up to all of them. Left out: every exercise when type is exercise, otherwise 25')),
      brief: f.opt(f.bool('Only each one’s name, id, level, usual keys (tunes) and when it was last played: for looking over a lot of tunes')),
    },
    run: (a) => {
      const stats = itemStats();
      const q = a.query?.toLowerCase().trim();
      const today = dateStr();
      let list = store.state.items.filter((t: AnyItem) => {
        if (a.type && t.type !== a.type) return false;
        if (q && !`${t.name} ${t.style || ''} ${(t.category && CATEGORIES[t.category]) || ''}`.toLowerCase().includes(q)) return false;
        if (a.levels && !a.levels.includes(t.level ?? 0)) return false;
        if (a.style && (t.style || '').toLowerCase() !== a.style.toLowerCase()) return false;
        if (a.key != null && !(t.type === 'tune' && t.keys.includes(a.key))) return false;
        if (a.focus_only && !t.focus) return false;
        if (a.transcribe_only && !(t.type === 'tune' && t.transcribe)) return false;
        if (a.not_played_in_days) {
          const last = stats.get(t.id)?.last;
          if (last && daysBetween(last, today) < a.not_played_in_days) return false;
        }
        return true;
      });
      const last = (t: Item) => stats.get(t.id)?.last || '';
      const sorts = {
        priority: (x: Item, y: Item) => x.priority - y.priority || alphabetical(x, y),
        longest_ago: (x: Item, y: Item) => last(x).localeCompare(last(y)) || x.priority - y.priority,
        recent: (x: Item, y: Item) => last(y).localeCompare(last(x)),
        most_played: (x: Item, y: Item) => (stats.get(y.id)?.count || 0) - (stats.get(x.id)?.count || 0),
        name: (x: Item, y: Item) => alphabetical(x, y),
      };
      list = a.sort === 'random' ? shuffled(list) : list.sort(sorts[a.sort || 'priority']);
      const limit = Math.max(1, a.limit || (a.type === 'exercise' ? list.length : 25));
      return { total: list.length, items: list.slice(0, limit).map((t) => (a.brief ? briefly(t, stats) : itemSummary(t, stats))) };
    },
  }),
  query<{ from: string[]; count?: number }>({
    name: 'pick_at_random',
    description: 'Pick at random from a list you give: item ids (their names come back too), keys, numbers, anything. In the order drawn, none twice. For a real draw: left to yourself you’d keep choosing the same ones. (To draw from everything that fits a search, use search_library with sort random.)',
    fields: { from: f.list(f.str(), 'What to pick from'), count: f.opt(f.int('How many (1 if left out)')) },
    run: ({ from, count }) => {
      const pool = [...new Set(from)];
      if (!pool.length) throw new CommandError('Give at least one thing to pick from.');
      return { picked: shuffled(pool).slice(0, Math.max(1, count ?? 1)).map((x) => { const t = itemById(x); return t ? { id: t.id, name: t.name } : x; }), out_of: pool.length };
    },
  }),
  query<{ item: Id }>({
    name: 'get_item',
    description: 'Everything about one tune or exercise: details, notes, notation (exercises), the chord chart (tunes, in its first usual key, written for the instrument being viewed: one section per line, bars separated by |, % = the chord carries on, A ×2 = played twice, A 1. / A 2. = endings), recent practice history with keys, ratings and tempos, diary notes, and recordings to listen to (tunes).',
    fields: { item: f.item() },
    run: ({ item }) => {
      const t = itemById(item)!; // (checked by its field)
      const stats = itemStats();
      const history = store.state.log
        .filter((e) => e.itemId === t.id)
        .sort((x, y) => y.date.localeCompare(x.date))
        .slice(0, 12)
        .map((e) => ({ date: e.date, keys: entryKeys(e).map(t.type === 'tune' ? writtenName : rootName), rating: e.rating, tempo: e.bpm || null, ...(timeOn(t.id, e.date) >= 30000 ? { minutes: Math.round(timeOn(t.id, e.date) / 60000) } : {}), ...(e.how ? { how: e.how } : {}), ...(e.keyBpm ? { tempo_in_each_key: e.keyBpm } : {}) }));
      return {
        ...itemSummary(t, stats),
        goal_tempo: t.goalTempo || null,
        ...nextUp(t),
        notes: t.notes || '',
        // (Names only: a link itself can be all it takes to open a private file.)
        ...(t.links ? { links: t.links.map((l) => ({ name: l.name, site: linkSite(l.url) })) } : {}),
        ...(t.type === 'exercise' ? { notation_abc: t.abc || null, meter: t.meter, ...(t.harmony ? { harmony: t.harmony } : {}) } : {
          recordings: recordingsFor(t).map((r) => [r.artist, r.album, r.year].filter(Boolean).join(', ')),
          chords: chartText(t),
          progressions: progressionList(t),
        }),
        history,
        diary: entriesFor(t.id).slice(0, 8).map((e) => ({ id: e.id, date: e.date, text: e.text, flag: e.flag, done: e.done })),
      };
    },
  }),
  query<Record<string, never>>({
    name: 'get_practice_stats',
    description: 'Overall practice picture: streak and days practiced (days with something played, the timer run, or a lesson), recent days, practice time (minutes per day: the practice timer plus lessons), lessons (minutes, by day), sessions per key in the last 30 days (keys as written for the current instrument) and how familiar each key is, repertoire by level, what was played in the last week, and the minutes spent on each thing in the last 7 and 30 days (only what was started and stopped on its card, so not everything).',
    fields: {},
    run: () => {
      const log = store.state.log;
      const today = dateStr();
      const days = practiceDays();
      const fam = keyFamiliarity();
      const sess = keySessions(30);
      const tunes = store.state.items.filter((t) => t.type === 'tune');
      const lastWeek: Record<DateStr, (string | undefined)[]> = {};
      for (const e of log) {
        if (daysBetween(e.date, today) >= 7) continue;
        (lastWeek[e.date] ||= []).push(itemById(e.itemId)?.name);
      }
      return {
        streak_days: streak(),
        days_practiced_last_30: [...days].filter((d) => daysBetween(d, today) < 30).length,
        keys: [...Array(12).keys()].map((r) => ({ key: rootName(r), sessions_30d: sess[r], familiarity: Math.round(fam[r] * 10) / 10 })),
        tunes_by_level: Object.fromEntries(([3, 2, 1, 0] as const).map((l) => [levelLabel(l), tunes.filter((t) => (t.level ?? 0) === l).length])),
        last_7_days: lastWeek,
        ...Object.fromEntries([7, 30].map((days) => [`minutes_on_each_last_${days}_days`, Object.fromEntries(timeOnEach({ days }).filter((x) => x.ms >= 30000).slice(0, 40).map(({ t, ms }) => [t.name, Math.round(ms / 60000)]))])),
        minutes_practiced_by_day: Object.fromEntries([...timeByDay()].filter(([d]) => daysBetween(d, today) < 30).sort().map(([d, ms]) => [d, Math.round(ms / 60000)])),
        lessons_by_day: Object.fromEntries([...lessonsByDay()].filter(([d]) => daysBetween(d, today) < 30).sort().map(([d, ms]) => [d, Math.round(ms / 60000)])),
      };
    },
  }),
  query<{ weeks?: number; item?: Id }>({
    name: 'get_history',
    description: 'What was played, week by week (from Monday, newest first): each tune and exercise with how many days it was played that week and how it was rated each time; and what they’ve stopped doing (played on two or more days in that time, but not in the last two weeks). The best view of what they’ve been working on, and what’s been let go.',
    fields: { weeks: f.opt(f.int('How many weeks back (12 if left out; up to 104)')), item: f.opt(f.item(undefined, 'Only this tune or exercise')) },
    run: ({ weeks, item }) => history(Math.max(1, Math.min(104, weeks || 12)), item),
  }),
  query<{ open_todos_only?: boolean; flag?: keyof typeof FLAGS; since?: string; until?: string; search?: string; limit?: number }>({
    name: 'get_diary',
    description: 'Practice diary notes, newest first, with their ids: the latest 30, unless you give a limit (they’re short: reading all of them at once is fine). Flags: "remember" (things to remember while practicing) and "teacher" (questions for the teacher).',
    fields: {
      open_todos_only: f.opt(f.bool()),
      flag: f.opt(f.oneOf(Object.keys(FLAGS) as (keyof typeof FLAGS)[])),
      since: f.opt(f.str('From this day on, like 2026-10-24')),
      until: f.opt(f.str('Up to and including this day')),
      search: f.opt(f.str('Only notes with this in them, or about a tune or exercise with it in its name')),
      limit: f.opt(f.int('How many at most (give the number in the diary to read it all)')),
    },
    run: (a) => {
      let list = [...store.state.diary].sort((x, y) => y.date.localeCompare(x.date) || y.at - x.at);
      if (a.flag) list = list.filter((e) => e.flag === a.flag);
      if (a.open_todos_only) list = list.filter((e) => e.flag && !e.done);
      if (a.since) list = list.filter((e) => e.date >= a.since!);
      if (a.until) list = list.filter((e) => e.date <= a.until!);
      const q = a.search?.trim().toLowerCase();
      if (q) list = list.filter((e) => `${e.text}\n${(e.itemId && itemById(e.itemId)?.name) || ''}`.toLowerCase().includes(q));
      return list.slice(0, a.limit || 30).map((e) => ({
        id: e.id, date: e.date, text: e.text || (e.lesson ? '(lesson)' : '(recording)'), flag: e.flag, done: e.done,
        about: e.itemId ? itemById(e.itemId)?.name : null, recordings: e.media?.length || 0,
        ...(e.lesson ? { lesson: true, lesson_minutes: e.lessonMs ? Math.round(e.lessonMs / 60000) : null } : {}),
      }));
    },
  }),
];

// ---------- The tools ----------

// Every query, and every command the assistant can use (see forAssistant).
export const TOOLS: Command[] = [...QUERIES, ...COMMANDS.filter(forAssistant)];
const byName = new Map(TOOLS.map((t) => [t.name, t]));

// A change the assistant asked for that the user confirms with a tap (see Command.ask): shown
// under its reply; run() does it (as a command of its own, with its own undo).
export interface Confirm { question: string; run(): Done<unknown> }
let confirms: Confirm[] = [];
export const takeConfirms = (): Confirm[] => confirms.splice(0);

export function runTool(name: string, raw: unknown): ToolResult {
  const c = byName.get(name);
  if (!c) return { error: `Unknown tool ${name}` };
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new CommandError('Invalid input: input should be object');
    const input = readInput(c, raw as Record<string, unknown>);
    if (c.query) return c.run(input, { note() {} }) as ToolResult;
    const question = c.ask?.(input);
    if (question) {
      confirms.push({ question, run: () => exec(c, input) });
      return { needs_confirmation: question, note: 'Not done yet: the app shows the user a button to confirm it. Tell them so; don’t ask again or try another way.' } as ToolResult;
    }
    return exec(c, input).result as ToolResult;
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export const isWriteTool = (name: string): boolean => !!byName.get(name) && !byName.get(name)!.query;

// Tool definitions for the API (without the run functions).
// Not strict: the API's strict mode allows at most 16 optional (nullable) fields across all tools,
// and these tools have more. Inputs are checked here instead (readInput, before any tool runs).
export const apiTools = (): Anthropic.Beta.BetaTool[] => TOOLS.map((c) => ({
  name: c.name, description: c.description!, input_schema: toolSchema(c), eager_input_streaming: true,
}));
