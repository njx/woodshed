# Woodshed’s iPhone app

The web app in a small app of its own, so iOS asks for the microphone once. It carries its own copy of
the web files, so it works offline, and fetches newer ones from the site by itself (below). Why it’s
like this, and what’s still to find out on a real phone: `../NATIVE.md`.

## Putting it on a phone

Needs a Mac with Node and an Xcode as new as the phone (Xcode 26 wouldn’t do for iOS 27), `npm ci` run
once in the folder above, and Developer Mode on (iPhone: Settings → Privacy & Security). Build from an
up-to-date `main`: an app older than the data won’t open it.

1. Open `Woodshed.xcodeproj`. Under Woodshed → Signing & Capabilities, pick your team.
2. Picking it writes your team’s id into the project file, and this repository is public. Before
   committing, move that `DEVELOPMENT_TEAM = …;` out of `project.pbxproj` and into a file here called
   `Local.xcconfig` (which git ignores), as `DEVELOPMENT_TEAM = …`. It’s used from there from then on.
3. Connect the phone, choose it at the top of the window, and press Run. With a free account, the first
   time, the phone also wants you to trust it: Settings → General → VPN & Device Management.

To update the app itself (a change in this folder), do step 3 again: it goes over the old one, and the data
stays. The phone’s Settings → Apps → Woodshed says which build it has, and which version of the web app. The app stops opening when its signing runs out, until it’s run from
Xcode again: after 7 days with a free Apple account, up to a year with a paid one.

**What would lose the data:** deleting the app, or changing to another team (going from a free account to
a paid one can), as iOS won’t put that over the old one. Export with recordings first.

## New versions of the web app

What’s deployed from `main` reaches the app without a rebuild. Each time it comes to the front, it looks at
the site’s `release.json` (every file, with its checksum: `../scripts/release.js`). If that’s newer than what
it has, it fetches what’s changed, and checks it. Then it’s as in the Home Screen app: it reloads if nothing’s
going on, or offers to. Otherwise it’s used the next time the app’s opened.

- One that doesn’t start (in 20 seconds, or two goes) is given up, and the last one that did is used. If it had
  already upgraded the data, though, the older one can’t open that, and says so: the data’s safe, and it’s
  put right by the next version deployed.
- Newer means built later. An app built here from a branch keeps its own version until the next deploy, which
  replaces it, with or without what was on the branch.
- The site’s address is in `Woodshed/Updates.swift`. To move the site, change it and install the app again
  (or leave a redirect); the data isn’t affected.
- Whoever can deploy the site can change what the app does, as with the web app.
- `./test-updates.sh` tests all this in a Simulator (about two minutes). CI doesn’t run it.

## Moving your practice over

The app starts empty, and doesn’t share anything with the Home Screen one.

1. In the Home Screen app: Settings → Export with recordings (or Export backup, if there are none), and
   save it to Files.
2. In this one: Settings → Import backup.
3. Set up again what isn’t in a backup: the Anthropic and Google keys, and the voice. A Google key for
   the voices can’t be one that’s limited to a website: make another, limited to Cloud Text-to-Speech only.

These start again too: the assistant’s chat and its spending so far, and the count of characters Google
has read this month (so go easy for the rest of it, if you were near the free amount).

Then use only this one (they don’t sync), and keep the other until you’re sure.

## How it’s made

- `Woodshed/BundledFiles.swift` gives the page its files, at `woodshed://app/`. **Never change that
  address, or the bundle id:** the practice data belongs to them, and would look lost.
- `Woodshed/Updates.swift` fetches newer versions, and picks the one to use.
- `Woodshed/WebViewController.swift` is the web view, and what a page needs its app to do: the mic,
  dialogs, links to other apps, saving files.
- `build-web.sh` runs on every build: `npm run build`, then copies `dist/` in, and notes which build it is.
- Run installs a Release build, which can’t be looked into from outside. To look into the page with Safari on
  the Mac (Develop menu), change Run to Debug for a while: Product → Scheme → Edit Scheme. That shows
  everything on it, the keys too.
