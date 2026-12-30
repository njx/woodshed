# Woodshed’s iPhone app

The web app in a small app of its own, so iOS asks for the microphone once. It carries its own copy of
the web files, so it works offline; a change to the web app reaches it when it’s built again. Why it’s
like this, and what’s still to find out on a real phone: `../NATIVE.md`.

## Putting it on a phone

Needs a Mac with Node and an Xcode as new as the phone (Xcode 26 can’t install on an iOS 27 one we tried), `npm ci` run once in the folder above, and Developer Mode on (iPhone:
Settings → Privacy & Security).

1. Open `Woodshed.xcodeproj`. Under Woodshed → Signing & Capabilities, pick your team.
2. Picking it writes your team’s id into the project file, and this repository is public. Before
   committing, move that `DEVELOPMENT_TEAM = …;` out of `project.pbxproj` and into a file here called
   `Local.xcconfig` (which git ignores), as `DEVELOPMENT_TEAM = …`. It’s used from there from then on.
3. Connect the phone, choose it at the top of the window, and press Run. With a free account, the first
   time, the phone also wants you to trust it: Settings → General → VPN & Device Management.

With a free Apple account the app stops opening after 7 days, until it’s run from Xcode again. The data
stays: install over the old one, **don’t delete the app**, as that deletes its data.

## Moving your practice over

The app starts empty, and doesn’t share anything with the Home Screen one.

1. In the Home Screen app: Settings → Export backup, and save it to Files.
2. In this one: Settings → Import backup.
3. Set up again what a backup leaves out: the Anthropic and Google keys, and the mic you record with.
4. **Recordings aren’t in a backup.** Save the ones you want from their diary notes, before the switch.

Then use only this one (they don’t sync), and keep the other until you’re sure.

## How it’s made

- `Woodshed/BundledFiles.swift` gives the page its files, at `woodshed://app/`. **Never change that
  address, or the bundle id:** the practice data belongs to them, and would look lost.
- `Woodshed/WebViewController.swift` is the web view, and what a page needs its app to do: the mic,
  dialogs, links to other apps, saving files.
- `build-web.sh` runs on every build: `npm run build`, then copies `dist/` in.
- A build run from Xcode can be looked into with Safari on the Mac (Develop menu).
