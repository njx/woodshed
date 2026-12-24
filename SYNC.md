# Syncing between devices: the design

For review; nothing is built yet. What it's for: the phone and the Mac (and later the iPhone shell in
`NATIVE.md`) show the same practice data, and nothing logged is ever lost. One person now, perhaps two
friends soon. Read `CLAUDE.md` first for how the app is built.

**In short.** Each device keeps its whole copy and works offline, as now. A small Postgres database
(Supabase) holds the shared copy, as one row per tune, log entry, note and so on. A device finds what
to send by comparing its data with the last version the server confirmed, so there's no separate queue
to lose. When two devices changed the same thing, the app merges them field by field.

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
keep the **base**: each record as the server last confirmed it, with its version number; and, for
records that differ from it, when they were last changed here.

    to send = the data now, compared with the base

- Everything is covered without touching the commands: taps, the assistant, undo, a restored backup,
  the timer.
- Killed before sending: both are on disk, so the next start finds the same difference.
- Killed after sending, before the answer: it's sent again, the server says its version has moved on,
  the merge finds both sides equal, and nothing changes.
- **Only the fields that changed are sent,** so an older app can't wipe a field it doesn't know about.
- The data and the base are written in **one IndexedDB transaction** when something arrives, so they
  can't disagree.

Cost: a new library is 316 items and about 550 KB (the largest tune 3.5 KB). A year of six things a day
adds about 420 KB. Comparing all of that took about 6 ms in Node on a server; the phone is to be measured.

### When it sends and fetches

- **Sends** about a second after a change is saved, and at once when the app is hidden (`fetch` with
  `keepalive`, which allows about 64 KB; anything bigger waits for the next start).
- **Fetches** on opening, on coming back to the front, when the connection returns, after a send that
  was refused, and about every 30 seconds while the app is in front.
- Failures are tried again with growing gaps, up to five minutes, and on the next of those moments.

Polling is enough for one person moving between two devices. Supabase's live updates can be added
later without changing anything else.

### On the server

One general table, not one per kind of thing:

    accounts  user_id (key) · rev · schema · ready
    records   user_id · kind · id (key, together) · data (jsonb) · rev · edited_at · deleted
              index on (user_id, rev)

- **Why general:** the app's data model has changed 17 times. This way the app's own checks
  (`validate.ts`) and migrations stay the single definition, and the database rarely changes. The data
  can still be queried with SQL. The price is that the database can't check a tune's fields itself.
- **Fetching** is a plain read: my records with `rev` above the last one I have, in order, in pages. It's
  applied only once the last page is in, so a tune and its history arrive together.
- **Sending** is one function, `push(schema, changes)`, where each change says which `rev` it was based on:
  1. lock the account's row, so one person's sends go one at a time;
  2. if any change is based on an old `rev`, write nothing and return the current rows for the app to
     merge and try again;
  3. otherwise write them all (the changed fields into each row), giving each the account's next `rev`.
- Numbering inside that lock matters. With an ordinary sequence, 12 can become visible before 11, and a
  device that fetched up to 12 would never see 11.
- **Deleting** marks the row (`deleted`) and keeps its data for 90 days.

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

- What it's missing: nothing makes `types.ts` and `validate.ts` agree. A test with one of everything,
  every field filled in, that must come through unchanged, covers that. It's part of step 1.
- The database checks only the outside: a known `kind`, an id of the right form, an object, and a size
  limit (a bad app shouldn't be able to fill it).

### Merging

Three versions are compared: the base, mine and theirs. A field only one side changed takes that
change. If both changed it, the record edited later wins, by when it was edited, not when it arrived.
(That trusts the devices' clocks, which is fine for one person's.)

Some fields only make sense together, so they're taken as a group:

| Group | Why |
|---|---|
| `focus`, `always`, `off` | One choice; mixed, `validate.ts` would drop one |
| `solo`, `tunesOnly` | Can't both be true |
| `ivl`, `due` | One review date |
| `level`, `levelSetAt` · `tempo`, `tempoSetAt` | A value and when it was set |
| `chart`, `chartEdited` · `abc`, `meter`, `home` | One piece of music |

And by kind:

| Data | Rule |
|---|---|
| Practice log, long tones | Mostly added; ratings edited. Merge by field |
| Diary | Merge by field; if both changed the **text**, keep both, one under the other |
| Tunes and exercises | Merge by field; same for their notes. `keyTempos` merges key by key |
| Practice sessions | Sent when they start and end, and every few minutes between. Time two devices both counted is counted once |
| The assistant's memory and ideas | Added and deleted; ideas need ids first |
| Settings | Merge by field |

**A delete beats an edit.** Simple to predict, and deleting something with history already asks first.
What another device logged offline against a deleted tune goes with it, as it does now.

**Undoing a delete** has to work even once the delete has been sent, so the base remembers deleted
records and their version. One that's there again after its delete was confirmed here is a deliberate
return, and it's brought back; an edit made without knowing about the delete isn't.

**When an edit loses,** the losing value is kept in a short list on that device (the last 50), shown in
Settings. It should stay empty.

### Today's set

The hard one: each device makes the day's set itself, with random picks, on its first look after 4 am.

- When a new day starts online, the app fetches first and waits **up to two seconds** before making a set.
- If two were made anyway, the first to reach the server wins. If something in the other was already
  played, it's added to the winner.
- After that it merges by its entries (each has its own id): added, taken out, or changed.
- What's been played comes from the log, which is never dropped, so a swapped set can't lose practice.

### What stays on the device

The running timer (`timing`), microphone choice and recording type, the metronome's last tempo and beats,
hints seen, which instrument's keys are shown (`view`), the welcome, screen filters, the Anthropic key,
the earlier copies, and undo. Signed in on a new device, you type the Anthropic key again.

### While you're using it

- Changes that arrive are put into the existing objects, so open details stay open and are redrawn.
- They wait while you're typing in a field, and until an assistant's turn is over.
- Undo puts back a copy of everything from before a change, so it would also take back something that
  arrived since. The offered Undo is withdrawn when changes arrive (`dataChanged()` does this today).

## Signing in for the first time

Every device makes its starting tunes with **its own random ids**, so simply adding two devices together
would give two of all 301 tunes.

| This device | The account | What happens |
|---|---|---|
| Anything | Empty | This device's data goes up. `ready` is set when it's all there; until then no other device can join |
| Not used yet (nothing played, written or changed) | Has data | The account's data replaces it |
| Used | Has data | It asks: use the account's, or combine the two |

Combining matches tunes by id, then by starting name, then by name, and gives this device's the
account's ids (`reId` in `store.ts` does this for one item already). A copy is kept first (`keepCopy`)
in every case.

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

## Guarding against ourselves

A sync bug can spread damage to every device, so:

- **Many deletes at once** (over 20 records, or a tenth of a kind) that didn't come from a reset, a restore
  or deleting an item stop the sync and ask.
- **What `validate.ts` drops isn't a delete.** The base goes through the same checks before comparing, so
  a record this version can't read isn't removed for everyone.
- **App versions differ.** The account has a schema number. An older app stops syncing and says it needs
  updating; it still works on its own. A newer one fetches everything, migrates it, sends the result and
  raises the number.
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

- **Merging:** each rule above, in Vitest.
- **Many devices:** a pretend server and three devices doing random things, with sends lost, answers lost
  and apps killed at any step. At the end all must be equal and every log entry present. Seeded, so a
  failure can be repeated.
- **The SQL:** run against a real Postgres in the tests (PGlite, as a development dependency), including
  one user trying to read and write another's rows.
- **In the browser:** two pages as two devices, in Playwright.
- **For real:** the Mac first, with the phone on a backup, for a week before relying on it.

## Order of work

1. **Before any server:** the window lock; ids for ideas; `diff.ts` and `merge.ts` with their tests.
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

## For you to decide

1. **Password or emailed code?** I'd start with passwords.
2. **Does a delete always win?** The other choice is that a later edit brings the thing back.
3. **Which instrument's keys are shown: per device?** I've assumed so (tenor on the phone, piano at the
   Mac, say). It could follow you instead.
4. **Take video out of the recorder** too, now that you use another app for it? Not needed for syncing.

## For reviewers

In general:
- Is finding changes by comparing with a base sound, or is there a case where it sends the wrong thing?
- Is one general table the right trade, against a table per kind?
- Is the day's set rule good enough, and is anything in the merge groups missing?
- Plain `fetch` for signing in and refreshing, or Supabase's own library?

From the iPhone shell's side:
- Does the page's origin stay the same between builds? The base and the sign-in live in its storage.
- Do `visibilitychange` and `pagehide` fire in the web view when the app goes to the background, and does
  a `keepalive` request finish? If not, should the shell ask iOS for a little time to send?
- Is the web view's storage safe for the sign-in, or should that be in the Keychain?
- Will password autofill work in the web view?
- A shell starting empty would join as “not used yet”, which replaces the backup route in
  `NATIVE.md`. Is anything missing for that?

## Not checked yet

- How long the comparison takes on the phone.
- That a Mac Dock app keeps its storage apart from Safari's (it's treated as another device either way).
- Supabase's limits and prices are from its documentation and pricing page as of December 2026.
