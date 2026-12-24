# Review of the sync design

A review of `SYNC.md` as of commit `1db0065`, in general and from the iPhone app's side (`NATIVE.md`).
It comes from reading the design and the code; nothing was built or run to test it. These are
suggestions: what to take up is the user's decision.

**In short.** The approach is sound: comparing with a base copy, one general table, numbering inside a
lock, and Postgres over Firestore are all good choices. Five things can lose or miscount practice, and
should be settled before building.

## Settle before building

1. **A delete can lose practice.** “A delete beats an edit” also drops what another device logged
   offline against the deleted tune, against the first aim (“nothing logged is ever lost”).
   *Suggest:* a delete still beats an edit, but a log entry the deleting device hadn't seen brings the
   tune back. (This is question 2 under “For you to decide”.)

2. **Recordings can be deleted.** When a used device takes the account's data, its own notes go, so its
   recordings are in no note, and `cleanupMedia` (`src/media.ts`) deletes them after 30 days. It spares
   what the earlier copies refer to, but looks only in `copies`: that keeps three, and the new sync
   copies are to live elsewhere.
   *Suggest:* `cleanupMedia` checks the sync copies too, and notes with recordings are kept when the
   account's data replaces a device's, as `importData` already does for a backup.

3. **A removed field has to be sent as removed.** The app turns many things off by deleting the field
   (`off`, `always`, `solo`, `tunesOnly`, `timer`, `lesson`). Merging the changed fields into the row's
   JSON can't take one out, so a tune set back to On would stay Off elsewhere.
   *Suggest:* each change has `set` and `unset`, with a test that turns each of these off.

4. **One card played on two devices counts twice.** `markPlayed` gives each log entry a random id, so
   the same card ticked on both, offline, makes two entries: counted twice, and still played after
   it's unticked once.
   *Suggest:* entries with the same day, item and `pid` are one. Keep the earlier one's `prev` and the
   later edit's rating.

5. **Combining two devices loses warm-up links.** `reId` (`src/store.ts`) changes `itemId` but not
   `warmup`, in the log or in today's set. `validate.ts` then drops the link, since that id is gone.
   It does no harm today, as `reId` is only used for Long tones, which is never the tune in `warmup`.
   *Suggest:* fix `reId` before combining uses it.

## Worth changing

- **Fixed ids for the starting tunes and exercises,** as the built-in ones have. Two new devices would
  then match by themselves, leaving little to combine. It also makes a reset safer: today it makes new
  random ids, so it would reach other devices as 316 deletes and 316 additions. Existing data needs a
  migration that changes ids by starting name (after 5, above).
- **Edit times for each field, not each record.** With one time per record, changing a tempo at 10:10
  makes that device's level from 10:00 beat another's from 10:05. Only fields that differ from the base
  need a time.
- **Undo and arrivals.** If anything arriving withdraws the offered Undo, a timer running on another
  device does so every few minutes. `undo()` already leaves practice sessions alone, except for the
  timer's own commands, so sessions arriving needn't withdraw the others.
- **The practice timer.**
  - `heartbeat()` calls `flush()` every 30 seconds without `save()`, so a hook after each save would
    send that often. It has to tell the two apart.
  - `awayStop` and `awayGap` take the last sessions in the list, so sort sessions by start after a
    merge. `awayGap` could also join sessions from two devices.
  - “Time two devices both counted is counted once” needs `practicedMs` and `practicedByDay` to handle
    overlaps: they add up lengths now.
- **Keep a marker for deleted records for good.** Clearing the data after 90 days is fine, but if the
  row goes too, a device away longer never learns of the delete.
- **The two-second wait** has to come before the first render: `ensurePlan()` is called while Today is
  drawn, and by the welcome, the commands and the assistant, and makes the set there and then.
- **Migrate the base with the same code as the data.** Otherwise an update looks like an edit to
  everything it touched.

### Merge groups to add

| Group | Why |
|---|---|
| `keys`, `types`, `keyBpm` (log, today's set) | Lists that line up; `validate.ts` drops `keyBpm` if the lengths differ |
| `key`, `alt`, `shift` (log, today's set) | One choice of key |
| `keyMode`, `keys`, `keysPerSession` (exercises) | How keys are picked |
| `lesson`, `lessonMs` (diary) | A length only counts with a lesson |
| `over`, `overKey`, `parts`, `prog` (today's set) | What a warm-up is played over |

## Checking what arrives

Agreed on using `validate.ts` and no schema library. One catch: “mostly leaves fields it doesn't know
alone” holds for a tune's or log entry's own fields, but not inside `chart`, `vary` or a note's `media`.
Those are rebuilt from the fields it knows, and so are practice sessions, long tones and memory notes.

Base and data are checked the same way, so this alone sends nothing. But if an older app edits a chart,
it sends the whole chart, without whatever a newer app had added inside. *Suggest:* a new field inside
one of those always raises the schema number, so older apps stop syncing first.

The test with every field filled in is a good idea. Have it cover the nested ones as well.

## The questions for reviewers

- **Is comparing with a base sound?** Yes, with 3 above.
- **One general table?** Yes, for the reasons given.
- **Is the day's set rule good enough?** Yes. If two sets were made, `planEntry` still finds what was
  played: it falls back to matching by item when the entry's `pid` isn't in the set.
- **Plain `fetch` or Supabase's library?** Plain `fetch` is fine. A refresh whose answer is lost is
  allowed for: Supabase [accepts the previous token again](https://supabase.com/docs/guides/auth/sessions).
  Running one at a time still matters, and the window lock helps.

From the iPhone app's side:

- **Same origin between builds?** Yes, as long as the address it loads never changes.
- **Do `visibilitychange`, `pagehide` and `keepalive` work in the background?** Not known: to be tested
  on the phone. Nothing depends on it, since what's unsent is on disk; it only delays the other device.
  The app can ask iOS for a little more time.
- **Is web storage safe enough for the sign-in?** Yes. The Anthropic key is kept there already, and the
  Keychain would need a bridge for little gain.
- **Password autofill?** Don't count on it in a web view. Signing in should be rare.
- **Does signing in replace the backup route?** For the data, yes. Recordings don't come over until step
  4, and video never does, so keep the Home Screen app until those are saved. The Anthropic key and the
  mic choice have to be set again.

## What syncing means for the iPhone app

An app that's out of date stops syncing. With the web files bundled, as `NATIVE.md` suggests, every
schema change would stop the phone syncing until it's rebuilt from Xcode, and there were two on 23
December alone.

*Suggest:* the trial loads the live site instead, so it updates as the Home Screen app does. Offline
then depends on the service worker, which needs app-bound domains, so the trial has to show that it
opens in airplane mode after being closed. If it doesn't, bundle the files with a way to update them.
Decide before real use: changing it later changes the origin, and leaves the stored data behind.

## The questions for the user

Suggestions only; none of these is decided.

1. **Password or emailed code?** Passwords.
2. **Does a delete always win?** Over edits, yes; over practice it didn't know about, no (1, above).
3. **Which instrument's keys are shown?** Per device.
4. **Take out video?** Leave it for now.
