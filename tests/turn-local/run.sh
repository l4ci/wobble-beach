#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
base=${ROTA_PORT_BASE:-20100}
block=${ROTA_PORT_BLOCK:-100}
suffix=${ROTA_DB_SUFFIX:-_w2}
[[ $base =~ ^[0-9]+$ && $block =~ ^[0-9]+$ && $suffix =~ ^_[a-zA-Z0-9_]+$ ]] || { echo 'Invalid port allocation or database suffix.' >&2; exit 1; }
base=$((10#$base))
block=$((10#$block))
(( base >= 1024 && block >= 100 && base + block - 1 <= 65535 )) || { echo 'The fixture needs an allocated block of at least 100 ports.' >&2; exit 1; }
http_port=$((base + 1))
turn_port=$((base + 2))
relay_min=$((base + 10))
relay_max=$((base + 99))
out="$root/tests/visual/__out__/turn-local${suffix}"
mkdir -p "$out"
# Remove only this fixture's former snapshot locations, which TypeScript's tests/** include would discover.
for snapshot in "$out/source${suffix}" "$out/source_server${suffix}" "$out/source_client${suffix}"; do
  if [[ -d $snapshot ]]; then rm -r -- "$snapshot"; fi
done
snapshot_source() {
  local ref=$1 label=$2
  local snapshot="$out/node_modules/source_${label}${suffix}"
  if [[ -d $snapshot ]]; then rm -r -- "$snapshot"; fi
  mkdir -p "$snapshot"
  git archive "$ref" src packages/server/src packages/shared | tar -x -C "$snapshot"
  mkdir -p "$snapshot/tests"
  cp -R "$root/tests/turn-local" "$snapshot/tests/"
  ln -sfn "$root/node_modules" "$snapshot/node_modules"
  ln -sfn "$root/packages/server/node_modules" "$snapshot/packages/server/node_modules"
  printf '%s\n' "$snapshot"
}
server_ref=${TURN_SERVER_REF:-${TURN_SOURCE_REF:-}}
client_ref=${TURN_CLIENT_REF:-${TURN_SOURCE_REF:-}}
server_root=$root
client_root=$root
if [[ -n $server_ref ]]; then server_root=$(snapshot_source "$server_ref" server); fi
if [[ -n $client_ref ]]; then client_root=$(snapshot_source "$client_ref" client); fi
# Aliases come from each tree's own exports map, so a new export or an older snapshot ref needs no edit here.
server_aliases=()
while IFS= read -r line; do server_aliases+=("$line"); done < <(node "$root/tests/turn-local/aliases.mjs" "$server_root")
client_aliases=()
while IFS= read -r line; do client_aliases+=("$line"); done < <(node "$root/tests/turn-local/aliases.mjs" "$client_root")
pnpm -F @wobble/server exec esbuild "$server_root/tests/turn-local/${TURN_TEST_STUN:+stun-}runner.ts" "${server_aliases[@]}" --bundle --platform=node --format=cjs --target=node22 --define:import.meta.url=bundleUrl '--banner:js=const bundleUrl = require("node:url").pathToFileURL(__filename).href;' --external:fastify '--external:@fastify/*' --external:pg --external:nodemailer --external:@playwright/test --outfile="$out/runner.cjs"
pnpm -F @wobble/server exec esbuild "$client_root/tests/turn-local/browser.ts" "${client_aliases[@]}" --bundle --platform=browser --target=es2022 --outfile="$out/browser.js"

network="turn_local${suffix}"
turn="turn_relay${suffix}"
browser="turn_browser${suffix}"
cleanup() {
  docker logs "$turn" > "$out/coturn.log" 2>&1 || true
  docker rm -f -v "$browser" "$turn" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
# Refuse to reuse another run's resources; never remove containers we did not create.
for name in "$turn" "$browser"; do
  if docker container inspect "$name" >/dev/null 2>&1; then echo "Container already exists: $name" >&2; exit 1; fi
done
if docker network inspect "$network" >/dev/null 2>&1; then echo "Network already exists: $network" >&2; exit 1; fi
docker network create --internal --subnet 203.0.113.0/24 "$network" >/dev/null
trap cleanup EXIT INT TERM
secret=$(openssl rand -hex 32)
export TURN_TEST_SECRET=$secret
# Extract the canonical flags rather than maintaining a second security/quota configuration.
# The only replacement is the disposable listener/relay port allocation.
node --input-type=module - "$out/coturn-command.sh" "$turn_port" "$relay_min" "$relay_max" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
const compose = readFileSync('deploy/docker-compose.yml', 'utf8');
const section = compose.slice(compose.indexOf('  coturn:\n'), compose.indexOf('\n  db:\n'));
let command = section.slice(section.indexOf('        test -n')).split('\n').map(line => line.slice(8)).join('\n').replaceAll('$$', '$');
if (!command.includes('--user-quota=2 --total-quota=200 --max-bps=80000 --bps-capacity=16000000')) throw new Error('Unexpected compose quotas');
if (!command.includes('--listening-port=3478 --min-port=49160 --max-port=49999')) throw new Error('Unexpected compose ports');
command = command.replace('--listening-port=3478 --min-port=49160 --max-port=49999', `--listening-port=${process.argv[3]} --min-port=${process.argv[4]} --max-port=${process.argv[5]}`);
writeFileSync(process.argv[2], command);
NODE
docker run --detach --name "$turn" --network "$network" --ip 203.0.113.2 \
  --memory 256m --pids-limit 128 --cap-drop ALL --cap-add NET_BIND_SERVICE \
  --security-opt no-new-privileges:true --read-only --tmpfs /run/coturn:mode=1777 \
  --env TURN_SECRET="$secret" --env TURN_EXTERNAL_IP=203.0.113.2 \
  --mount "type=bind,src=$out/coturn-command.sh,dst=/fixture.sh,readonly" \
  --entrypoint /bin/sh \
  coturn/coturn:4.18.0-r0@sha256:bbefd3e1fdfdc0d58770fe01b581fd8b00d9f3a5580d00acb77cf719a6bc78e3 -ec '. /fixture.sh' >/dev/null
# Both the worktree and pnpm symlink targets live below the main repository root.
common_root=$(git rev-parse --path-format=absolute --git-common-dir)
common_root=${common_root%/.git}
mode=branch
# A client or server from before #2935 has no STUN address from the server, so the client brings a fixed one.
fixed_stun=0
if [[ -n $client_ref || -n $server_ref ]]; then fixed_stun=1; fi
if [[ -n ${TURN_TEST_STUN:-} ]]; then mode=stun; fi
if [[ ${TURN_TEST_BASELINE:-0} == 1 ]]; then mode=baseline; fi
if [[ ${TURN_TEST_DIRECT:-0} == 1 ]]; then
  mode=direct-current
  if [[ -n $client_ref ]]; then mode=direct-old-client; fi
  if [[ -n $server_ref ]]; then mode=direct-old-server; fi
fi
docker run --name "$browser" --network "$network" --ip 203.0.113.3 \
  --ipc=private --shm-size=256m --env TURN_TEST_SECRET \
  --env TURN_TEST_HTTP_PORT="$http_port" --env TURN_TEST_PORT="$turn_port" \
  --env TURN_TEST_PORT_BASE="$base" --env TURN_TEST_PORT_BLOCK="$block" \
  --env TURN_TEST_BASELINE="${TURN_TEST_BASELINE:-0}" \
  --env TURN_TEST_DIRECT="${TURN_TEST_DIRECT:-0}" \
  --env TURN_TEST_FIXED_STUN="$fixed_stun" \
  --env TURN_TEST_EXPECT_CREDENTIALS="${TURN_TEST_EXPECT_CREDENTIALS:-1}" \
  --env TURN_TEST_SERVER_REF="${server_ref:-worktree}" --env TURN_TEST_CLIENT_REF="${client_ref:-worktree}" \
  --env TURN_TEST_BROWSER_BUNDLE="$out/browser.js" \
  --env NODE_PATH="$root/packages/server/node_modules" \
  --mount "type=bind,src=$common_root,dst=$common_root,readonly" \
  --workdir "$root" \
  mcr.microsoft.com/playwright:v1.64.1-noble@sha256:2f05f8a734509a7b3f26a912639488ee08f58a7b292d14d62271bcff9038768f \
  node "$out/runner.cjs" 2>&1 | tee "$out/$mode.log"
