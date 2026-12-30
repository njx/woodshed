#!/bin/sh
# Builds the web app and puts it in the iPhone app, as `web` (run by Xcode on every build, so the app
# never has an old copy).
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH" # (Xcode doesn't have the shell's)
cd "$SRCROOT/.."
command -v npm >/dev/null || { echo "error: npm isn’t installed (brew install node)"; exit 1; }
[ -d node_modules ] || { echo "error: run npm ci in the woodshed folder first"; exit 1; }
npm run build
web="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/web"
mkdir -p "$web"
# (Not the service worker: with its files in the bundle, the app is offline already.)
rsync -a --delete --exclude sw.js dist/ "$web/"
