#!/bin/sh
# Build, render every sound offline, measure: all.sh <folder for the WAV files> [--fit [name ...]]
# --fit also rewrites src/levels.json so that each new sound is about as loud as today's; run it again until it settles.
set -e
here=$(cd "$(dirname "$0")/.." && pwd); port=${PORT:-20271}
(cd "$here/../.." && pnpm exec vite build -c tools/sound-preview/vite.config.ts --logLevel error)
node "$here/scripts/serve.mjs" "$port" & server=$!
trap 'kill $server' EXIT
sleep 0.5
node "$here/scripts/render.mjs" "http://127.0.0.1:$port/render.html" "$1"
wav=$1; shift
python3 "$here/scripts/measure.py" "$wav" "$here/src" "$@"
