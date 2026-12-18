#!/bin/zsh -il
# Double-click on a Mac: installs what is missing the first time, then opens the app.
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node 22 or newer is needed. Get it at nodejs.org, then open this again."; exit 1; }
{
  echo "node $(node -v), npm $(npm -v), $(uname -m), macOS $(sw_vers -productVersion)"
  [ -d node_modules/electron ] || npm install --no-audit --no-fund
  npm start
} 2>&1 | tee start.log
