#!/bin/sh
# Builds the web app and puts it in the iPhone app, as `web` (run by Xcode on every build, so the app
# never has an old copy).
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" # (Xcode doesn't have the shell's)
cd "$SRCROOT/.."
command -v npm >/dev/null || { echo "error: npm isn’t installed (brew install node)"; exit 1; }
[ -d node_modules ] || { echo "error: run npm ci in the woodshed folder first"; exit 1; }
git merge-base --is-ancestor origin/main HEAD 2>/dev/null || echo "warning: this checkout doesn’t have everything on main (as last fetched), so the app will be older than the web app"
npm run build
web="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/web"
mkdir -p "$web"
# (Not the service worker: with its files in the bundle, the app is offline already.)
rsync -a --delete --exclude sw.js dist/ "$web/"
# Which build this is, and which version of the web app it's running (set in Updates.swift), shown in
# iOS's Settings → Apps → Woodshed.
commit=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
[ -z "$(git status --porcelain --untracked-files=no 2>/dev/null)" ] || commit="$commit, with changes"
settings="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/Settings.bundle"
mkdir -p "$settings"
cat > "$settings/Root.plist" <<END
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>PreferenceSpecifiers</key>
	<array>
		<dict>
			<key>Type</key><string>PSTitleValueSpecifier</string>
			<key>Title</key><string>Web app</string>
			<key>Key</key><string>web-version</string>
			<key>DefaultValue</key><string>As built</string>
		</dict>
		<dict>
			<key>Type</key><string>PSTitleValueSpecifier</string>
			<key>Title</key><string>Built</string>
			<key>Key</key><string>built-$(date +%s)</string>
			<key>DefaultValue</key><string>$(date '+%b %e, %Y') ($commit)</string>
		</dict>
	</array>
</dict>
</plist>
END
