#!/bin/bash
# Tests the app's updates (Woodshed/Updates.swift) in a Simulator of its own, against a pretend site on
# this Mac: a newer version used, a bad download refused, one that doesn't start given up, files gone, and offline.
# About three minutes. Run it after changing anything about updates.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d); site="$work/site"; port=8794; app=io.github.njx.woodshed; server=; sim=
finish() {
  [ -z "$server" ] || kill "$server" 2>/dev/null || true
  [ -z "$sim" ] || { xcrun simctl shutdown "$sim"; xcrun simctl delete "$sim"; } >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap finish EXIT

echo "Building…"
xcodebuild -project Woodshed.xcodeproj -scheme Woodshed -configuration Debug -destination "generic/platform=iOS Simulator" \
  -derivedDataPath "${DERIVED_DATA:-$work/built}" build >"$work/build.log" 2>&1 || { grep error: "$work/build.log"; exit 1; }
built="${DERIVED_DATA:-$work/built}/Build/Products/Debug-iphonesimulator/Woodshed.app"
base=$(plutil -extract built raw "$built/web/release.json")

# publish <seconds newer than the app> <what to do to its files> [what to do after they're listed]
publish() {
  rm -rf "$site"; cp -R "$built/web" "$site"
  (cd "$site" && eval "$2")
  node --input-type=module -e "
    import { writeFileSync } from 'node:fs';
    import { releaseOf } from '$PWD/../scripts/release.js';
    writeFileSync('$site/release.json', JSON.stringify(releaseOf('$site', { built: $((base + $1)), commit: 'test$1' })));"
  (cd "$site" && eval "${3:-true}")
}
value() { plutil -extract "$1" raw "$data/Library/Preferences/$app.plist" 2>/dev/null || echo 0; }
# is <name> <value> <seconds to wait for it> <what it shows>
is() {
  for _ in $(seq "$3"); do [ "$(value "$1")" = "$2" ] && { echo "✓ $4"; return; }; sleep 1; done
  echo "✗ $4: $1 is $(value "$1"), not $2"; exit 1
}
open_app() {
  xcrun simctl terminate "$sim" $app >/dev/null 2>&1 || true
  SIMCTL_CHILD_UPDATE_SITE="http://localhost:$port/" xcrun simctl launch "$sim" $app >/dev/null
}
versions() { find "$data/Library/Application Support/web" -mindepth 1 -maxdepth 1 -exec basename {} \; | sort | xargs; }

sim=$(xcrun simctl create "Woodshed update test" "iPhone 17")
xcrun simctl boot "$sim"; xcrun simctl bootstatus "$sim" >/dev/null
xcrun simctl install "$sim" "$built"
data=$(xcrun simctl get_app_container "$sim" $app data)
mkdir "$site"; python3 -m http.server $port --bind 127.0.0.1 --directory "$work/site" >"$work/server.log" 2>&1 & server=$!

publish 100 "echo '<!-- new -->' >> index.html"
open_app
is update-good $((base + 100)) 25 "a newer version is fetched, loaded with nothing going on, and starts"
grep -q samples "$work/server.log" && { echo "✗ files that hadn’t changed were fetched again"; exit 1; }
echo "✓ only what had changed was fetched"

publish 200 "echo '<!-- newer -->' >> index.html" "echo x >> index.html"
open_app; sleep 8
is update-new 0 1 "one with a file that isn’t right is refused"
publish 210 "true" "sed -i '' 's|\"index.html\"|\"../index.html\":{\"sha256\":\"\",\"size\":0},\"index.html\"|' release.json"
open_app; sleep 5
is update-new 0 1 "one with a file outside its folder is refused"
[ "$(versions)" = "$((base + 100))" ] || { echo "✗ left behind: $(versions)"; exit 1; }

publish 300 "for f in assets/index-*.js; do echo 'throw 1' > \$f; done"
open_app
is update-bad $((base + 300)) 45 "one that doesn’t start is given up"
is update-good $((base + 100)) 1 "and the last good one is still there"
open_app; sleep 6
is update-new 0 1 "it isn’t fetched again"
case "$(value web-version)" in *test100*) echo "✓ and the last good one is running";; *) echo "✗ running $(value web-version)"; exit 1;; esac

publish 400 "echo '<!-- fixed -->' >> index.html"
open_app
is update-good $((base + 400)) 25 "the next one, fixed, is used"

# As on a phone restored from a backup: what it had fetched is remembered, but the files are gone.
xcrun simctl terminate "$sim" $app; rm -rf "$data/Library/Application Support/web"
open_app
for _ in $(seq 25); do [ "$(versions 2>/dev/null)" = "$((base + 400))" ] && break; sleep 1; done
[ "$(versions 2>/dev/null)" = "$((base + 400))" ] || { echo "✗ one whose files are gone wasn’t fetched again"; exit 1; }
echo "✓ one whose files are gone is fetched again"
sleep 5
case "$(value web-version)" in *test400*) echo "✓ and used";; *) echo "✗ running $(value web-version)"; exit 1;; esac
publish 450 "echo '<!-- waiting -->' >> index.html"
xcrun simctl terminate "$sim" $app
xcrun simctl spawn "$sim" defaults write "$data/Library/Preferences/$app" update-new -int $((base + 450))
is update-new $((base + 450)) 5 "(one is remembered as waiting, with no files)"
open_app
is update-good $((base + 450)) 25 "one that was waiting, and whose files are gone, too"
kill "$server"; server=
open_app; sleep 5
case "$(value web-version)" in *test450*) echo "✓ offline, it’s still used";; *) echo "✗ running $(value web-version)"; exit 1;; esac

# A newer app installed over it.
plutil -replace built -integer $((base + 500)) "$built/web/release.json"
xcrun simctl install "$sim" "$built"; data=$(xcrun simctl get_app_container "$sim" $app data)
open_app
is update-good 0 10 "a newer app installed uses its own"
[ -z "$(versions)" ] || { echo "✗ left behind: $(versions)"; exit 1; }
[ -z "${SHOT:-}" ] || xcrun simctl io "$sim" screenshot "$SHOT" >/dev/null 2>&1
echo "All passed"
