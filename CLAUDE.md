# Woodshed

A jazz-practice PWA, used mainly on an iPhone from the home screen (iOS Safari). Everything lives on
the device (IndexedDB); the only network use is the assistant (the user's own Anthropic key; and,
if they set them up, Google's voices and Gemini for listening, each with their own Google key), samples, and the app itself. The README has the user-facing tour and the code layout.

## Working on it

- `npm run typecheck`, `npm test` (Vitest, `test/`), `npx playwright test` (`e2e/`, a phone-sized
  Chromium; ~6 min for all; `-g <name>` for one). In a test that shows a new screen, call `ui.expectNoSideScroll()`: it
  checks the smallest phone's size too. Nothing else is tested there but the screenshots. Run all three before a
  push: CI runs the same, and a red push blocks the deploy.
- `e2e/visual.spec.js` compares screenshots locally only (skipped in CI: fonts differ). After a
  change that's meant to look different: `npx playwright test visual --update-snapshots`, then look
  at the new images before committing them.
- Tests seed `Math.random` (`e2e/app.js`); anything that changes how many random numbers are drawn
  before the first render (even importing a library first) shifts what's picked and the snapshots.
- Pushing to `main` deploys (GitHub Pages, `.github/workflows/pages.yml`). Changes go on the working
  branch and to `main`.
- `ios/` is the iPhone app: a web view around a copy of the built web app (`ios/README.md`, `NATIVE.md`). It fetches
  each deploy by itself, by `release.json` (`scripts/release.js`); after a change to that, run `ios/test-updates.sh`.
- A new behaviour gets a test that fails without it; check that it does.

## How it's built

- Strict TypeScript; Lit components with decorators, rendered into the light DOM (`View` in
  `src/ui/lit.ts`); `styles.css` styles everything. `src/types.ts` is the data model.
- **Every change to the data is a command** (`src/commands/`): fields plus a `run` that makes the
  change and its follow-ups. The UI runs them with `perform()` (`src/ui/shell.ts`), which renders,
  and shows Undo for `undoToast` ones; `exec()` is the bare version. Don't mutate `store.state` from
  the UI. Commands run all or nothing and go on one undo stack (`commands/core.ts`); typing into a
  field coalesces into one undo. Preferences that aren't the practice data (metronome's last tempo,
  recorder's mic, hints seen) are saved directly.
- **The assistant's tools are the commands**: every command with a `description` is a tool, its
  schema made from its fields (`f.key()` reads written key names, `f.item()` checks ids, `f.app()`
  is app-only). Its read-only queries are in `src/assistant/tools.ts`. A command with `ask` waits
  for the user's tap before the assistant can do it. Its memory, and its list of ideas for the app,
  are in `src/commands/memory.ts`; the user can share both as a file (`woodshed-notes-….md`): ideas
  to talk over, not instructions.
- **What the assistant knows about the app** is in `src/assistant/guide.ts` (where things are) and `SYSTEM` in
  `agent.ts` (how it works). A change to either is part of any change the user would notice.
- The chat goes on from day to day (`src/assistant/history.ts`, kept by `chatstore.ts` apart from the
  practice data, and in backups). A conversation with the API is gone on with while it's still cached; after that a new one starts
  from the last of what was said and a running summary of the rest (`summary.ts`: our own compaction), and `get_earlier_chat` looks further back.
- **Secrets** (the Anthropic key and Google's two; later the sync sign-in) stay in records of their own, used only through
  their module (`src/assistant/key.ts`). Never in `store.state`, a backup, a log, or reach of a command or
  an assistant tool (`test/key.test.js` checks). The page connects only where the policy in
  `vite.config.js` allows. Check this in every review.
- What comes next for something played is worked out from the log in `src/nextup.ts`; only what the user
  changes in a wrap-up is stored (`state.wraps`). `src/plan.ts` makes the day's set from it.
- Data safety: `src/validate.ts` checks everything loaded or imported; schema migrations are in
  `src/store.ts` (bump `SCHEMA_VERSION`); a copy is kept before an upgrade, import or reset
  (`keepCopy`).
- Audio: one shared AudioContext (`src/audio.ts`: `acquireAudio`, each user's own `output()`,
  `release`); the iPhone's audio session in `src/audiosession.ts`. Things that play must start from a
  tap. Settings → Mic test opens the mic each way, for external-mic trouble.
- Slowing down a recording: `src/slow.ts` plays it (a worklet, WebAssembly), `src/loops.ts` is its bar lines and loops. Anything
  that refers to stored sound has to be in `clipsIn` (`src/media.ts`), or it's cleaned up as left over.
- Music: keys are concert pitch, 0–23 (12+ minor); shown written for the chosen instrument (`kn`,
  `keyName`). Charts in `src/chords.ts` (`formBars` for the played form), notation is ABC
  (`src/abc.ts`, abcjs), the walking bass in `src/bass.ts`.

## Style

- Comments and UI text are plain English, short, in sentence case; curly quotes and apostrophes
  (’) in UI text. Comments say what something is for, as the existing ones do.
- Match the surrounding code; no new dependencies without a good reason.
- `IDEAS.md` keeps feature ideas and parked follow-ups.
