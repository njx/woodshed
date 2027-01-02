# Woodshed

A phone-friendly practice planner for working through a list of jazz tunes. It started as an
interactive version of a "300 Tunes" spreadsheet. Ideas not built yet are in [IDEAS.md](IDEAS.md).

Each day it hands you a short set of tunes (4 by default) and exercises. The idea is a few days on
something, then a rest, then back to it for a few more. Each card says how it came to be there:

- **Day 2**, **Day 3**…: what you're working on
- **After 2 weeks**: something coming back after a rest
- **Been a while**: played over two months ago, or known but not played here yet
- **New**: a tune you don't know yet

### The wrap-up

When you **End** practice (or tap **Wrap up** under the set), everything you played is listed with what
comes next for it, already filled in, and why:

- **Again**: in the next set. Filled in for something new or coming back, up to three days in a row, or
  that went Rough today
- **Next week**: back in about a week
- **Rest**: back in its own time, about two weeks at first (longer for ones you know), and longer each time.
  Filled in at four days in a row, or for one you know (Proficient or Mastered) that went well

Change what's wrong, or nothing: skipped, it stands as filled in. Again at four days gives it three more.
Under **⋯**, leave something out for good, or keep it in (Focus). Days are days you practiced, not calendar
days. Always exercises aren't asked about.

**For next time** is a note to yourself: what got better, what didn't, what to think about. It's at the top
of Today when you next practice, until you tap Done or write another, and it's kept in the diary. You can
also just tell the assistant how it went, and it fills all this in.

A tune or exercise is **Focus**, **On** or **Off** (at the top of its details). Focus keeps it in your set until
you say otherwise. It's seldom needed, as what you're working on stays in by itself; with more than all
but one of the day's places, they take turns, least recently played first. One turned on today is in
today's set straight away. The Focus filter in the library shows how many there are. Swipe a Focus card
left to skip it for just today, or give it a Rest in the wrap-up. On (the default) means it can be picked
for the set (and, for an exercise, offered as a warm-up). Off leaves it out of the pool for now, to work
from a smaller set of tunes or exercises for a while. The library filters by each.

An exercise can also be **Always**: in every day's set, however many there are, on top of the day's
number of exercises. Always exercises come first, unless others have a place: **Order in the set**, in an
exercise's details, makes it 1st, 2nd and so on, on the days it's in it. Swipe one's card left to take it out for just today. (A
daily scale workout, say, with a list of things to try in its notes.)

Swipe a card **right** (or tap ✓) when you've played it, and **left** to swap in a different
suggestion. To add a particular tune or exercise, swipe it **right** in the library (a ✓ shows it's
in today's set), or tap **Add to today's set** in its details. To get to one quickly, the library's
**A–Z index** down the right edge jumps to a letter (tap it, or slide along it); it sorts the list
A–Z if it's sorted another way. (A leading "The", "A" or "An" doesn't count: *The Girl From
Ipanema* is under G.) Once it's played, rate how it went (Rough / OK / Solid) on the card, beside the ✓.
A card shows just the name, its tempo and **Start** (on its top line; see Practicing one thing), and its
key beside the ✓ (with no key, the name is); how well you
know it, when you last played it and how often are in its details. A priority badge shows only
for critical and high priority.

## Exercises

Alongside tunes, the **Library** tab has exercises: scales, arpeggios, patterns, licks, or
anything with a name ("cross-arpeggios"). A starter set is included. Exercises get their own
slots in the daily set (Settings → Daily mix), and each one says which keys to play it in today.

For each exercise you choose:

- **Keys per session**: how many keys to play it in each time (1–12).
- **How keys are chosen**: *weak keys* (the default: keys you've practiced least overall, and
  ones this exercise hasn't been played in lately), *cycle of 4ths* or *chromatic* (picking up
  where you left off), *random*, or *chosen keys* only.
- **No key** (in *Each session*, next to *Key only* and the scale and chord types): for long
  tones, the chromatic scale and the like — played as written, with no key picked. Changing how an
  exercise picks its keys picks today's keys again (unless it's been played today).

- **Vary the scale or chord type** (optional): each session, every key comes with one of the
  scale types (major, dorian, aeolian, harmonic minor, melodic minor, diminished H/W, and more) or
  chord types (maj7, m7, 7, ø7, °7, and more) you've turned on for that exercise, favouring the
  ones you've played least, e.g. "In C dorian · F♯ harm min · B♭ dim H/W". The notation is
  written out for each type, correctly spelled (harmonic minor in C has A♭ and B♮), from a pattern
  of note numbers (scale notes, or chord tones 1 3 5 7). Presets: up and down one or two octaves,
  in 3rds, groups of 4, 1-2-3-5 from each note, inversions (chords). Each shows its numbers, and
  tapping the number pad changes them into a custom pattern. The starter set has three of these: scales, 1-2-3-5 patterns,
  and seventh-chord arpeggios.

**Key familiarity** comes from everything you log, tunes and exercises alike: each session counts
toward its key, recent sessions count more (a session counts half as much after about three
weeks), and rough ones less. The Progress tab charts it around the circle of fifths.

Today's header stays on screen as you scroll: the date, how much of the set is played, and the tools
as circles: Settings, Note, Record, Metronome and Tuner. The other screens (Library, Diary, Progress)
are along the bottom, with the assistant's mic in the corner. While the metronome runs its
circle shows the tempo and flashes on the beat; while the tuner listens (**Mini tuner** in the
tuner), its circle shows the note, green when in tune. On other tabs they show as small pills.

**On a computer** (or a tablet on its side: a window about 900 pixels wide or more) the tabs, with
Settings and the assistant, are down the left; a card or row you click opens its details in a panel
beside the list, which you can go on using; and the chat has a column of its own. In Safari on a Mac,
File → Add to Dock makes it an app of its own. (Its data is that computer's: nothing syncs yet, see
*Your data*.)

Tap a card to open it: your notes on how to practice it, the latest about it in your diary, and how
it went last time. Its button there, or a tap on its key, opens its full details (chart or notation,
and settings). The assistant can write how to practice something today on its card (a variation from
your notes, say); once it's played, that's kept in its history.

Each card has a **note** button (with today's count) that opens a new note on it, and the line
under its name shows its level, when you last played it (not once it's today) and how many times.

Swiping a card: right marks it played; a short swipe left shows **Swap** and **Remove** (out of
today's set; a focus item swaps for another focus one, at random), and a long one removes it.

### Exercises on a day

Settings → *Exercises on a day*:

- **Each its own** (the default): every exercise picks its own keys and types.
- **Key of the day**: one or two keys (weak keys come up more) for every exercise that picks keys
  by weak keys or at random, so a day has a centre. Shown under the date on Today.

### Warm-ups for a tune

Warm-ups are added by hand, so the set stays short: **+ Warm-up** on a tune's card (or **Add a
warm-up** under its chart) lists what could go before it, in the key you're playing it in today,
best first in each group — pick one, or **Pick for me** at the top for the next one (taking
turns between something over its changes and something on its chords):

- **Over its changes**: a written lick or pattern that fits part of one of the tune's progressions
  (least recently played first), or **Through the changes** — the progression (say iii–VI7–ii–V7–I
  or iiø–V7♭9–i) arpeggiated a bar per chord.
- **On its chords**: arpeggios or scales on its main chords (Gm6, Aø7, D7 arpeggios for Autumn
  Leaves, or dorian on a m7 and altered on a 7♭13), or a one-chord exercise over one of them.

A lick fits where its chords have the same kinds and the same root movement, transposed: a ii–V–I
lick in C goes over Cm7 F7 B♭maj7 in B♭. Over a longer progression it's used as a sequence: a ii–V
lick over iii–VI–ii–V plays up a step, then in the key; a ii–V–I lick plays just its ii–V on the
iii–VI, then all of it (its notation is cut to those chords). A lick's chords come from the chord
symbols in its notation, or are typed in its details under **Chords it goes with** (as written, like
the notes).

Write a lick in whatever key you learned it in: **Written in** at the top of the notation editor
(any major or minor key, as you read it on your instrument) sets its key signature, and it's
transposed from there. A lick in a minor key has its keys named as minor (Dm, Gm…). Changing the
key it's written in keeps the notes you've written (accidentals are added or dropped to fit the new
signature). Its chords (typed, or chord symbols in the notation) are as written too.

A written exercise's notation can be shown **Only as written**, in the key it's written in (a box under it): the key strip
goes, and you transpose into today's keys in your head.

After the ones that fit come **through the form**: any exercise, in the tune's key, shown with the
tune's chart (and **Bass**, a walking bass through it) under its notation. It isn't rewritten chord
by chord: bend it to the changes as you go, or use it to take off from.

An exercise's **Use** (in its details) says how it fits: **Either** (the usual: in the day's
exercises in a key, and with tunes), **On its own** (technical work like long tones or interval
drills, never with a tune), or **With a tune** (one that only makes sense over a tune's chords, like
guide tones through the changes: it comes up as a warm-up or through a tune, never in a key on its
own — its button, and a swipe in the library, pick the tune to take it through).

The other way round, **Try it through a tune** in an exercise's details lists tunes to try it with
(today's first, then tunes whose chords it fits, then ones you know, then the rest; with a search). The
tune goes into today's set if it isn't there, with the exercise just before it.

Add as many as you like; **Swap** gives the next one in its place (another exercise first), and changing the tune's key
moves them. The same exercise can come up before several tunes, each set to that tune and ticked
off on its own.

Scale and chord types are picked by how little you've played them on that exercise *and* across all
exercises, the way keys already were.

### Walking bass

The walking bass is a mode of the metronome, on the same clock, so the click lines up with it.
Start it with **Bass** under a tune's chart (in the key shown, lighting up the bar it's on), with
**Bass** next to Play on any exercise with chords — chord symbols in its notation (each lasting as
long as the notes under it), the chords typed for it (a bar each), or a Through the changes
progression (a bar a chord) — in the key shown, or by turning on **Walking bass** in a tune's
metronome (a setting: Start then plays through its chart, in today's key; turned on or off while
it's running, there and then). It comes in after a bar of clicks to count in (or two, or none: **Count-in**, under the bass in the metronome), then plays round and round at the tune's (or exercise's) tempo:
each chord starts on its root, and its last beat leads into the next root by a half step (below or
above; most often) or a step that fits the chord (not E♭7's G♭ into A♭). In between are shapes a bass player uses, with the chord's own 3rd and 5th: in a
bar of four 1 2 3 5, 1 2 ♭3 3 into a root a 4th up (and the same down into one a 4th below), 1 3 5
♭5, 1 3 5 3, 8 1 2 3, 1 ♭7 6 5 on a dominant (♭6 into a minor chord), 8 5 3 2…; on a chord held longer, round and
back to its root (1 2 3 2, 1 3 2 ♭2) or to the other octave; in two beats 1 and an approach note,
or 1 5. Each is picked at random where it leads where the line's going, not the same one twice
running, with the next root in the octave that keeps the line moving smoothly around the middle
of the bass (E1–E3). Each time round it's a new line, carrying on from the last, with the first
beat of each bar firmest and the rest a little softer, not all alike. Under a chart, **Loop** picks part of it to go round: a section (A, B,
A2…), or tap a bar and then another to loop just those bars (the ii–V you keep fumbling, the
bridge's turnaround); the rest of the chart dims. While it plays the click is on 2 and 4, every beat, or off
(remembered), and it keeps going on other screens, with the metronome's pill. Starting the
metronome for something else stops it, and like the metronome it stops when the app goes into the
background. It's a recorded upright bass, plucked (the acoustic bass of the [Fluid R3 GM
soundfont](https://github.com/gleitz/midi-js-soundfonts), CC BY 3.0; about 270 KB, downloaded the
first time and then kept for offline use; a synth until then if it can't be fetched), each note
held right up to the next.

### Notation

An exercise can have notation, written once in C and shown in whichever key you pick, written for
your instrument (B♭, E♭…), with playback at a tempo you set. Playback can be piano, sax, trumpet,
flute, clarinet or guitar (recordings from [tonejs-instruments](https://github.com/nbrosowsky/tonejs-instruments),
MIT; trimmed by `scripts/make-samples.sh`, about 300 KB per instrument, downloaded the first time
it's used and then kept for offline use), or a synth that needs no download. It can be straight,
lightly swung, or swung (2:1); 6/8 is never swung.

The notation editor has a tap keypad: pick a note length (whole to sixteenth, dotted, triplet),
an accidental (applies to the next note), then tap note names. Each note goes in the octave nearest
the one before it (C after B goes up; B after C goes down); **↑8** and **↓8** move the note before
the cursor an octave, and the next notes follow on from it. Under the hood it's [ABC notation](https://abcnotation.com) with an eighth note as the unit:
`C` eighth, `C2` quarter, `C3` dotted quarter, `C4` half, `C8` whole, `C/` sixteenth, `(3CDE`
triplet, `z2` quarter rest, `C2-C2` tie, `|` bar line; `^` sharp, `_` flat, `=` natural; lowercase
is the octave up and `,` / `'` go further down / up. Tap ⌨ to type ABC directly.

## Practice time

The first time you open the app on a practice day, it says hello with what's in today's set (focus
tunes, things to remember, your streak) and a big **Start practice**; **Not now** leaves
it until tomorrow. After that, the timer is at the top of Today's set: **Start practice**, and
**End practice** when you're done (with Undo). Marking the first thing played on a day starts it
too, if you haven't started it yourself.

While it runs, the app keeps moving the session's end up to now — every half minute it's open, and
when it's hidden. Switching to another app for a while (to play along in Quartet, say) carries on the
same session when you come back within an hour, counting the time away. If you're away longer, the
timer has stopped at the moment the app was last seen; **Count since then** puts the time away back
in, or **Start again** starts a new session — and if that was a slip, **Add to earlier session** beside
the timer still counts the time between, joining the two into one session. Sessions count toward the
practice day they started on (which runs until 4am).

Tap the timer's text for the day's **practice time**: its sessions, each with its minutes to change
(or × to take one out, like one started by mistake), and **Add time** for practice the timer
missed. Any day in Progress's *Recent sessions* opens the same for that day. Each change has Undo.

Progress shows practice time for the last 7 and 30 days, the average on the days you practiced, and per day in *Recent sessions* and the
heatmap, with lessons' time (see Diary). A day counts toward the streak and *days practiced* when you
marked something played, ran the timer five minutes or more, or had a lesson. The assistant sees it
too.

### Practicing one thing

Tap **Start** on a card (or in a tune's or exercise's details) as you begin it. Its card is lit up, its time
runs, and the buttons at the top of Today are for it: a note goes on it, a recording is a take of it (labelled
with the keys it's in), and the metronome opens at its tempo and keeps it. For Long tones, the tuner opens tracking them. Those
buttons have a ring while they're for something in particular. With nothing started, they're for nothing in
particular, like tuning up before you begin.

One thing goes at a time: starting another stops it, and so do **Stop** (its time, on the card), its ✓, and ending
practice. Starting something starts the practice timer too. A metronome or bass left on for it stops with it. On
other screens a pill shows its time, and opens its details.

The day's time on it is on its card, in its history, and in Progress under **Time on each thing** (the last 7 or 30
days). If you forgot to stop, put it right under the day's practice time. It's in `src/active.ts`.

## Exercise timer

An exercise can have a **timer**: tap **Timer** in its details to set and start it. The first time you set
is kept, for every day, and **Start** on its card shows it and starts it, counting down what's left of it (stop and
start again, and it goes on from there). To change the time, tap **Timer** in its details:
before it starts, for today only (or tap **Use it every day**); while it's running, adding or taking off
minutes. The usual time is also in its settings (**Timer**; 0 for none). One runs at a time, counting down in a pill on every
screen, and it rings when it's done until you tap **Stop** (or **+1 min**), for up to 30 seconds.

It keeps the screen on, since a web app on a phone can't ring from the background: with the phone
locked, or in another app, you won't hear it. It still goes by the clock, and says so when you're back.

## Metronome and tempo

Open the **metronome** from Today (it's for what you've started, if anything), or from a tune's or exercise's
details. It has ±1/±5 buttons, a slider, tap tempo, beats per bar with an accented downbeat, and
pulsing beat dots. Clicks are scheduled on the Web Audio clock so the beat stays steady. It keeps
running while you move around the app (a small pill shows the tempo; tap it to reopen, × to stop),
keeps the screen awake, and plays through the iPhone's silent switch where Safari allows it.

Each tune and exercise has a **working tempo** (and an optional goal). Opening the metronome from
an item sets its tempo, and logging a session saves the tempo you played at, shown in the item's
history. A **warm-up** has its own tempo: it starts at its tune's, and from then on changing one
doesn't change the other (the tune's later warm-ups start at the warm-up tempo you last set).
After you rate a session:

- **Three days that weren't Rough** (or Solid twice in a row) at the working tempo → a suggestion to speed up
  about 5% (never past your goal; reaching the goal gets a 🎉).
- **Rough** → a suggestion to slow down 5 bpm (to the next multiple of 5: 120 → 115, 123 → 120).
- Otherwise → keep going at the same tempo.

Accepting a suggestion changes the working tempo for next time; today's session keeps the tempo
you actually played. Nudging the metronome while you practice updates today's session too.

**Scales and arpeggios** played in keys keep a tempo for **each key**: the last one you set for it.
Their metronome has the keys to pick (today's, and any with a tempo), each with its tempo; a key
without one starts at the last tempo you set. The card shows today's keys' tempos (95–105), the
details the tempo in the key shown and each key's, and a session saves each key's tempo. There are
no speed-up suggestions for these, since a session's rating is for all its keys.

Notation: tap ⤢ on any exercise's notation for **full screen**, sideways and bigger (on a phone
held upright the page is turned for you; turn the phone to read it), with Play. Generated notation shows
**chord symbols** over the notes, in the key shown: chord arpeggios their chord, scales the chord
they go with (dorian → m7, half–whole diminished → 7♭9, altered → 7alt…), the *Through the
changes* warm-ups each bar's chord; so do the starter exercises' written notation (the ii–V–I
pattern's Dm7 · G7 · Cmaj7). In the
notation editor, ◀ ▶ step the cursor a note at a time, and **Chord** adds a chord symbol over the
next note: tap its root (♭ ♯), then its type — Δ7, 6, m7, m6, 7, 7♭9, 7♯9, 7alt, 7sus, ø7, °7, mΔ7 —
or **Type…** one (Δ or ^ for maj, - for minor, ø or h for half-diminished, which is m7♭5, ° for
diminished). It's as written, like the notes, and transposed with them. Notation plays through the iPhone's silent switch.

**Today's instance can be changed**, before or after you've played it (what you logged changes
too): an exercise's details opened from today's set have **Today's keys** — tap keys to add or
drop them — and, for exercises that vary, the scale or chord type in each; a tune's details have
**Today in** for its key (its warm-ups move to the new key). Not for warm-ups, which follow their
tune. The assistant can do the same ("I also played it in B").

Everything saves as you go: details, notes, notation (with **Undo changes** to go back to how it
was when you opened the editor) and chord charts (each edit is kept once it reads as a chart). A
new tune or exercise is added when you close it, once it has a name (with Undo).

A tune's or exercise's details start with Focus / On / Off (and Always, for an exercise) and a **⋯** menu: **Add to today's set**,
**Try it through a tune** (exercises), **Delete**. What's set once and seldom changed — how well
you know it, priority, usual keys and style; for an exercise its kind, the chords it goes with, use
with tunes, what it varies, its pattern and how keys are chosen — is a list of rows, each showing
its current value; tap one to change it in a panel over the details (**Done** goes back). An
exercise's **How to practice it** sits under
its notation. Hints (swiping cards, looping bars, the metronome tip, recording takes) show until
you dismiss them (×) or do the thing; longer explanations are behind an **ⓘ** by their heading
(in Settings and an exercise's details). In Settings, the picking choices (exercises on a day,
how much priority matters, other keys for tunes) are rows too, each opening its own choices.

The metronome stops when the app goes into the background (the phone slows it down there, so it
would drift); coming back, a message offers **Start again**. A warm-up is played at its tune's
tempo: its card's tempo and metronome are the tune's, and that's the tempo saved with it.

## Chord charts

Each tune's details show its chord chart, by section with endings, written for your instrument and in
the key you're playing it in today (pick another key from the menu). The starting tunes' charts come
from [mikeoliphant/JazzStandards](https://github.com/mikeoliphant/JazzStandards) (iReal Pro's jazz
playlists) — 293 of the 301 tunes match — pinned as a git submodule (`vendor/JazzStandards`) and
built into the app; they seed each tune once (first run, or the upgrade that added charts). After
that a chart is the tune's own: **Edit** it as text (`A: Cm7 | F7 | Bbmaj7 Ebmaj7 | %`, endings as
`A 1.:`, a section played twice as `A ×2:`), add one for a tune that has none, or put an edited one back to the original. Charts are in
backups.

Under the chart are its main **progressions**, named by Roman numeral and the key they lead to:
chains of chords moving by fourths (iii–VI7–ii–V7–I, a minor iiø–V7–i, back-door or extended
dominants), the I–vi–ii–V turnaround, and tritone subs (ii–♭II7–I). Chord colours are kept — half
diminished (ø7), 7♭9, 7♯9/alt, 7♯5 — and decide the arpeggio and scale a warm-up uses.

To update the charts: `git submodule update --remote vendor/JazzStandards` (existing tunes keep
theirs; new installs get the new ones).

## Tuner

Tap **Tuner** on Today. The dial shows the note you're playing and how many cents sharp or flat
it is (green within 5 cents); underneath, a trace of the last 10 seconds of sound shows how your
pitch moves — useful for long tones, where it shows the pitch sagging as a breath runs out. The
trace stands still while nothing's sounding (with a small gap between phrases), so a pause doesn't
scroll away what you just played. Under the trace, the note's length counts up in seconds while it
sounds, then shows the last note's length and name until the next starts — for long tones. It goes
by the clock: a moment's dropout (under a quarter second) is part of the note, the silence after it
isn't counted, and a different note heard only briefly (a detection glitch) doesn't start a new
count. Once a note has lasted a second, its **steadiness** shows under that, in cents from the
note: how far off it is on average (+ sharp), its drift from start to end (a minus when it sags as
the breath runs out), and its wobble around that drift; and a score out of 100 from all three
(the root-mean-square cents off over the whole note, 2 points for each cent: 100 is dead on).
Notes are named as written for the instrument you're viewing,
octave and all (concert B♭3 is a C5 on tenor sax), with concert pitch underneath. The
reference pitch (A = 440 Hz) can be changed. Pitch detection uses the YIN algorithm (`src/pitch.ts`),
which finds the fundamental even when overtones are louder, as they often are on sax. It listens
with the phone's own mic (or the one picked in the recorder), not earbuds', so with earbuds in the
metronome keeps playing in them.

**Track long tones** (beside the note's length) saves each note you hold for 2 seconds or more:
the note, the day, how long and how steady. A toast says what was saved, with Undo for one that
wasn't really a long tone. Under it, a chart of the note you're on (or just played) shows its
longest each day you held it over the last 90 days (up to 10 days), or **Steadiness**: the day's
average score; today's in green, against your best day before. Under the chart, today's tries at
the note, each with its length and steadiness — to see your long tones get longer and steadier.
**Drift**, **Wobble** and **Volume** chart those: volume is how even the note's loudness was, and each try
shows its shape, so a crescendo looks like one. (It's in dB as the mic hears it, so compare days only with
the phone about as far away.)
Each saved long tone counts as playing **Long tones**, a built-in exercise: it's marked played
(from today's set, if it's there), and its card and details have a button that opens the tuner
with tracking on. Being built in, its name stays and it can't be deleted (set it to Off to leave
it out). Tracking is off each time the tuner starts, so
holding a note to tune it isn't saved by mistake. The assistant can read them (and take one out).

**Drone** (at the top of the tuner, and in an exercise's details) holds a note, with its pure fifth if you
like, to play against (`src/drone.ts`). It goes on over other screens, with a pill to stop it. Out loud, the
mic hears it as well as you, so long tones aren't saved while it plays unless you say you're on headphones.

**Mini tuner** (in the tuner's top corner) keeps it listening while you go through today's set: the
Tuner circle at the top of Today shows the note — green when in tune; when you're sharp its top half
fills, when you're flat its bottom half (orange within 15 cents, red beyond), and on other tabs a small
pill shows the note and a dot that sits on the centre line when you're in tune. Tap either for the
full tuner; the pill's × stops it.

## Assistant

Tap the mic in the bottom right corner, on any screen or over a tune's or an exercise's details, to
talk with Claude about your practice (or tap the text field to type). It's told what you had open, so
"change this one" works, and closing the chat goes back there. It can look things up and
make changes for you, for example:

- "Build me a set for tonight", "add a couple of ballads in flat keys", "drop the exercises today"
- "What should I work on now?", "What have I stopped doing?", "Which keys am I weakest in?"
- "Pick me a ballad I half know and haven't played in a month, at random"
- "Go over my notes and ask me what’s unclear"
- "Make me an exercise: ii–V–I, 1-2-3-5, cycle of 4ths, at 90" (it can write the notation)
- "Note for my teacher: ask about altissimo", "Mark Solar proficient and set it to 140"
- general music questions

It looks things up with a few tools of its own (search the library, read today's set, an item's
history, what was played week by week, practice stats and the diary), and changes things with the app's own commands — the same
ones its buttons run (`src/commands/`), so it does exactly what a tap would: add to, take out of or
swap in today's set, change today's keys, log something played and how it went, change, create or
delete tunes and exercises, add warm-ups, write and tick off diary notes, change settings, start or
stop the practice timer. Every change it makes is listed under its reply with an **Undo** button
(for all of them at once), offered until something else changes. Deleting something with practice
history (or a note with recordings) waits for you to confirm it with a button under the reply. When you ask for something the tools can't do, it says so and
records the request.

**Memory:** it keeps notes for itself from chat to chat: how you like things set up, what your
shorthand means, ways of doing something you've shown it. Say "remember that…", or it will when you
put it right. Settings → Assistant → **Memory and ideas** lists them, to change, add to or take out,
along with its ideas for the app and what you asked for that it can't do yet. **Share with Claude
Code** there hands both lists over as one file (they're in backups too).

**The chat goes on** from day to day, also after the app's been closed: scroll up for what was said before,
under a heading for each day. Each time a stretch of talking starts, the assistant is given the last of it word
for word and a summary of what came before (plans, what's still open, how things are going), and looks further back when it
needs to; sending all of it every time would cost more and more. The summary (`src/assistant/summary.ts`) is brought up to date as the
chat gets long, and is there to read in **Memory and ideas**. Its memory goes into it, so it can be told what
should always be kept. **New chat** starts a fresh subject. It's
kept on the device, and in backups (restoring one adds its chat to what's there); **Memory and ideas** has **Clear the chat**.

**Talking to it:** the mic in the corner opens the chat already listening. Tap again to
send what you said, and the reply is read aloud, a sentence at a time as it arrives (**Stop** hushes
it; tapping the mic talks over it). It listens only between those two taps, so it never hears you
play, and starting to talk stops the metronome and the tuner. What you type is answered quietly;
**Listen** under any reply reads it out, and the speaker button turns reading aloud off. Speech is
turned into text by the browser's speech recognition and read by the phone's own voice
(`src/ui/dictation.ts`, `src/voice.ts`): neither costs anything, and only the text goes to Claude. On
iPhone, the first use asks for the microphone and speech recognition.

**Better listening:** Settings → Assistant → **Listening** can use Google's Gemini instead of the phone's speech
recognition for what you say to the assistant (`src/gemini.ts`, `src/ui/listen.ts`), with a Gemini key of your
own; the steps are there, and a place to try it. It records between the two taps, and your words show once
they're sent. The recording goes to Google, with the names of tunes you've played lately to listen out for, and
isn't kept. If Google can't be reached, it's still there to try again. About half a cent a minute. Dictating a
note uses the phone's either way.

**Hands-free:** with Gemini listening, there's a **Hands-free** switch over the chat's text box. With it on, tap the
mic once and just talk: it sends what you said once you've stopped for a couple of seconds (longer if you've
been talking a while), reads the reply, and listens again
(`src/ui/handsfree.ts`, and `src/turns.ts` for when a turn's over). Tap the mic to send at once, or to interrupt a
reply. It ends when you tap **End**, say "that's all", start playing (a held note isn't speech), type, close the
chat, or say nothing for half a minute. The mic stays open for all of it, but what it hears while the assistant
talks is thrown away. If no sound comes from it, it's opened again. The screen stays on while you're talking or
being read to. How each try at listening went (not what was said) is in the file **Share with Claude Code** makes.

**A better voice:** Settings → Assistant → **Voice** can read replies with one of Google's instead (Cloud
Text-to-Speech, `src/googlevoice.ts`), with a Google key of your own; the steps are there. There are
calmer and brighter voices, and a pace. It's kept like
the Anthropic key. The text that's read goes to Google. The first million characters a month are free, and
the app goes back to the phone's voice just before that, by its own count on that device; it does the same
whenever Google can't be reached.

**Setup:** it uses your own Anthropic API key (Settings → Assistant, or the prompt the first time
you tap Ask). The key is stored only on your device, in IndexedDB, and not in backups; the app calls
the API directly from the browser. Each message sends your question plus a short snapshot of the app's state
and whatever the tools look up. It uses Claude Opus 5.5 at medium effort, with prompt caching and
an automatic fallback model if a request is declined; a typical conversation costs a few cents.
Needs a connection; the rest of the app works offline.

**Cost:** the top of the chat shows the total for the day's practice, over all its chats, and
Settings → Assistant shows today, this month and all time. Figures are worked out from the token
counts each API response reports, at Anthropic's list prices (`src/assistant/cost.ts`), including
cache reads/writes and any fallback model. API use is billed separately from Claude Pro/Max plans,
which don't cover it. The Anthropic console has the official numbers.

## How tunes are picked

- **A practice day runs until 4am,** so a late session that crosses midnight counts as one day: the
  set, ratings, tempos and diary notes all stay with the evening you started.

- **The daily mix** (Settings → Daily mix): by default 2 exercises and 4 tunes. First comes everything to be
  played again, all of it, even if that's more than the number; then Focus ones. Any places left go to
  what's ready to come back, or is known and hasn't been played in a good while, and now and then to
  something new. There's luck in it, leaning to higher priority and what's been away longest for it;
  exercises, to kinds (scale, arpeggio, pattern, lick…) not in the set yet. Something to be played again
  that you don't get to is let go after three days practiced without it, or two weeks. The tunes come in a
  **mixed-up order** each day (focus tunes first), or **by group** (working on, coming back, new) if you
  prefer; either way you can play them in any order.

- **New tunes** (Settings → Picking): how often a free place goes to a tune you don't know yet: about one in
  four, or one in eight, or half. A critical one gets in sooner.
- **How well you know it** (Don't know, Familiar, Proficient, Mastered) follows what you play. Something you
  didn't know becomes Familiar by itself after three days on it. Once you've gone back to it a couple of
  times and it hasn't been Rough for four days, the wrap-up asks whether it's Proficient now: **Yes**, or
  **Not yet** (it asks again the next time you're back to it). Three Solid days in a row gets asked sooner.
  Two Rough ones in a row suggest a level down, on its card. Mastered is only yours to say. You can set
  the level yourself any time, in its details.
- **Priority** (Critical / High / Medium / Low) tips the balance among what's ready to come back, and
  among new ones. You can
  set how much it matters, or turn it off.
- **Keys.** Each tune stores its usual concert key(s). Tunes that are commonly played in more than
  one key (Autumn Leaves in Gm/Em, Summertime in Am/Dm…) rotate through them. Mastered tunes (or
  Proficient and up, if you choose) are suggested in a *different* key, with less-practiced keys
  coming up first.
- **Instruments.** Pick the instruments you play (Concert, soprano, tenor, alto or baritone sax,
  trumpet, clarinet, French horn). Keys and notes are shown as written for whichever one is active —
  keys by its key (B♭, E♭, F), and octaves by the instrument (a tenor reads an octave below a
  soprano); pick which in Settings, under the instruments, or tap the key (B♭ ⇄), under the date on Today or in the Library, to switch. Data from
  before instruments were named carries over as tenor sax (B♭), alto sax (E♭) or French horn (F).

## Diary

The **Diary** tab keeps notes about your practice, typed or dictated: the editor's mic button uses
the browser's speech recognition where it's available (on iPhone the first use asks for permission
to use speech recognition, which can get stuck — if dictation doesn't start within a few seconds
it gives up, and it works the next time), and the keyboard's mic works everywhere. A
note can be about a specific tune, and then it also shows in that tune's details. Each day in the
diary also lists what you played.

Flag a note **Remember** or **Ask teacher** and it becomes a to-do until you tick it off:

- **Remember** items show at the top of the Today screen.
- **Ask teacher** items collect under the diary's "For teacher" filter, where **Share list** sends
  the open ones as plain text (or copies them) before a lesson.

A day you had a lesson — even one you didn't practice — can be logged as one: **Lesson** in the note
editor (or **Log a lesson** under the diary's *Lessons* filter), with the day it was and, if you
like, how many minutes and what you covered. A lesson day counts as a practice day: it keeps your
streak going, counts in *days practiced*, shows on the Progress heatmap (with a dot) and in *Recent
sessions*, and its minutes count in your practice time.

Notes save automatically when you close the editor, however you close it.

### Slowing down recordings

For transcribing, or learning something by ear: **Slow down**, in a tune's or exercise's details, takes an
audio file (from Files, iCloud or Dropbox; up to 15 minutes), and a take can be slowed down from its note. Apple
Music, Spotify and YouTube can't be: they're protected. It plays at 25–150% of its speed at the same
pitch; the pitch can be changed too, by half steps, or by cents for a recording that's out of tune.

- **By the bars.** Play it and tap on the 1 of each bar for a few bars (or mark the start and end of a chorus,
  and say how many bars it was). That gives bar lines for the whole recording, and loops of 1, 2, 4, 8 or 16
  bars or a chorus, with ⟨ and ⟩ for the one before and the next, and a button beside Play to go back to the start of it. Picking a smaller size while it plays
  loops the part that's sounding.
- **Lead-in** plays the bar before the loop, each time round.
- **Set the start** or **Set the end** plays just that moment, over and over, while you nudge it by 10 or 50
  milliseconds (hold to keep going), or drag it in the picture. **Push later ones** moves everything after it
  along with it, for when the band speeds up or slows down; **Only this** leaves the rest. Loops of every size share their
  bounds, so each is only set once.
- **By hand** is for separate loops, without bars. ⟩ after the last makes a new one that follows on from it.

**Want to transcribe**, a switch on each tune (under Slow down), marks the ones you'd like to transcribe from, and
the library's **Transcribe** filter lists them. It doesn't change what's picked for the day.

If another app takes the sound while it plays in the background (a voice chat, say), it stops, and **Play** gets it
going again.

The bounds, speed and last loop are kept with the recording, which is stored on the device like a take. The
slowing down is [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) (Geraint Luff, MIT licence).

### Recordings

Record audio or video of your practice from Today, the Diary, a tune's or exercise's details, or a
note. Once you've started something in Today's set, a take goes with it, labelled with
the key(s) it's in today. An exercise keeps its takes under **Recordings**, right below its notation, each labelled with
what you were playing (keys, scale or chord types, or the progression, and tempo). The
recorder shows a live level meter (or camera preview) and a timer; when you stop, play it back
and **Keep** it (with an optional note and tune) or **Discard** it. Kept recordings attach to a
diary note: audio plays right from the list, and the note shows players for each clip, with
**Save** to put a copy in Files/Photos or send it somewhere.

- Audio is recorded with the phone's voice processing turned off (echo cancellation, noise
  suppression, automatic gain), which otherwise mangles the sound of an instrument.
- Closing the recorder mid-take keeps what you recorded; Discard is the only way to throw it away.
- The screen stays on while the recorder is open (a phone that locks mid-take would end the take),
  and while the metronome or tuner runs.
- Delete a recording with the × on it wherever it's listed (Diary, a tune's or exercise's
  details), with Undo.
- The metronome keeps playing while you record (on iPhone the app switches its audio session to
  play-and-record while the recorder is open). With earbuds in, the click stays in your ears; the
  recorder offers a **Mic** choice when there's more than one, and starts with the phone's own mic
  (better for an instrument than an earbud's), remembering what you pick.
- Recordings are stored on the device (in IndexedDB), and are in a backup only if it's exported with them.
  Each can be saved on its own too. Settings shows how much space they use.
- A take is saved as it's recorded, a second at a time, so a long one isn't held in memory, and
  one cut off (the phone closing the app, or the app closed before you kept it) is put in a
  "Recovered recording" note the next time the app opens.
- iOS may ask for microphone/camera permission again after the app has been closed for a while.

## Play along

Every tune's details have **iReal Pro** under **Play along**: it opens iReal Pro with a search for
the tune (as iReal Pro spells it). Put your own links there too, on any tune or exercise, with **Add
a link**: a Dropbox file's share link, a video, a lesson. A link is named after its file if it has
one, unless you name it. Tapping one opens it in its app or in the browser. Quartet has no link to
open a song that we know of; tracks exported from it can go in Dropbox and be linked from there.

## Listening

Each tune's detail sheet has a **Listen** section with classic recordings of it: 277 of the
301 tunes have at least one (207 with a specific album), and you can add your own. The rest get a
plain search link. Tapping a recording searches Apple Music, Spotify or YouTube (your choice in
Settings) for that tune by that artist. Links are searches rather than direct track links, because
linking to exact tracks would need each service's developer API (and for Spotify, logging in). The
list is in `src/data/recordings.ts`. It was compiled from well-known discographies, with a sample
of album track lists checked online.

## Data

- The starting list (`src/data/tunes.ts`) was imported from the spreadsheet: the "My List" column
  (A–D) became the familiarity level, and the priority column became the priority. The usual keys
  come from the iReal Pro jazz collection via
  [mikeoliphant/JazzStandards](https://github.com/mikeoliphant/JazzStandards), with a few hand
  edits for tunes that are often called in more than one key.
- All your data (edits, practice log, settings) is stored in IndexedDB on your device. Data saved
  by the first version (in `localStorage`) is picked up automatically. Use **Settings → Export
  backup** now and then, and before switching phones. **Export with recordings** (`src/backup.ts`) makes a
  bigger one, a tar archive with the recordings as audio files beside the data; Import takes either.
- Saved and imported data is checked on every load (`src/validate.ts`): fields get the types the
  app expects, and unsafe ids or values are replaced. If saved data can't be read, the app says so
  and offers to retry rather than starting over.
- Recordings are files kept apart from the rest; a note points to each. One no note points to (its
  note deleted, or a note that didn't get saved) is kept for 30 days before it's deleted, and
  **Settings → Your data** offers to restore such recordings as notes. A recording is saved the
  moment it's kept, and the app saves anything pending before it reloads for an update. If a save fails (e.g. storage full), a copy is kept
  in `localStorage` and picked up next time.
- Restoring a backup keeps this phone's recordings: notes with recordings that aren't in the
  backup are kept alongside it.

## Development

It's a small Vite project in TypeScript (strict; `npm run typecheck`, which runs before every
deploy), with Vitest for unit tests and Playwright for end-to-end tests. `src/types.ts` has the
app's data model (what `store.state` holds).
The screens, sheets and tools are [Lit](https://lit.dev) components (`<ws-today>`, `<ws-card>`,
`<ws-exercise-sheet>`, `<ws-recorder>`…), written with Lit's decorators and rendered into the
light DOM so `styles.css` applies. They read what they show from `store.state`, and Lit updates
only what changed.

Every change to the data is a **command** (`src/commands/`): a name, fields, and a function that
makes the change and everything that follows from it. A button runs one with `perform()` (in
`shell.ts`); the assistant gets a tool for every command with a description, its input schema
made from the command's fields (each field also reads the assistant's values: written key names,
level names, ids that must exist), so a new command is one for the assistant too. Commands run all
or nothing, are saved, and go on an undo stack (`commands/core.ts`), so Undo works the same
everywhere: on a toast, or for an assistant's turn as a whole. `src/ui/lit.ts` has the shared pieces (the
View base class, setting rows and panels, segmented controls, steppers, headings with an ⓘ,
hints); `src/ui/shell.ts` keeps the sheet frame, toasts, menus, swipes, and running commands.

```sh
git submodule update --init   # chord charts (vendor/JazzStandards)
npm install
npm run dev      # local dev server
npm run typecheck # type check (Vite strips types without checking them)
npm test         # unit tests
npm run coverage # unit tests with a coverage report
npm run test:e2e # end-to-end tests in a phone-sized Chromium (builds first)
npm run build    # production build in dist/
```

Layout:

- `src/practice.ts`: practice log, level suggestions
- `src/nextup.ts`: what comes next for something played (again, next week, a rest), and why; `src/plan.ts`
  makes the day's set from it
- `src/plan.ts`: picking the daily set and the key for each item
- `src/theory.ts`: scale and chord types, generated notation for them, and choosing types
- `src/chords.ts`: chord charts — reading, naming and transposing chords, editing as text, and
  what's in a chart (main chords, progressions, scales for chords); `src/standards.ts` matches tune
  titles to JazzStandards at build time (`virtual:seed-charts` in `vite.config.js`), `src/charts.ts`
  seeds tunes with them; `src/warmups.ts` picks warm-ups from them
- `src/store.ts`, `src/db.ts`: app state, schema migrations, IndexedDB persistence
- `src/keys.ts`, `src/dates.ts`: key names and transposition, calendar-day helpers
- `src/keystats.ts`: key familiarity and choosing exercise keys
- `src/tempo.ts`, `src/metronome.ts`: working tempos (and scales' and arpeggios' in each key) and suggestions; the metronome engine
- `src/extimer.ts`: the exercise timer and its alarm
- `src/audio.ts`, `src/audiosession.ts`: the one AudioContext everything plays and listens through
  (metronome, bass, notation, tuner, recorder, timer), kept running through the phone's interruptions; the
  iPhone's audio session
- `src/pitch.ts`, `src/tuning.ts`, `src/longtones.ts`: pitch detection, the trace and note timing;
  the tuner's listening; long tones over time
- `src/builtins.ts`: built-in exercises (Long tones), which the app itself does something with:
  fixed ids, names that stay
- `src/commands/`: every change to the data, as commands (today's set, items, diary, settings,
  long tones), with
  the registry, running and undo (`core.ts`, `index.ts`)
- `src/assistant/`: the assistant's tools (`tools.ts`: its queries, and the commands), conversation
  loop (`agent.ts`) and cost tracking (`cost.ts`)
- `src/abc.ts`: building notation (ABC), note lengths, transposition
- `src/diary.ts`: practice notes and flagged to-dos
- `src/media.ts`: recorded clips (formats, storage, cleanup)
- `src/backup.ts`: backups, with the recordings or without
- `src/slow.ts`, `src/loops.ts`, `src/ui/slow.ts`: slowing down a recording, its bar lines and loops, and the screen for it
- `src/links.ts`: your links on tunes and exercises
- `src/listen.ts`, `src/data/`: recordings and search links; the seed tunes and exercises
- `src/ui/wide.ts`, and the end of `styles.css`: the layout on a wide screen (`isWide()` in `shell.ts`)
- `src/ui/`: one module per screen (`today`, `tunes`, `diary`, `progress`, `settings`), the tune detail
  sheet (`item`), exercises (`exercise`, its settings in `exercise-settings`), notation and its editor (`notation`, `notation-editor`),
  the chord chart (`chart`), the recorder (`recorder`), the metronome and tuner (`metronome`,
  `tuner`), the assistant chat (`assistant`), and shared pieces (`lit`, `shell`)
- `src/sw.js`: service worker template. The build fills in the list of files to cache, so the
  app works offline.
- `test/`: unit tests (Vitest) for scheduling, planning, keys, exercises, notation, tempo,
  storage, data checks, the diary, recordings, pitch detection, costs, and the assistant's tools
  and conversation loop
- `e2e/`: end-to-end tests (Playwright) that drive the built app on simulated iPhones: Today,
  the library, diary, recording (a fake mic and camera), exercises and notation, metronome and
  tempo suggestions, the tuner (a generated sax-like tone as the mic), the assistant (against a
  mock of the API), the 4am day rollover, offline use, and upgrading from the first version.
  `Math.random` is seeded, so each run sees the same set. They run before every deploy. Small screens:
  `ui.expectNoSideScroll()` checks that what's shown fits, at an iPhone SE's size too, without running the test again on one.
  `e2e/visual.spec.js` compares screenshots of the main screens with the saved ones (local only:
  the app uses system fonts, which differ in CI); after a deliberate change to the look, run
  `npx playwright test visual --update-snapshots` and check the new images.
  `scripts/e2e-coverage.mjs` lists the code the end-to-end tests never run (instructions at its top).

## Deploying

`.github/workflows/pages.yml` runs the tests, builds, and deploys `dist/` to GitHub Pages on
every push to `main` (*Settings → Pages → Source: GitHub Actions*). On your phone, open the site
and choose **Share → Add to Home Screen** on iOS, or **Install app** on Android. Installing
matters on iOS: Safari can clear storage for sites you haven't visited in a while, but installed
home-screen apps are exempt.
