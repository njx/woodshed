# Ideas not built yet

A running list of feature ideas and known follow-ups. Rough size: S (an evening), M (a few
sessions), L (a big piece, or needs a native app).

## The day's set: what you said at the last wrap-up (next, once agreed)

In place of spaced repetition, and of picking a tune for one day. You **invest a few days in a tune, let it
rest, and come back to it** before long. Nothing is ever “due”. What comes back is decided in one place, the
wrap-up at the end of a session, which is filled in for you.

### The wrap-up

When you end practice: everything played, tunes and exercises alike, each with a choice already made and a
few words on why. Change what's wrong, or nothing. It works offline and without the assistant.

| Choice | What it does |
|---|---|
| **Again** | In the next set |
| **Next week** | Back in about a week |
| **Rest** | Back in its own time: about two weeks, then longer |
| **Leave out** (in its ⋯) | Off, until you turn it on: “I don't really like this one” |

How it's filled in, and what it says:

| It says | Filled in |
|---|---|
| New · Back after 3 weeks · Day 2 · 3 days in a row | Again |
| Rough today | Again |
| 4 days in a row | Rest |
| You know this one (proficient or mastered, and it went well) | Rest |

- **Skipped, it stands as filled in.** So there's no second, hidden rule, and it's always plain why something
  came back. Rating something solid doesn't by itself end it: it needn't be solid to be done, nor done
  because it's solid.
- Days are days practiced, not calendar days.
- **Always** exercises aren't asked about: they stay. (A daily scale workout is one of these, with a list of
  things to try in its notes, rather than one picked for you.)
- **A note**, for all of it: what got better, what didn't, what to think about next time. It's at the top of
  Today when you next practice, and in the diary. This is the thread from one session to the next.
- With the assistant, you can just talk: it fills in the same thing, and keeps what doesn't fit a choice (“once
  I've got the bridge, bring it back in E♭”) as a note to itself.
- A tune you've just made a video of is where this matters: that's when one tends to be dropped, and it
  should be Again, or Next week.

### The next set

1. What's **Again**, all of it, even if that's more than the day's number.
2. What's **back**: Next week's and Rest's whose time has roughly come, with some luck in it.
3. Any places left: something that's been a while, or new. Nothing new is started while 1 fills the set.

- With four tunes and about four days each, that's about 20 spells a month; with each tune coming back three
  times or so, about 5 new ones.
- Exercises have their own number of places, filled the same way, with their kinds still mixed.
- **Focus** stays as “keep this in until I say so”, but should seldom be needed.
- **Worked out, not stored:** only what you change in a wrap-up is saved. The rest comes from the log, the same
  way each time, so there's no schedule to go wrong or to sync.
- On the card, the same few words: “Day 2”, “Back after 2 weeks”, “Been a while”, “New”. `ivl`, `due`, the log's
  `prev`, the review dates and the Library's Due filter go. Ratings stay.

### The assistant, on top

- The app's set is made and saved at once. The assistant may then go over it, before you've said anything,
  from your history, the last wrap-up and what it remembers. Its changes are edits to that set, with the
  reasons and one Undo; what's played stays. A switch in Settings, as each time costs something.
- The wrap-up is strong guidance, not the whole plan: it also brings up what you weren't thinking of.
- **It teaches the picker.** What it, and you, change in the app's sets is kept for a month or so. If it's the
  same change again and again, it suggests changing the picker's own numbers (how many days, how many at
  once, how soon back, how many new). So the plain picker comes to fit you, and needs the assistant less.
- Tools: lay out a whole set in one step (in order, with keys, how, and why); draw at random from a
  description, with the app's own code, as a model picks the same famous ones; what became of recent sets;
  the wrap-ups; a tune's ways in, and when each was used; how long things usually take.

### Ways into a tune

Its card says one, the one longest ago for that tune, kept in its history: roots in half notes; a guide tone
line (3rds and 7ths); arpeggios through the changes; the melody from memory; the melody in another key; two
choruses with chord tones on the strong beats; a solo from one short idea. A list you can edit. A few days on
one tune gives these their point: a different one each day. These take over from most warm-ups.

### To settle

- Four days, a week, two weeks: a first guess at each.
- Without the timer, there's no End to tap. Offer the wrap-up on Today once something's been played?

## Backing tracks and other apps

- **Audio files on a tune or exercise** (M). Attach a file (from Files or Dropbox: a track exported
  from Quartet, say) and play it in the app, later with looping and slowing down. Kept on the
  phone, not in backups, like recordings. (Links on any tune or exercise are in: Play along.)
- **Play-along links on Today's cards** (S). A small button on a card when its tune has a link.
- **Aebersold search link** (S). If their site has a search page that takes a query in the URL, a
  "Find in Aebersold" link per tune, like the existing Apple Music / Spotify recording links. Needs
  a look at how their site's URLs work. Playing their tracks inside the app isn't possible without
  an official API.
- **Connect a Dropbox folder** (M). Sign in to Dropbox once (works from the browser, no server),
  point at the backing-tracks folder, match file names to tunes ("Autumn Leaves - Gm - 140.mp3"),
  confirm the matches, and attach them as links automatically. Re-scan to pick up new files.
- **Open a track in another app** (S, after the Dropbox folder). Fetch the audio file and open the
  iOS share sheet with it, so it can go to Amazing Slow Downer, Anytune, Files, etc.
- **Open a tune in Quartet** (S, if possible). Quartet 1–6 can open each other with search across
  all volumes, so they have a URL scheme, but it isn't documented publicly. To find out:
  - Ask the developer: hello@quartetapp.com, quartetapp.com.
  - Or look at the app's settings / Shortcuts actions for a "copy link" or share option.

  If the scheme accepts a song title, each tune could get an "Open in Quartet" button, shown only
  for tunes on a list of Quartet's tracks. (iReal Pro's search link, `irealb://search?…`, is in.)
- **iReal Pro export** (M). Export an exercise (or a set) as an iReal Pro chart via its documented
  `irealbook://` / `irealb://` link format, so the backing track and changes play in iReal Pro.
  (Building our own backing-track generator was discussed and set aside in favour of this.)

## Tunes and exercises together

- **More from the charts** (M). Play a chart's chords (a simple comping backing at the working tempo);
  ii–V written-pattern exercises for minor keys too; warm-ups on a tune's bridge or hardest bars;
  more progression shapes (Coltrane changes, rhythm-changes bridge, minor-key turnarounds);
  guide-tone lines through a progression.

- **Per-key rating and tempo** (M, parked — worried about complexity). An exercise's harder keys
  often want a slower tempo, and go less well. Latest thinking:
  - On a played card with several keys, "How did it go?" gets a line per key (E♭ Solid · A♭ OK ·
    D♭ Rough), one tap each; one overall rating stays as a shortcut that sets them all.
  - The metronome opened from an exercise offers "just for D♭": an offset from the exercise's
    working tempo for that key, which **carries over** to future days until changed; the log
    keeps each key's tempo.
  - Weak-key picking uses the per-key ratings (rough keys come back sooner, solid ones later), and
    speed-up / slow-down suggestions work per key ("Rough at 120 in D♭ — 115 there?").
  - The exercise's overall rating (for when it's due) comes from its keys: the worst one.
  The log already records each session's keys and tempo, so there's history to start from.
- **Comping under notation** (S). Notation with chord symbols could play a simple comp under the
  line (the notation library can, it's turned off for now), as a mini backing track.
- **Walking bass, next steps** (S–M). Varied lines with approach notes are in. Next: maybe the odd
  skipped beat or a two-feel, a hi-hat sound for the click, and the bass under a lick over part of
  a progression.
- **Licks over related progressions** (M, to think about). A lick could also fit progressions that
  aren't the same chord kinds: a minor ii–V–i lick over its relative major, a ii–V lick starting a
  minor 3rd up, and so on. Not every lick works this way — maybe offered only for ones marked so.
## Listening and slowing down

- **YouTube loop / slow-downer** (M). Play a recording's YouTube video inside the app with A–B
  looping and speed control (the YouTube player supports 0.25×–2× speed).
- **Local-file slow-downer** (M). Open an audio file (from Files or Dropbox) and loop / slow it
  down / change key in the browser.
- **Apple Music / iTunes Match tracks** (L). Needs a native app: web apps can't read the music
  library. The decision point for wrapping the app with Capacitor (which would also allow proper
  app-to-app links, background audio, and a home-screen widget).

## Practice tools

- **Play a phrase to remember it** (L, parked: fun to try, not a focus). Play a phrase idea, or a
  pattern a teacher suggests, and keep it as notation or scale degrees with its rhythm, in place of
  typing "1 2 3 5" with none. Not for judging the playing.
  - The app finds the notes and their timing itself (one note at a time on sax; the tuner's pitch
    detection is the starting point) and gives the assistant those as text, a bit like MIDI, to
    write up as a phrase.
  - Bar lines are the tricky part. Often they don't matter: a phrase idea only needs its own
    rhythm. Played with the metronome on, the app would know where the beats are.
- **Drone** (S). A held root, with a fifth or the whole chord, to play long tones, scales and tuning
  against; from the tuner, and from an exercise in its key. (An idea from other practice apps.)
- **Tempo that climbs** (S–M). The metronome, or a loop over a few bars, goes up a little every so many
  times round, between two tempos you set. (Another.)
- **Know what I'm playing** (M–L, to try). Record, and the app suggests which tune it was. Takes already
  have their tune's name, so they can be the examples: compare the notes' ups and downs (any key, any
  speed) with those of earlier takes, on the device. The melody is what would match; a solo mostly
  won't. No starting list of melodies: the charts have only chords. Shares its note-finding with “Play a
  phrase”, above.
- **Year in review, and the log as a spreadsheet** (S each).
- **Practice-day rollover as a setting** (S). It's fixed at 4am now.
- **USB mic monitoring** (parked). A Blue Yeti's own headphone monitoring stops whenever Safari
  listens to it (tuner, recorder), however the audio session and mic are set up (tried every
  combination with Settings → Mic test); Voice Memos keeps it. Possible: a "Hear yourself" switch
  sending the mic to the headphones through Web Audio (expect ~20–50 ms of delay on an iPhone).
- **Tuner with the metronome on iPhone** (check). Set up to work, but untested on a real device.

## Data

- **Sync between devices** (L). Next. The design, for review, is `SYNC.md`.

## For other people

A couple of friends first, each with their own Anthropic key (with a spending limit set on it). Needs
sync and sign-in only for more than one device.

- **Getting to know the app, led by the assistant** (M). A first chat: what you play, for how long, what
  you're working on; it sets up a small library and first set, and shows one more part of the app at a
  time over the first days. Needs a version without the assistant, for someone with no key yet.
- **Starting points by instrument and level** (M). A dozen or so exercises and tunes each, instead of the
  whole list. Sax and piano we can write; for others, drafted and then checked by someone who plays it
  before it's in.
- **What's built around one person** (S). The assistant's instructions say tenor sax and piano, and 300
  tunes (`SYSTEM` in `src/assistant/agent.ts`); the starting list and its levels are one person's.
- **An assistant with no API key** (L, needs the native app). The key is what stops a wider release, and
  we don't want to run billing. Apple's Foundation Models are free to the app: the one on the phone is
  small (reported: about 4,000 tokens at a time; our instructions and tools take more), but from
  iOS 27 there's a bigger one on Apple's servers (reported: 32,000 tokens, tools, a daily limit per
  person, and Apple's approval needed). Our tools and instructions would have to be cut down a lot. In
  Chrome on a computer, web pages can use a small built-in model; Safari has nothing like it yet.

## A native app (parked)

`NATIVE.md` is the brief for trying one, on a Mac.

Moving to a native iPhone app (or a native shell around this one, e.g. Capacitor) would get past
limits the web app keeps running into:
- **Stereo recording** with the iPhone's built-in mics (Safari only gives web apps one channel), and
  full control of which mic records and where sound plays (phone mic + metronome in earbuds).
- **Audio that keeps going in the background**: the metronome, tuner and recorder stop when the app
  is hidden or the phone locks; a native audio session can keep them running.
- **Launching other apps** (Quartet's URL scheme), the Files app, and share sheets more reliably.
- **Keeping the screen on** without workarounds, and notifications (practice reminders).
- **Storage** that iOS won't clear, and iCloud backup/sync instead of manual export.
The logic (plans, theory, charts, warm-ups) is plain JS with no DOM, so it could carry over to a
native shell largely as is; the UI and audio/recording layers are what would change.

## Screens: simpler, more hidden (from a UX review)

Done: slimmer Today cards (no swap button, P badge only for P1/P2, rating on the check's row), a
one-line practice timer, a ⋯ menu and collapsed Details on tune and exercise sheets, Bass in the
chart's header with Loop shown with it, show-once hints, More settings, the chord picker in place
of the note keys, a one-row beats-per-bar, narrow-phone wrapping fixes. Still open:
- **One "+" in the Today header** for note, record and the assistant (kept as circles for now —
  asked for that way).
- **Scale types** as the chosen ones plus Edit (they're under Details now, so less pressing).
- **Progress**: three practice-time tiles could be one (the average one was asked for).
- **The notation editor's** time signature and sound in a small Options row.
- **Toasts** over a sheet just opened (e.g. after adding a warm-up).
- **Simplify a tune's details again** (M, pinned). It's grown: status, today's key, tempo, chart
  with bass and loop, warm-ups, notes, settings rows, recordings, history. Take a pass at what's
  shown first and what can go behind a row or the ⋯ menu (Add to today's set is out in the open now).

## Code health (from the review)

- **App updates while it's open** (S–M). A new deploy can break the notation player or assistant
  in an already-open app until it's reloaded. Fix: an "Update ready" prompt instead of switching
  immediately.
- **Double-tapping Play** on notation can start two playbacks.
- **Refactors** (M): merge the tune and exercise detail sheets; move the notation editor into its
  own file; share the name lookup, dictation, file-sharing and streak code; cache `itemStats()`;
  redraw only the latest chat message while the assistant streams; remove dead code and CSS.
