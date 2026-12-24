#!/bin/zsh
set -eu
cd "${0:A:h}"

# Finder can start Terminal without the Homebrew paths.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
if ! command -v node >/dev/null || ! command -v npm >/dev/null ||
   ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) < 24 ? 1 : 0)'; then
  print -u2 "Установите Node.js 24 и npm (https://nodejs.org/), затем откройте этот файл снова."
  exit 1
fi

exec node scripts/launch-local.mjs
