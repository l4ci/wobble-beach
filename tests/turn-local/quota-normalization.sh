#!/usr/bin/env bash
set -euo pipefail
: "${ROTA_PORT_BASE:?}" "${ROTA_DB_SUFFIX:?}" "${ROTA_PORT_BLOCK:?}"
[[ $ROTA_PORT_BASE =~ ^[0-9]+$ && $ROTA_PORT_BLOCK =~ ^[0-9]+$ && $ROTA_DB_SUFFIX =~ ^[a-zA-Z0-9_]+$ ]] || exit 1
(( ROTA_PORT_BLOCK >= 6 && ROTA_PORT_BASE + ROTA_PORT_BLOCK <= 65536 )) || exit 1
cd "$(dirname "$0")/../.."
image=coturn/coturn:4.18.0-r0@sha256:bbefd3e1fdfdc0d58770fe01b581fd8b00d9f3a5580d00acb77cf719a6bc78e3
network="turn_quota${ROTA_DB_SUFFIX}"
container="turn_quota${ROTA_DB_SUFFIX}"
out="$PWD/tests/visual/__out__/turn-quota${ROTA_DB_SUFFIX}"
mkdir -p "$out"
port=$ROTA_PORT_BASE
if docker container inspect "$container" >/dev/null 2>&1 || docker network inspect "$network" >/dev/null 2>&1; then
  echo "Quota fixture resources already exist; refusing to reuse them." >&2; exit 1
fi
docker network create --internal --subnet 198.18.3.0/24 "$network" >/dev/null
cleanup() { docker logs "$container" > "$out/server.log" 2>&1 || true; docker rm -f -v "$container" >/dev/null 2>&1 || true; docker network rm "$network" >/dev/null 2>&1 || true; }
trap cleanup EXIT
secret=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
docker run --detach --name "$container" --network "$network" --ip 198.18.3.2 --entrypoint turnserver "$image" --listening-ip=198.18.3.2 --relay-ip=198.18.3.2 --listening-port="$port" --min-port=$((ROTA_PORT_BASE + 1)) --max-port=$((ROTA_PORT_BASE + ROTA_PORT_BLOCK - 1)) --no-cli --no-tls --realm=fixture --use-auth-secret --static-auth-secret="$secret" --user-quota=2 --total-quota=200 --max-bps=80000 --bps-capacity=16000000 --log-file=stdout >/dev/null
start() {
  local label=$1 username=$2
  local password
  password=$(printf '%s' "$username" | openssl dgst -sha1 -hmac "$secret" -binary | openssl base64 -A)
  docker exec -d "$container" /bin/sh -c 'exec turnutils_uclient -v -h -u "$1" -w "$2" -p "$3" -e 198.51.100.5 -n 1 198.18.3.2 > "/tmp/$4.log" 2>&1' sh "$username" "$password" "$port" "$label"
}
waitfor() {
  local label=$1 pattern=$2 minimum=${3:-1}
  local count
  for i in $(seq 1 50); do
    if [[ $(docker inspect --format '{{.State.Running}}' "$container" 2>/dev/null) != true ]]; then
      docker logs "$container" >&2 || true
      return 1
    fi
    docker exec "$container" cat "/tmp/$label.log" > "$out/$label.log" 2>/dev/null || true
    count=$(rg -c "$pattern" "$out/$label.log" || true)
    if [[ ${count:-0} -ge $minimum ]]; then return; fi
    sleep 0.1
  done
  cat "$out/$label.log"
  docker logs "$container" >&2 || true
  return 1
}
expires=$(($(date +%s) + 300))
start first "$expires:stableaddress"
waitfor first 'Received relay addr' 2
start renewed "$((expires + 1)):stableaddress"
waitfor renewed 'error 486'
start other "$expires:otheraddress"
waitfor other 'Received relay addr' 2
first=$(rg -c 'Received relay addr' "$out/first.log")
other=$(rg -c 'Received relay addr' "$out/other.log")
test "$first" -eq 2
test "$other" -eq 2
! rg -q 'Received relay addr' "$out/renewed.log"
printf 'Pinned coturn: first identity %s allocations; renewed timestamp with same identity error486; other identity %s allocations.\n' "$first" "$other"
