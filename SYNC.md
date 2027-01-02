# Syncing between devices: the design

Updated after a review (`SYNC-REVIEW.md`, on the `sync-review` branch), and still being read through;
nothing is built yet. What it's for: the phone and the Mac (and the iPhone app in `ios/`, see
`NATIVE.md`) show the same practice data, and nothing logged is ever lost. One person now, perhaps two
friends soon. Read `CLAUDE.md` first for how the app is built.

**In short.** Each device keeps its whole copy and works offline, as now. A small Postgres database
(Supabase) holds the shared copy, as one row per tune, log entry, note and so on. A device finds what
to send by comparing its data with the last version the server confirmed, so there's no separate queue
to lose. When two devices changed the same thing, the app merges them field by field. Practice is never
dropped to settle a conflict.

## What it has to do

1. **Lose nothing when the app is killed.** iOS can end it at any moment, mid-send too.
2. **Work offline, and signed out,** exactly as it does now. Syncing is never waited for, with one short
   exception (the day's set, below).
3. **Be quiet.** No dialogs in normal use. If it stops working, the app says so.
4. **Keep one place for the rules.** The commands in `src/commands/` stay the only way data changes; they
   don't learn about syncing.

Not in it: working together on shared data, live cursors, web sockets, video, the Anthropic key.

## How it works

### Finding what changed

Today all the data is one object, saved whole to IndexedDB within 250 ms of a change. Next to it we'd
keep the **base**: each record as the server last confirmed it (deleted ones too, marked), how far
this device has fetched, and, for what differs, when each field (or group, below) was changed here.

    to send = the data now, compared with the base

- Everything is covered without touching the commands: taps, the assistant, undo, a restored backup,
  the timer.
- Killed before sending: both are on disk, so the next start finds the same difference.
- Killed after sending, before the answer: it's sent again, the server says there's something newer, the
  device fetches its own change back, finds both sides equal, and nothing changes.
- **Only the fields that changed are sent,** as two lists: `set` and `unset`. The app turns many things off by
  removing the field (`off`, `always`, `solo`, `tunesOnly`, `timer`, `lesson`…), and merging what's set into
  the row can't take one out: a tune put back to On would stay Off elsewhere.
- The data and the base are written in **one IndexedDB transaction** when something arrives, so they
  can't disagree.

Cost: a new library is 316 items and about 550 KB (the largest tune 3.5 KB). A year of six things a day
adds about 420 KB. Comparing all of that took about 6 ms in Node on a server; the phone is to be measured.

### When it sends and fetches

- **Sends** about a second after a change is saved, and at once when the app is hidden (`fetch` with
  `keepalive`, which allows about 64 KB; anything bigger waits for the next start). Not each time the
  running timer writes its time, every 30 seconds: that's `flush()` without `save()`, and the hook has to
  tell the two apart.
- **Fetches** on opening, on coming back to the front, when the connection returns, after a send that
  was refused, and about every 30 seconds while the app is in front. On a computer, also whenever its window
  gets the focus: one left open behind another window was in view all along, so `visibilitychange` doesn't
  come (`focus` does; the two together are one fetch).
- Failures are tried again with growing gaps, up to five minutes, and on the next of those moments.

Polling is enough for one person moving between two devices: what was done on the phone was sent as it
happened, so the Mac's first fetch, on opening or focus, has it. Supabase's live updates can be added later
without changing anything else, so that a window already in front doesn't wait for the 30 seconds.

### Showing it

A small pair of chasing arrows, only when signed in: beside the date on Today, and on a wide screen in the
strip of tabs, so on every screen.

- **They turn** while it's sending or fetching: on opening, focus, a tap, or when there's something to send or
  something has come. Not for the 30-second look that finds nothing, or they'd turn all day. For at least
  half a second, so they can be seen.
- **Still and faint** when all's well. **With a dot** when changes are waiting (offline, say). **In red** when
  it has stopped and needs you: signed out, an old version of the app, or the server paused.
- **A tap fetches now,** and says how it stands: “Up to date”, “3 changes waiting to be sent”, or what's wrong.
  That's the way to be sure, after switching devices.

### On the server

One general table, not one per kind of thing:

    accounts  user_id (key) · rev · schema · ready
    records   user_id · kind · id (key, together) · data (jsonb) · times (jsonb) · rev · deleted_at
              index on (user_id, rev)

- **Why general:** the app's data model has changed 17 times. This way the app's own checks
  (`validate.ts`) and migrations stay the single definition, and the database rarely changes. The data
  can still be queried with SQL. The price is that the database can't check a tune's fields itself.
- **Fetching** is a plain read: my records with `rev` above the last one I have, in order, in pages. It's
  applied only once the last page is in, so a tune and its history arrive together.
- **Sending** is one function, `push(schema, seen, changes)`, where `seen` is how far this device has fetched:
  1. lock the account's row, so one person's sends go one at a time;
  2. if **anything** in the account is newer than `seen`, write nothing: the device fetches, merges and tries
     again;
  3. otherwise write them all, giving each the account's next `rev`.
- The check is on the whole account, not record by record, because records depend on each other. One device
  deletes a tune while another logs practice of it: different records, so checking each on its own would let
  both through. For one person the extra fetch is rare and small.
- Numbering inside that lock matters. With an ordinary sequence, 12 can become visible before 11, and a
  device that fetched up to 12 would never see 11.
- **Deleting** marks the row for good, so a device away for a year still learns of it. Its data is cleared
  after 90 days (`push` does that as it goes).

### Why Postgres, for what's mostly JSON

Firestore (Google's own, hosted only by Google) would fit the shape, and keeps unsent changes and sends
live updates by itself. But those are the easier parts, and it settles conflicts its own way: the last
write to arrive wins, even an older one made offline. Its transactions, which could check first, only
work online. The app would also hold two copies, its own and Firestore's. With Postgres the JSON is a
column, the merging is ours, and the data can be moved to any other Postgres.

### Checking what arrives

What comes from the server goes through `validate.ts`, like a backup does: its checks for one record are
made usable on their own, and what refers to other records is checked once everything's in. **No schema
library (Zod, say) for now.** `validate.ts` repairs what it can rather than refusing it, checks records
against each other, and mostly leaves fields it doesn't know alone, which older apps need. Zod would
be a second definition of the same data, or a rewrite of the first, at the moment it matters most.
The wrapper around each record (`kind`, `id`, `rev`…) is small enough to check by hand.

- **Inside `chart`, `vary` and a note's `media`,** and in sessions, long tones and memory notes, unknown fields
  aren't kept: they're rebuilt from the ones it knows. An older app editing a chart would drop what a newer
  one had added inside. So a new field in any of those always raises the schema number.
- What it's missing: nothing makes `types.ts` and `validate.ts` agree. A test with one of everything,
  every field filled in (the nested ones too), that must come through unchanged, covers that. It's part of
  step 1.
- The database checks only the outside: a known `kind`, an id of the right form, an object, and a size
  limit (a bad app shouldn't be able to fill it).

### Merging

Three versions are compared: the base, mine and theirs. A field only one side changed takes that
change. If both changed it, the later edit wins, by when it was made, not when it arrived. The time is kept
for each field, or group: with one for the whole record, changing a tempo would make that device's older
level win too. (This trusts the devices' clocks, which is fine for one person's.)

Some fields only make sense together, so they're taken as a group:

| Group | Why |
|---|---|
| `focus`, `always`, `off` | One choice; mixed, `validate.ts` would drop one |
| `solo`, `tunesOnly` | Can't both be true |
| `level`, `levelSetAt` · `tempo`, `tempoSetAt` | A value and when it was set |
| `chart`, `chartEdited` · `abc`, `meter`, `home` | One piece of music |
| `keyMode`, `keys` (exercises) | Fixed keys need their keys |
| `keys`, `types`, `keyBpm` (log) | Lists that line up; `validate.ts` drops `keyBpm` if they don't |
| `key`, `alt`, `shift` (log) | One choice of key |
| `lesson`, `lessonMs` (diary) | A length only counts with a lesson |
| `keys`, `types`, `key`, `alt`, `shift`, `prog`, `over`, `overKey`, `parts`, `form` (a card in the set) | What to play: one decision. Its tempo and `how` are apart |

And by kind:

| Data | Rule |
|---|---|
| The chat with the assistant | On the device, and in backups (`joined()` in `history.ts` merges two). Not synced in the first version |
| Time on each thing (`times`), what's going now (`active`) | Mostly added. `active` goes with the running session: one for the account, or each device's own? To settle |
| Practice log, long tones | Mostly added; ratings edited. Merge by field |
| Recordings to slow down (`tracks`) | Edited on one device at a time, as a rule. Merge by field; `grid`, `loop` and `spots` each whole. The sound is media, like a take's |
| Diary | Merge by field; if both changed the **text**, keep both, one under the other |
| Tunes and exercises | Merge by field; same for their notes. `keyTempos` merges key by key |
| Practice sessions | Sent when they start and end, and every few minutes between; kept in order of start (`awayStop` and `awayGap` look at the last ones). Time two devices both counted is counted once: `practicedMs` and `practicedByDay` add up lengths now, so they need to handle overlaps |
| Wrap-ups (end of a session) | One for each day practiced, under its date, with only the choices you changed (the rest are worked out). Merge tune by tune. The note for next time is a diary entry |
| The assistant's memory and ideas | Added and deleted; ideas need ids first |
| Settings | Merge by field |

**A delete beats an edit, but not practice.** Deleting something with history already asks first, so a change
made elsewhere without knowing goes with it. But if another device logged practice the deleting one hadn't
seen, the tune comes back:

- with its whole history and its links from diary notes, which the delete took away; both devices still
  have them, one in its data and the other in its base (after 90 days, only the one that was away does);
- and the app says so: “Kept Solar: you'd practiced it on another device.”

It works whichever arrives first, as every send is on top of everything before it (above): the device that
finds both is the one that puts it back.

**Undoing a delete** has to work even once the delete has been sent. The base remembers deleted records, so
one that's there again after its delete was confirmed here is a deliberate return, and it's brought back.

**The same card ticked on two devices is played once.** A log entry's id is random now, so two offline ticks
would be two entries: counted twice, and still played after one is taken back. Instead it's made from the
card's own id (or, played without a card, the day and the item), so both are the same record. Ticked on a
device that never saw it ticked, it comes back even if it was unticked elsewhere: that's practice too.

**When an edit loses,** the losing value is kept in a short list on that device (the last 50), shown in
Settings. It should stay empty.

### Today's set

How the set is picked has changed (`src/nextup.ts`), which makes this easier: **what
you're working on is worked out from the log and the wrap-ups, not stored,** so there's no schedule to
merge. (The review dates, `ivl` and `due`, and the log's `prev` are gone.)

The app picks a set at once, and saves it. The assistant may then go over it, which can take a minute or a
whole conversation. **Its changes are edits to the saved set,** like yours. So the slow part never holds
anything up, and there's only ever one set to edit.

Making it:

- When a new day starts online, the app fetches first and waits **up to two seconds** before making a set.
  That has to come before the first draw: `ensurePlan()` makes the set on the spot, and it's called as Today
  is drawn, and by the welcome, the commands and the assistant.
- If two were made anyway (both offline, say), the first to reach the server wins. If something in the other
  was already played, it's added to the winner; or, if the winner has it too, its log entry is given to that
  card (so played on both, it's still once).

Changing it:

- It merges by its cards (each has its own id): added, taken out, or changed. Its order is a number on each
  card, so moving one doesn't touch the rest.
- When the assistant lays out a set, the app fetches first, then applies it to the set as it is by then: cards
  played or added meanwhile stay.
- Started with the assistant on the phone, then moved to the Mac? What it had already changed is there. What
  it was still working out isn't; ask again on the Mac.

What's been played comes from the log, which is never dropped, so a swapped set can't lose practice.

Each day's set is a record of its own, kept for a month or so with what became of it (played, swapped, taken
out), for the assistant to learn from.

**Not a lock.** We thought about one device claiming the day while it makes the set, with a time limit in case
it dies. It would only help with two devices setting up at the same moment, which hardly happens; it does
nothing offline; and the second device would have to wait for a conversation to end. Saving the app's own
set at once needs none of that.

### What stays on the device

The running timer (`timing`), microphone choice and recording type, the metronome's last tempo and beats,
hints seen, which instrument's keys are shown (`view`), the welcome, screen filters, the Anthropic key,
the earlier copies, and undo. Signed in on a new device, you type the Anthropic key again.

### While you're using it

- Changes that arrive are put into the existing objects, so open details stay open and are redrawn.
- They wait while you're typing in a field, and until an assistant's turn is over.
- Undo puts back a copy of everything from before a change, so it would also take back something that
  arrived since. The offered Undo is withdrawn when changes arrive (`dataChanged()` does this today), except
  for practice sessions alone, which an undo leaves as they are: a timer running on the other device mustn't
  take away your Undo every few minutes. (An Undo of the timer's own commands is withdrawn even then.)

## Signing in for the first time

Every device makes its starting tunes with **its own random ids** now, so adding two devices together would
give two of all 301 tunes. **First, they get fixed ids,** as the built-in exercises have, so two devices match by
themselves, and a reset is edits rather than 316 deletes and 316 additions:

- The ids are written out in the starting lists, and a test checks they're all different. (Making them from the
  names showed that Monk's Mood is in the list twice, with a straight and a curly apostrophe: one goes, and
  in existing data the two become one, keeping what's been done with either.)
- An update changes the ids in existing data by starting name (exercises by name), everywhere they're used,
  the exercise timer's own storage included; if two have the same one, the first gets it. Earlier copies and old backups go through it when put back.
- `reId` in `store.ts` does the changing, but misses `warmup` in the log and in today's set, and
  `validate.ts` then drops the link. That's fixed first.

| This device | The account | What happens |
|---|---|---|
| Anything | Empty | This device's data goes up. `ready` is set when it's all there; until then no other device can join |
| Not used yet (nothing played, written or changed) | Has data | The account's data replaces it |
| Used | Has data | It asks: use the account's, or combine the two |

Combining matches by id, then, for what you've added yourself, by kind and name, giving this device's the
account's ids. With no base to compare, the later edit of each field wins. A copy is kept first in every case.

**Recordings:** when the account's data replaces a device's, its notes with recordings are kept, as restoring a
backup does. And `cleanupMedia`, which deletes recordings in no note after 30 days, has to look at the new
sync copies too: it spares only what the three earlier copies refer to.

- **Signing out** leaves the data on the device. Signing in as someone else never merges: it replaces,
  after asking.
- **Restoring a backup or resetting** while signed in says it does so on every device.

## Accounts and privacy

- **Email and password, with accounts made by hand** in Supabase's dashboard and sign-ups turned off.
  Codes by email would be nicer, but Supabase's own sender only reaches the project's team, two an
  hour; friends would need a mail service set up. Links by email are out: they'd open in Safari, not in
  the Home Screen app.
- **Each person sees only their own rows,** enforced by the database (row level security), not the app.
  The table can be read but not written directly; writing goes through `push`, which takes the user from
  the sign-in, never from what's sent.
- The project's address and publishable key go in the public repository, which is what they're for. The
  secret key never does, nor in GitHub.
- The data isn't encrypted against the project's owner: **you could read a friend's diary** in the
  dashboard. Say so to them. Deleting an account deletes its rows.

### Secrets

| What | Where it is | Who may read it |
|---|---|---|
| The Anthropic key | Its own record on the device (`src/assistant/key.ts`) | The code that calls Anthropic. **Never** synced, in a backup, or read by the assistant |
| The Google key (the assistant's voice) | The same way, a record of its own in that module | `src/googlevoice.ts`, which sends it only to Google. Same rule |
| The Gemini key (listening) | The same way, a record of its own in that module | `src/gemini.ts`, which sends it only to Google. Same rule |
| The sync sign-in | The same way, in a record of its own | `src/sync/server.ts` only. Same rule. The password isn't kept |
| Supabase's secret key, the deploy key | Not in the app or the repository | You |

**The assistant can't get at a secret.** In place now for the three keys, and the sign-in joins them:

- No command or assistant tool may use the modules or the database the secrets are in; a test fails if one
  does. What the tools read is the practice data, which has no secrets in it.
- Whatever is sent to the model has anything that looks like a key taken out first, in case one was pasted
  into a note.
- The page may connect only to its own address, Anthropic, and Google's text to speech and Gemini (a Content-Security-Policy, in
  `vite.config.js`), and runs no script but its own files. That stops the usual ways of getting a key out;
  not every way (a page can still be sent to another address). Supabase's address is added there, the
  project's own and no wider.
- In the iPhone app, nothing native offers the page's scripts a way to read secrets, or the other way round. All
  they say to each other is that the page has started, and that there's a new version.

**Check it at every review** that touches the assistant, storing, syncing or hosting: what new place holds a
secret, who can read it, and could it reach the model, a backup, a log or another server?

Not secret, but private: what's said in the background of a recording, diary notes about other people (a
teacher), and links that open a private file, whose addresses the assistant's reading tools leave out.
Recordings aren't sent to the assistant. Diary notes and practice are, when you use it.

## Guarding against ourselves

A sync bug can spread damage to every device, so:

- **Many deletes at once** (over 20 records, or a tenth of a kind) that didn't come from a reset, a restore
  or deleting an item stop the sync and ask.
- **What `validate.ts` drops isn't a delete.** The base goes through the same checks before comparing, so
  a record this version can't read isn't removed for everyone.
- **App versions differ.** The account has a schema number. An older app stops syncing and says it needs
  updating; it still works on its own. A newer one fetches everything, migrates it, sends the result and
  raises the number.
- **An update isn't an edit.** The base goes through the same migration as the data, so what an update changed
  has no edit time and never beats a real edit. It still has to be sent: what's compared for that is the
  rows as the server has them, or they'd stay old under a new number.
- **Migrations have to give the same result on every device** from now on: no random ids for anything they
  add (the built-in exercises already have fixed ones).
- **A copy before the first sync and once a week**, in a place of its own (only three are kept today, and
  these mustn't push out the ones from before an update).
- **Two windows of the app** in one browser already overwrite each other's saves, and a Mac makes that
  likely. Only one window at a time may save and sync (the Web Locks API); the other says so. Worth
  fixing even without sync.

## Code

    src/sync/diff.ts     state ↔ records; what changed since the base (pure)
    src/sync/merge.ts    the three-way merge, and the set's (pure)
    src/sync/server.ts   sign in, refresh, fetch, push: plain fetch, no new dependency
    src/sync/sync.ts     when to do what; the base; status
    src/ui/sync.ts       Settings → Sync: sign in, “Up to date” or “3 changes waiting”, sign out
    supabase/            the SQL, applied by hand

`store.ts` gains one hook (after a save) and a way to write several values at once. The server part is
about five requests, so a library seems more than it needs; the fiddly one is refreshing the sign-in,
which must never run twice at once.

## Testing

- **Merging:** each rule above, in Vitest. Among them: everything that's turned off by removing its field; a
  delete against practice, in both orders; and the same card ticked twice.
- **Many devices:** a pretend server and three devices doing random things, with sends lost, answers lost
  and apps killed at any step. At the end all must be equal and every tick not taken back present. Seeded,
  so a failure can be repeated.
- **The SQL:** run against a real Postgres in the tests (PGlite, as a development dependency), including
  one user trying to read and write another's rows.
- **In the browser:** two pages as two devices, in Playwright.
- **For real:** the Mac first, with the phone on a backup, for a week before relying on it.

## Order of work

The new way of picking the set is in: it took away data that would otherwise have needed merging. Next:

1. **Before any server:** the window lock; the `reId` fix, then fixed ids for the starting tunes and exercises;
   ids for ideas; log entry ids from their cards; overlapping practice time; the test with every field; and
   `diff.ts` and `merge.ts` with their tests. All but the last is worth having without syncing.
2. **The server and signing in,** then sending and fetching, behind Settings → Sync.
3. **Your phone and Mac.**
4. **Audio recordings.**
5. **Friends:** their accounts, with the onboarding in `IDEAS.md`.

### Audio recordings (step 4)

- Files go in Supabase's storage, one folder a person, with the same privacy rule. The diary note syncs
  first; until the file is there, or on a device without it, it says where the recording is.
- Sent in the background, one at a time; fetched when you tap play, then kept.
- The recorder makes about 1 MB a minute. Free is 1 GB in all (about 17 hours, shared by everyone) and
  50 MB a file (about 50 minutes). Settings shows what's used. A choice to send only the ones you
  mark may be needed.
- **Video isn't sent.** Old video clips stay on the device that has them.

## Cost

Free for one person and a few friends: 500 MB of data (we'd use about 1 MB each), 1 GB of files, 5 GB of
transfer a month. Two catches on the free plan: **no backups** (each device has a full copy, and there's
Export), and a project **unused for a week is paused** until it's resumed in the dashboard. The app keeps
working and says that syncing has stopped; what's waiting goes once it's back. Pro is $25 a month.

## Decided

1. **Signing in:** a password, with accounts made by hand.
2. **Deletes** beat edits, but not practice the deleting device didn't know about.
3. **Which instrument's keys are shown** is each device's own.
4. **Video** stays in the recorder for now, and isn't synced.
5. **No library** for signing in or for checking data. A refresh whose answer is lost is allowed for (Supabase
   takes the previous token once more), but only one may run at a time.

## The iPhone app

- **It has its own copy of the web files, and updates it by itself** (the user's decision; built). Each time it
  comes to the front it looks at `release.json` on the site, and fetches a newer version whole, with every
  file's checksum right, or not at all (`ios/Woodshed/Updates.swift`, `ios/README.md`). So it opens offline for
  certain, and the site can move without the stored data being left behind: its address stays `woodshed://app`.
- What that means for syncing:
  - A deploy that raises the schema number reaches it the next time it's opened with a connection, as it does
    the web app. Until then it stops syncing and says it needs updating, and still works on its own.
  - That message should say what to do there: close and open the app, with a connection. Not a rebuild in Xcode:
    that's only for changes to the app itself.
  - A new version that doesn't start is given up for the one before. If it had already raised the schema
    number, the older one can't open the data (it says so, and leaves it alone) or sync, until the next deploy.
    So a version that raises it is worth trying in the Simulator first.
- It joins like any new device, by signing in. Recordings come over only in step 4, and video never, so the
  Home Screen app stays until those are saved. The Anthropic key and the microphone are set again.
- The sign-in is kept in web storage, as the Anthropic key is. Password autofill may not work there.

## Not checked yet

- On the iPhone app: whether `visibilitychange` and `pagehide` come in the background, and `keepalive` requests
  finish. Nothing is lost if not; the other device just hears later.
- How long the comparison takes on the phone.
- That a Mac Dock app keeps its storage apart from Safari's (it's treated as another device either way).
- Supabase's limits and prices are from its documentation and pricing page as of December 2026.
