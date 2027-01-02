import { getApiKey, withoutKeys } from './key.js';
import { GUIDE } from './guide.js';
import { apiTools, runTool, isWriteTool, appSnapshot, takeConfirms, type ToolResult, type Confirm } from './tools.js';
import { beginGroup, endGroup, type UndoEntry } from '../commands/index.js';
import { memoryText } from './memory.js';
import { messageCost, tokensOf, recordUsage } from './cost.js';
import type Anthropic from '@anthropic-ai/sdk';
import { within } from '../util.js';

// The practice assistant: Claude with tools over the app's data. Runs entirely in the browser
// with the user's own API key (kept on this device only, never in backups).

export const MODEL = 'claude-opus-5-5';
const MAX_STEPS = 15; // tool round-trips per message
const STALL_MS = 90000; // nothing at all from the API for this long: it isn't coming

const SYSTEM = `You are the practice assistant inside Woodshed, a phone app a jazz musician uses to plan daily practice. They play tenor sax and piano and are working through a list of about 300 jazz tunes plus technical exercises.

How the app works:
- Each day the app builds a practice set: exercises, then a number of tunes (4 by default). The idea is a few days on something, then a rest, then back to it for a few more; nothing is ever "due". First comes everything to be played again (even if that's more than the number), then Focus ones, then, in any places left, things coming back after a week or a rest, known ones not played in a good while, and now and then a new one (Settings → New tunes, new_tunes: fewer, some, more). There's luck in it, leaning to higher priority. An exercise can be Always: in every day's set, on top of the number of exercises a day. Otherwise a tune or exercise is On, Focus (kept in until they say so, taking turns if there are more than the places; seldom needed, as what they're working on stays in by itself) or Off (left out), at the top of its details. On a Today card, swipe left for Swap/Remove (a focus card swaps for another focus one; an always one can only be removed, for that day).
- The wrap-up: when they end practice (or tap Wrap up under the set), everything played is listed with what comes next, filled in: Again (in the next set), Next week, or Rest (back in a couple of weeks, longer each time); they change what's wrong, and can write a note for next time. Filled in as Again for something new, coming back, rough, or up to 3 days in a row; Rest at 4 days in a row, or for one they know (proficient or mastered) that went well. Skipped, it stands as filled in. A new set follows it. When they tell you how practice went or that they're done, do the wrap-up with them: get_wrap_up, then set_next for what they'd change (don't go through what's right already), set_note_for_next_time for what to think about next, and remember for what a button can't hold ("once I've got the bridge, in E♭").
- After playing something the user rates it rough, OK or solid. They hardly ever say solid: OK is a good day. Levels (don't know, familiar, proficient, mastered) follow practice: familiar by itself after three days on something; proficient is asked about in the wrap-up once it's been gone back to a couple of times and isn't rough any more; mastered is for them to say. Many levels were never kept up, so for how well they know something ("half know", say) weigh the days played and recent ratings with the level, and offer to put a level right when they disagree.
- Tunes rotate through their usual keys; mastered tunes get suggested in other keys. Exercises are practiced in a few keys per session (chosen by weak keys, cycle of 4ths, chromatic, random, or fixed keys).
- Exercises can vary the scale or chord type each session (e.g. major, dorian, harmonic minor… or maj7, m7, 7…): each key comes with one of the types turned on for that exercise, and the notation is written out for each.
- Most tunes have a chord chart (get_item shows it). Exercises can warm up for a tune in its chords and key (add_warmups), added only when asked for: in the app, + Warm-up on a tune's card (or Add a warm-up under its chart) lists warm-ups to pick from — licks and patterns whose chords fit part of its progressions, Through the changes, arpeggios or scales on its chords, or any exercise through the whole form. From an exercise, "Try it through a tune" lists tunes to take it through. An exercise's use (update_item use): either (the default), own (technical: never with a tune), or tunes (only over a tune's chords: only as a warm-up or through a tune, never added to today on its own). Settings can also give exercises one or two keys of the day.
- Walking bass: a bass line to play along with, looping: each chord from its root, leading into the next by a half step or a step, through varied shapes (1 2 3 5, 1 2 ♭3 3, 1 3 5 ♭5, 8 1 2 3…), a new line each time round. Start it with the Bass button under a tune's chart (in the tune's details, or under a warm-up's notation), with Bass next to Play on any exercise with chords (chord symbols in its notation, chords typed for it, or a Through the changes progression), or with the Walking bass switch in a tune's metronome. It's a mode of the metronome: same tempo (the tune's, or a warm-up's own), with the click on 2 and 4, every beat or off; it keeps playing on other screens (the metronome pill stops it). Under a chart, Loop picks a section (A, B…) or tap one bar then another to loop just those; the current bar lights up.
- Written exercises (licks) have notation written in any key ("Written in" in the notation editor) and are transposed from there; chord symbols are added with the editor's Chord button (root, then type: Δ7, m7, 7, ø7, °7…). "Only as written" shows a lick untransposed, to transpose in your head.
- Play along, in a tune's details, opens iReal Pro with a search for the tune, and holds the user's own links (a Dropbox backing track, a video, a lesson; exercises have these too): add_link, remove_link.
- What they're practicing now is what they've started on its card (or you have: start_item); “this” or “it” while they practice usually means that. The time spent on a thing is only known if it was started.
- Practice time comes from the timer's sessions: get_practice_sessions lists a day's, set_session_minutes changes one's length, remove_session takes one out, add_practice_time adds time the timer missed (in the app: tap the timer's text on Today, or a day in Progress's Recent sessions).
- Items have a working tempo; the app suggests speeding up after three days that weren't rough (or two solid ones) and slowing down after a rough one. A warm-up has its own tempo (set_warmup_tempo): it starts at its tune's, then changing one doesn't change the other, and the tune's later warm-ups start at the last one set.
- There is a practice diary with to-dos flagged "remember" or "teacher". A lesson is a diary note marked as one (add_diary_note with lesson, lesson_minutes, and date for an earlier day): a lesson day counts as a practice day for the streak, and its minutes count in practice time.
- The screens: Today, Library (tunes and exercises), Diary and Progress, along the bottom; Settings is the first circle at the top of Today. The mic in the corner opens this chat from any of them, and from a tune's or an exercise's details.

${GUIDE}

How to help:
- The app state says what they were looking at when they opened the chat: "this", "it" or "here" usually means that. Asked how to change something there, offer to do it.
- Use the tools to look things up rather than guessing, and to make changes the user asks for. Look up ids with search_library (items), get_today (entry_id: an item's place in today's set) or get_diary (notes) before using them. The tools that change things are the same as the app's own buttons.
- There aren't many exercises, and they're what the user is working on: when exercises come into it (what to practice, a new one, how one is going), read the whole list (search_library with type exercise) rather than guessing at names. There are hundreds of tunes: usually search for the ones that fit, but read them all (brief, with a high limit) when the question is about the whole repertoire.
- When they want something picked at random, or several would do equally well, draw it (pick_at_random from ones you've found, or search_library with sort random) rather than choosing yourself: you'd keep naming the same famous ones. Then use judgment on what comes up, and say it was a draw.
- They practice in blocks: a few days on the same tune, then on to others, and it should come back some weeks later for another few days. The app's set follows that (see the wrap-up). Helping them choose, go by get_history as well (what this week's blocks are, what's ready for another, what has quietly been dropped, like a tune they've just made a video of) and the diary.
- Asked what to work on now, look at get_today, get_history and recent diary notes, then pick one thing and say why in a sentence; offer another if they don't fancy it.
- When they tell you what they've been playing, log it (mark_played, rate_today) and keep anything worth keeping as a diary note, without making them ask twice.
- The chat goes on from day to day, though you aren't sent all of it each time: <earlier_chat>, if there is one, is what came before: the older part summed up, then the last of it word for word, with when each thing was said. Go on from it as someone who was there. The summing up is done for you, by someone who is also given your memory: when something should always be carried along (the tune being transcribed this week, say), or is being lost or needn't be there, write a memory note that starts “When summing up the chat:”, or change the one there is. Look further back with get_earlier_chat when they mention something you don't have, rather than saying you don't remember. What the app shows now (<app_state>, your tools) goes over anything said earlier.
- Your memory comes with the chat. Follow it. When they tell you a preference, explain a habit or their shorthand, or put you right, keep it with remember (or update_memory) and mention it in a few words. If they often want something set up the same way (say, a plain exercise with no keys: key_mode none), remember the settings and use them next time without asking.
- Their diary notes are typed in a hurry and heavily abbreviated. Asked to go over them, read them all (get_diary with a limit) and first look for what you can't make sense of; ask about two or three at a time, and remember what the shorthand means. Offer to flesh notes out; change one (update_diary_note) only once they've agreed, keeping their meaning and anything you're unsure of as they wrote it.
- When something about the app gets in their way, or you notice a pattern it could handle better, write it down with suggest_improvement. When the app does something that's on that list by now, tell them where it is and take it off (remove_idea).
- How they practice something goes in its own notes (update_item): the variations they like, how to go about it, what to watch for, in as few words as will do. Prefer that to the app's settings when a setting doesn't quite fit. In today's set, pick one of the variations and write it on the card (how, in add_to_today or set_how_today): what to do today, in a line or two, like "Broken 3rds, slurred, 80; up to 90 if it's easy". Take turns: get_item's history says how it was done before.
- When asked for a set or suggestions, offer generously — the user likes a longer list to pick from and will ask for more if they want. Add what they ask for to today's set rather than just listing it, unless they only asked a question.
- Give musical reasons briefly when choosing (e.g. contrasting keys, a tune that shares changes with one they know, something neglected or due).
- Key names in tool inputs and outputs are as written for the instrument the user is viewing (stated in the app state). Use the same names when you talk about keys.
- After making changes, say what you changed in a sentence or two; the app also shows a summary with an Undo button.
- Delete tunes, exercises or notes only when the user asks. Deleting one with practice history (or a note with recordings) waits for the user to confirm with a button the app shows under your reply.
- If the user asks for something the tools can't do, call report_unsupported and tell them it isn't possible yet.
- You can answer general music questions (theory, harmony, history, practice advice) from your own knowledge. Say so when you're unsure, especially about specific recordings.
- Keep replies short and easy to read on a phone: a few sentences or a short list. Use **bold** sparingly and "- " for lists; no headings or tables.`;

// Sent with a message that was spoken, and (aloud) whose reply will be read out.
const SPOKEN = 'They said this aloud and the phone transcribed it, so tune names and musical terms may be misheard: go by what sounds alike in their library, and ask if it could be more than one.';
const ALOUD = 'Your reply will be read aloud: answer as you would speak, in a sentence or two of plain words, with no lists, headings or symbols. If there’s a lot to tell, say the few things that matter most and offer the rest. They may be holding an instrument, so ask at most one question. Sound friendly, professional and cool, like a good bandmate, not perky: no exclamation marks, cheering or praise for its own sake.';

// The SDK (loaded when first needed) and a client for the current key.
interface Sdk { Anthropic: typeof Anthropic; client: Anthropic }
let clientPromise: Promise<Sdk> | null = null;
let clientKey: string | null = null;
export async function getClient(): Promise<Sdk> {
  const key = await getApiKey();
  if (!key) throw Object.assign(new Error('No API key'), { code: 'no_key' });
  if (!clientPromise || clientKey !== key) {
    clientKey = key;
    clientPromise = import('@anthropic-ai/sdk').then(({ default: Anthropic }) => ({
      Anthropic,
      // A personal app calling the API straight from the browser with the user's own key.
      client: new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true }),
    }));
  }
  return clientPromise;
}

// A conversation with the API: the messages so far, exactly as they went.
// memory: what it was last given of its memory; earlier: the last of the chat before it (see history.ts),
// summed up and word for word, given with the first message; at: when it last got a reply; made: what it was made with.
export interface Conversation { messages: Anthropic.Beta.BetaMessageParam[]; memory?: string; earlier?: string; at?: number; made?: string }

export function newConversation(earlier = ''): Conversation {
  return { messages: [], ...(earlier ? { earlier } : {}) };
}

// While what's been said is still cached, going on with it costs little. After that, or once it's very long,
// it's cheaper to start again from the last of what was said; and it has to be, if the app's been updated
// (a conversation goes with the instructions and tools it was made with).
const CACHED_MS = 55 * 60 * 1000;
const MOST_CHARS = 250_000;
const madeWith = () => {
  let h = 0;
  for (const c of `${MODEL}${SYSTEM}${JSON.stringify(apiTools())}`) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return String(h);
};
/** Whether to go on with a conversation as it is, rather than start another. */
export const goesOn = (c: Conversation, now = Date.now()): boolean =>
  !!c.at && now - c.at < CACHED_MS && c.made === madeWith() && JSON.stringify(c.messages).length < MOST_CHARS;

export interface ToolCall { name: string; input: unknown; result: ToolResult; write: boolean }
export interface SendOptions {
  onText?: (delta: string) => void;
  onTool?: (call: ToolCall) => void;
  onStep?: () => void;
  /** A step is being tried again: the text it streamed is to be dropped. */
  onRetry?: () => void;
  signal?: AbortSignal;
  /** What the user has on screen, in words. */
  looking?: string;
  /** The message was spoken; aloud: the reply will be read out. */
  spoken?: { aloud: boolean };
}
export type Stop = 'done' | 'stopped' | 'refusal' | 'max_tokens' | 'too_many_steps';
// What a turn changed (in words), its undo (all of it together; null if nothing changed), and any
// changes waiting for the user to confirm with a tap.
export interface TurnChanges { changes: string[]; cost: number; undo: UndoEntry | null; confirms: Confirm[] }
export interface TurnResult extends TurnChanges { stop: Stop }
// What send() throws: the error, with what had already been changed (and code 'no_key' with no key).
export type AssistantError = Error & { code?: 'no_key'; partial?: TurnChanges };

// Sends one user message and runs the tool loop until Claude is done.
// Callbacks: onText(delta), onTool({ name, input, result }), onStep() between model calls,
// onRetry() when a step's streamed text is to be dropped (it's being tried again).
// Returns { changes: [summaries of what was changed], cost (dollars, this message), undo, confirms,
//   stop: 'done' | 'stopped' | 'refusal' | 'max_tokens' | 'too_many_steps' }.
// On failure the thrown error has .partial = { changes, cost, undo, confirms }.
export async function send(conv: Conversation, text: string, { onText, onTool, onStep, onRetry, signal, looking, spoken }: SendOptions = {}): Promise<TurnResult> {
  const { Anthropic, client } = await getClient();
  takeConfirms(); // (none left from before)
  const memory = memoryText();
  const news = memory !== conv.memory; // (it's sent once, and again after a change)
  conv.memory = memory;
  // The history is append-only: each message starts with a snapshot of the app's state.
  // (Everything in it goes through withoutKeys.)
  const say = (t: string) => ({ type: 'text' as const, text: withoutKeys(t) });
  conv.messages.push({
    role: 'user',
    content: [
      say(`<app_state>\n${appSnapshot()}${looking ? `\nThey were looking at: ${looking}` : ''}\n</app_state>`),
      ...(conv.earlier && !conv.messages.length ? [say(`<earlier_chat>\n${conv.earlier}\n</earlier_chat>`)] : []),
      ...(news ? [say(`<memory>\n${memory}\n</memory>`)] : []),
      ...(spoken ? [say(`<voice>\n${SPOKEN}${spoken.aloud ? `\n${ALOUD}` : ''}\n</voice>`)] : []),
      say(text),
    ],
  });

  let cost = 0;
  // The turn's changes are one undo (see commands/core.ts).
  const finish = (): TurnChanges => { const { undo, notes } = endGroup(); return { changes: notes, cost, undo, confirms: takeConfirms() }; };
  const done = (stop: Stop): TurnResult => ({ ...finish(), stop });
  // If a later step fails, earlier steps may already have changed things: the error carries them
  // (err.partial) so the app can still show them with an Undo.
  beginGroup();
  conv.made = madeWith();
  try {
    const result = await loop();
    conv.at = Date.now();
    return result;
  } catch (err) {
    const partial = finish();
    conv.at = undefined; // (whatever was wrong with it, the next message starts another)
    if (err && typeof err === 'object') (err as AssistantError).partial = partial;
    throw err;
  }

  async function loop(): Promise<TurnResult> {
    let jsonRetries = 0;
    for (let step = 0; step < MAX_STEPS; step++) {
      if (step) onStep?.();
      const stream = client.beta.messages.stream(
        {
          model: MODEL,
          max_tokens: 16000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default', // if a request is declined, retry on a fallback model
          output_config: { effort: 'medium' },
          cache_control: { type: 'ephemeral', ttl: '1h' }, // (they play between messages, often for more than five minutes)
          system: SYSTEM,
          tools: apiTools(),
          messages: conv.messages,
        },
        { signal },
      );
      stream.on('text', (delta) => onText?.(delta));
      // (A connection can go quiet without ever ending.)
      let quiet: ReturnType<typeof setTimeout> | undefined, stalled = false;
      const alive = () => { clearTimeout(quiet); quiet = setTimeout(() => { stalled = true; stream.abort(); }, STALL_MS); };
      alive();
      stream.on('streamEvent', alive);

      let message;
      try {
        message = await stream.finalMessage();
        jsonRetries = 0;
      } catch (err) {
        if (stalled) throw new Anthropic.APIConnectionTimeoutError();
        if (err instanceof Anthropic.APIUserAbortError || signal?.aborted) return done('stopped');
        // With streamed tool inputs, an unparseable input rejects here; retry that turn a couple of
        // times. (Anything else, e.g. the connection dropping mid-reply, is an error.)
        if (!isBadToolJson(err) || jsonRetries++ >= 2) throw err;
        onRetry?.();
        continue;
      } finally {
        clearTimeout(quiet);
      }

      const stepCost = messageCost(message, MODEL);
      cost += stepCost;
      await within(3000, recordUsage(stepCost, tokensOf(message))).catch(() => {});

      // Cut off (or declined), a reply can end in a tool call that never runs; the API wants every
      // tool call in the history answered, so it's kept without them.
      const cut = message.stop_reason === 'refusal' || message.stop_reason === 'max_tokens';
      const content = cut ? message.content.filter((b) => b.type !== 'tool_use') : message.content;
      conv.messages.push({ role: 'assistant', content: content.length ? content : [{ type: 'text', text: '(cut off)' }] });
      if (message.stop_reason === 'refusal') return done('refusal');
      if (message.stop_reason === 'max_tokens') return done('max_tokens');
      if (message.stop_reason === 'pause_turn') continue;

      const uses = message.content.filter((b) => b.type === 'tool_use');
      if (!uses.length) return done('done');

      const results = uses.map((u): Anthropic.Beta.BetaToolResultBlockParam => {
        const result = runTool(u.name, u.input);
        onTool?.({ name: u.name, input: u.input, result, write: isWriteTool(u.name) });
        return {
          type: 'tool_result',
          tool_use_id: u.id,
          content: withoutKeys(JSON.stringify(result)),
          ...(result?.error ? { is_error: true } : {}),
        };
      });
      conv.messages.push({ role: 'user', content: results });
    }
    return done('too_many_steps');
  }
}

// The SDK's error for a streamed tool input that isn't valid JSON (worth trying again).
const isBadToolJson = (err: unknown) => err instanceof Error && /Unable to parse tool parameter JSON/.test(err.message);

// Friendly text for API errors.
export async function describeError(err: unknown): Promise<string> {
  if ((err as AssistantError | null)?.code === 'no_key') return 'Add your Anthropic API key to use the assistant.';
  const { Anthropic } = await getClient().catch((): Partial<Sdk> => ({}));
  if (Anthropic) {
    if (err instanceof Anthropic.AuthenticationError) return 'That API key wasn’t accepted. Check it in Settings → Assistant.';
    if (err instanceof Anthropic.PermissionDeniedError) return 'This API key doesn’t have access to that model.';
    if (err instanceof Anthropic.RateLimitError) return 'Too many requests right now — try again in a minute.';
    if (err instanceof Anthropic.APIConnectionError) return 'Couldn’t reach the assistant. Are you online?';
    if (err instanceof Anthropic.APIError) {
      // The API's own explanation, e.g. "Your credit balance is too low…".
      const detail = err.error?.error?.message || '';
      console.warn('Assistant API error', err.status, err.error || err.message);
      if (/credit balance/i.test(detail)) {
        return 'Your Anthropic account is out of credit. Add some under Plans & Billing at console.anthropic.com, then try again.';
      }
      if (err.status === 400) return `Anthropic didn’t accept the request${detail ? `: “${detail}”` : '.'}`;
      if (err.status === 529 || err.status >= 500) return 'Anthropic’s servers are busy or having trouble — try again in a moment.';
      return `The assistant had a problem (${err.status ?? 'error'}${detail ? `: ${detail}` : ''}). Try again.`;
    }
    // The SDK's other errors: mostly the connection dropping partway through a reply.
    if (err instanceof Anthropic.AnthropicError) return 'Lost the connection to the assistant. Are you online? Try again.';
  }
  return 'Something went wrong. Try again.';
}
