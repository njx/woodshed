# A review of the iPhone app

For the session building it. Of `71d0d25`: `ios/`, `NATIVE.md` and how the web app behaves at
`woodshed://app/`. Done by reading the code, WebKit's source (`main`, so a given iOS may differ) and
Google's answers to requests from that address. Not built or run: that needs a Mac.

The approach is good: little native code, no bridge, and the address and bundle id can stay. Four things
to sort out before there's real practice data in it.

## Before switching

1. **Bring in `main`.** The branch is one commit behind, and that one (`8ffbd5a`) added **Export with
   recordings**: a `.tar` of the backup and every recording (`src/backup.ts`). A build without it can't
   import that file. `NATIVE.md` and `ios/README.md` both say recordings aren't in backups: out of date.
   Then check on the phone that Import backup lets a `.tar` be picked.

2. **Settle the Apple account first.** An installed app belongs to its team as well as its bundle id
   (`application-identifier` has both). Going from a free account to the paid program can change the team,
   and iOS then refuses to install over the old one ("application-identifier entitlement does not match":
   https://developer.apple.com/forums/thread/126589). It would have to be deleted, with its data. So either
   join before real data goes in, or export with recordings before changing. Belongs in the README, beside
   "don't delete the app".

3. **A Google key limited to a website can't work here.** WebKit sends no referrer from a page that isn't
   http(s) (`SecurityPolicy::generateReferrerHeader`), so Google has no site to match. The app's own
   instructions (`src/ui/voices.ts`, from `location.origin`) would say to allow `woodshed://app/*`, which
   doesn't help. Either:
   - a second key, limited to Cloud Text-to-Speech and nothing else (simplest); or
   - one limited to the iOS app, with the page sending `X-Ios-Bundle-Identifier`. Google's preflight allows
     that header from `woodshed://app`; not tried with a real key.

   The instructions need a small change in the web code either way.

4. **An older build opens newer data without a word.** `build-web.sh` packages whatever is checked out. Data
   one schema version ahead was tried on the current code: it opened as normal, with no message and no copy
   kept. The web app should refuse it (a fix for `main`). Here: show the commit and the build's date
   somewhere, and build from an up-to-date `main`.

## The questions asked

### 1. What differs at `woodshed://app/`

Nothing else found that should break. It counts as a secure context; the service worker code is skipped
when there isn't one; links, `irealb://` ones included, go through as taps. With no service worker there's
no "A new version is ready". To check on the phone:

- **Sound:** the silent switch, and the tuner, metronome and recorder together.
- **The screen stays on** with the metronome or the exercise timer running (`src/keepawake.ts`). If the wake
  lock is granted but does nothing, its fallback never starts.
- **Speech** still hears after a reply has been read aloud. Its microphone check goes through
  `requestMediaCapturePermissionFor` too, so `.grant` there should cover it, and iOS should ask once.
- **Storage:** what `navigator.storage.persisted()` says. WebKit grants `persist()` only to some sites
  (app-bound domains among them), so perhaps false. The risk looks low even so: one origin, a limit of about
  15% of the disk, and using the app counts as visiting it.

### 2. Secrets

It holds to the rules in `CLAUDE.md`: no script message handlers or injected scripts, no other site can load
inside, the mic is granted to our own page only, and the content policy is in the built page. Two cautions:

- **Run in Xcode installs a Debug build**, which a Mac the phone trusts can inspect, keys and all. Use a
  Release build day to day. Xcode can still copy the data out of any development-signed app.
- iCloud and Finder backups of the phone should include the app's data, and so the keys (not checked).
  Reasonable, but worth saying: the rule about backups is about the app's own.

### 3. The address and the bundle id

Keep both. Neither is seen, so a new name or domain doesn't matter to them. Signing in with an email and
password (`SYNC.md`) works from this address. Passkeys, links by email and "Sign in with…" would each need
native work; `SYNC.md` doesn't plan on them.

### 4. The live site, or its own copy

**Recommended: its own copy, with a way to update it.** Not settled: for the user to decide, with hosting.

- It works offline for certain, and hosting can move without moving the data.
- Before syncing is built, it needs an updater: fetch the new files, check they're all there and whole, use
  them from the next launch, and go back to the last good ones if the page doesn't start. The address stays
  the same, and so does the data. Then an old copy can't stop syncing for long.
- Whoever controls the hosting could then change the app's code, as with the web app today.
- It can wait: with a free account the app is installed again every 7 days anyway.

`SYNC.md` ("It should load the live site") changes to match if this is agreed.

### 5. What a backup leaves out

The mic choice **is** in it, by name. Recordings are, if exported with them. Still missing:

- both API keys
- the assistant's spending totals
- the Google voice, its pace, and the month's count of characters. The count starts again at zero, so
  switching mid-month weakens the guard on the free amount
- whether replies are read aloud
- the Library's filters, and today's changes to an exercise's timer
- Earlier copies, and recordings that aren't in any note

## Smaller

- `webViewWebContentProcessDidTerminate` loads the page again every time. If it crashes as it opens, that
  never ends: stop after a few tries close together, and say so.
