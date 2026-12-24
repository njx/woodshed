# Handoff: an iPhone shell for Woodshed

A brief for Claude Code running on a Mac with Xcode. Read `CLAUDE.md` first (how the app is built, its
rules, the tests), then this. Nothing native has been started.

## What's wanted

The same web app inside a small native app, for one person's own iPhone. Not the App Store, not a
rewrite. The web app stays live and keeps working on its own; the shell adds what Safari won't allow.

Why, in order:
1. **The microphone asks for permission again and again** in the Home Screen app (the tuner, the
   recorder, and now talking to the assistant). It should ask once. Turning the mic on for every
   website in iOS Settings isn't wanted.
2. **Talking to the assistant should be the usual way to use the app**, so listening and speaking have
   to be reliable. Turn-taking for now (tap, talk, tap, hear the reply); full back-and-forth may follow.
3. Later, only if wanted: the metronome and timer alarm with the phone locked, stereo recording, a
   choice of mic and output, storage iOS won't clear (see “A native app” in `IDEAS.md`).

## Start with a trial, not the app

The smallest shell that answers these on the real phone (the Simulator can't: its mic and audio
session differ). Report the answers before building more; going further is the user's decision.

1. Does the mic ask once, and not again after the app is closed and reopened? (Tuner, then recorder.)
2. Do the tuner, the metronome and the recorder sound and work as they do in Safari, together too?
3. Does the browser's speech recognition (`webkitSpeechRecognition`) exist in the web view at all, and
   does it still hear after the app has spoken? If not, does Apple's own do it, over a bridge?
4. Is the practice data still there after installing a new build over the old one?

## Approach

- **Capacitor or a plain `WKWebView`**: either will do. Prefer whichever needs less code of our own for
  the mic, speech and sharing files; say which and why. Keep it in `ios/`, apart from the web code.
- **The web files**: bundle `dist/` (`npm run build`), so it works offline. Vite's `base` is `./`, so
  paths are relative already. Loading the live site instead would bring updates without a rebuild, but
  offline then leans on the service worker, which needs app-bound domains in a web view.
- **The service worker** (`src/sw.js`, registered at the end of `src/main.ts`) isn't needed with bundled
  files: check that the app does without it.
- **Keep the page's origin fixed from the first build.** IndexedDB and localStorage belong to it, so
  changing the scheme or host later looks like losing everything.
- **Mic permission**: `NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription` and
  `NSCameraUsageDescription` (the recorder takes video) in Info.plist, and the web view's
  `requestMediaCapturePermissionFor` answering `.grant` for our own page only. One developer reported
  silence from the mic after granting this way, so check there's sound, not just no prompt.
- **Speech**: two small classes are the only places that listen or speak: `Dictation`
  (`src/ui/dictation.ts`: `start`, `finish`, `stop`) and `Speech` (`src/voice.ts`: `begin`, `read`,
  `replay`, `stop`). Native versions (`SFSpeechRecognizer`, `AVSpeechSynthesizer`) go behind those, used
  when the bridge is there, so the web app is unchanged without it. Bias recognition toward tune names
  (`contextualStrings`): misheard titles are the likely weak point.
- **Audio session**: `src/audiosession.ts` sets Safari's `navigator.audioSession`. A native session will
  compete with it: have one owner.

## Data: the part to be careful with

- The shell starts empty. It doesn't share storage with the Home Screen app. Move over with Settings →
  Export backup, then Import backup in the new app.
- **Recordings aren't in backups**, nor is the Anthropic API key. Recordings have to be saved from their
  diary notes, or the export extended first. Say so before anyone switches.
- Keep the Home Screen app until the new one has been used for a while. From the switch on, use one
  only: they don't sync.
- Check that export (`navigator.share` with a file, or a download link), import (a file input), links
  to other apps (`irealb://`, Apple Music, Spotify) and `target="_blank"` work: web views often need
  help with each.

## What's changed around it since

- The mic is a quarter circle in the bottom right corner, on every screen: it goes into the safe area
  (`env(safe-area-inset-bottom)`, `--corner` in `styles.css`), so the web view has to run edge to edge.
- There's a wide layout (`src/ui/wide.ts`), so the web app covers the Mac by itself (Safari, File → Add
  to Dock): this is for the iPhone.
- **Syncing, with sign-in, is the next big piece** and is being built in the web app, not here (see
  `IDEAS.md`). Once it's in, signing in brings the data over, in place of the backup below. It needs a
  way back into the app after signing in: a code typed in is simpler than a link or a redirect.
- Apple's own models (Foundation Models) are only open to native apps: a possible assistant without an
  API key, see `IDEAS.md`. Not part of the trial.

## Rules that still apply

- The repository is public: no keys, team ids, or personal details in it.
- Pushing to `main` deploys the web app, and other sessions push there. Work on a branch of your own
  (`native-shell`, say), and don't let `ios/` into the web build.
- All the checks in `CLAUDE.md` pass, and the web app behaves the same in Safari.
- The assistant calls `api.anthropic.com` straight from the page with the user's key; its CORS answer
  allows any origin (checked with `capacitor://localhost`).

## For the user to decide

- **Signing.** A free Apple account works, but the app stops opening after 7 days until it's installed
  again from Xcode. The paid program ($99 a year) lasts up to a year. Free is enough for the trial.
- Whether the trial's answers make it worth going on.
