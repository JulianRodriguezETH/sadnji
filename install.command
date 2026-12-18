#!/bin/zsh -il
# Double-click on a Mac: makes sadnjiqnd.app, puts it in Applications and opens it.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node 22 or newer is needed. Get it at nodejs.org, then open this again."; exit 1; }
{
  echo "node $(node -v), $(uname -m), macOS $(sw_vers -productVersion)"
  [ -d node_modules/electron/dist ] && [ -d node_modules/electron-builder ] || npm install --no-audit --no-fund
  rm -rf release/mac release/mac-arm64
  npm run app || { echo "FAILED: the app could not be made."; exit 1; }
  made=$(echo release/mac*/sadnjiqnd.app); to=/Applications; [ -w $to ] || { to=~/Applications; mkdir -p $to; }
  npx asar list "$made/Contents/Resources/app.asar" | grep -qx /package.json && [ ! -f "$made/Contents/Resources/default_app.asar" ] || { echo "FAILED: the app is incomplete."; exit 1; }
  codesign --verify --deep --strict "$made" && echo "signature ok"
  osascript -e 'if application id "com.aeis.sadnjiqnd" is running then tell application id "com.aeis.sadnjiqnd" to quit' 2>/dev/null; sleep 1
  rm -rf "$to/sadnjiqnd.app"; ditto "$made" "$to/sadnjiqnd.app" && rm -rf "$made" && open "$to/sadnjiqnd.app" && echo "DONE: $to/sadnjiqnd.app"
} 2>&1 | tee install.log
