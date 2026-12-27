# Local TURN browser proof

Run through the issue proof lock from the w2 worktree:

```sh
rota proof record 1014 -- bash tests/turn-local/run.sh
```

Requires Docker, the pinned coturn and Playwright images (pull them before running if absent), pnpm dependencies, and an allocated port block of at least 100 ports. `ROTA_PORT_BASE` defaults to 20100, `ROTA_PORT_BLOCK` to 100, and `ROTA_DB_SUFFIX` to `_w2`. The suffix must begin with `_` and contain only letters, digits, or underscores. The fixture uses base+1 for HTTP/signaling, base+2 for TURN, and base+10 through base+99 for relay listeners. Chromium uses Playwright's debugging pipe. The fixture starts the real in-memory API/signaling server and two Chromium pages using the production `connectPeer` and signaling implementation. A test-only constructor forces relay ICE, with an empty initial ICE list. Both seats must receive exactly one credential from signaling, select a relay pair, and exchange a ping and pong over the real data channel.

The disposable Docker network is internal, with coturn at `203.0.113.2` and the API/browser at `203.0.113.3`. No ports are published. The canonical compose coturn command is extracted at runtime; only listener and relay ports change to the allocated local test block. Authentication, private-address denylist, quotas, and bandwidth limits remain the compose values. No production configuration or relay address is read. Cleanup removes both containers and the network on success or failure; coturn output remains in the ignored `tests/visual/__out__/turn-local_w2/coturn.log`.

To measure the previous server/client together, supply a Git reference and expect the previous absence of signaling-issued credentials:

```sh
rota proof record 1014 -- env TURN_SOURCE_REF=2c088d0e658fdbc7496696481429d77cb1e205fd TURN_TEST_BASELINE=1 bash tests/turn-local/run.sh
```

This baseline must report zero credentials for both seats and cannot establish the relay-only channel. It measures the same empty-base-ICE path as the new protocol; it does not measure the previous client's anonymous `/ice` credential flow. The default branch run must report one credential per seat, relay selection, and successful bidirectional delivery. This opt-in Docker proof is separate from the normal cross-engine suite.

Compatibility checks can select client and server sources independently. These use normal ICE policy with local STUN on the same coturn, require a selected host/STUN pair and real ping/pong delivery, and keep the same isolated network. Local STUN gives Chromium a route on the internal network, which deliberately has no default route. No external STUN is used. The old client ignores the current server's additional credential fields; the new client tolerates the old server's absence of them:

```sh
rota proof record 1014 -- env TURN_CLIENT_REF=2c088d0e658fdbc7496696481429d77cb1e205fd TURN_TEST_DIRECT=1 bash tests/turn-local/run.sh
rota proof record 1014 -- env TURN_SERVER_REF=2c088d0e658fdbc7496696481429d77cb1e205fd TURN_TEST_DIRECT=1 TURN_TEST_EXPECT_CREDENTIALS=0 bash tests/turn-local/run.sh
```

Result JSON is retained in `baseline.log`, `branch.log`, `direct-old-client.log`, or `direct-old-server.log` under the ignored output directory. Source snapshots live under its `node_modules` directory so TypeScript's test include does not discover old source versions. A direct check with the current server observes one credential per seat even though the selected connection uses host/STUN candidates.

To check quota normalization on the same pinned coturn without browsers:

```sh
rota proof record 1049 -- bash tests/turn-local/quota-normalization.sh
```

The fixture uses the assigned block's base for TURN and the remaining ports for relay listeners (a block of at least six ports), on a disposable internal Docker network. A first timestamp obtains two allocations, a renewed timestamp with the same quota suffix gets error 486, and a different suffix obtains two allocations. This verifies that changing the credential timestamp cannot accumulate extra allocation quota when the address suffix stays stable. Logs remain under the ignored `tests/visual/__out__/turn-quota${ROTA_DB_SUFFIX}` directory. It does not measure current production occupancy or test five-minute expiry.

## Direct connections through our STUN server

```sh
rota proof record 2935 -- env TURN_TEST_STUN=1 bash tests/turn-local/run.sh
```

`stun-runner.ts` pairs two Chromium pages through the same local coturn. The pages do not exchange their local addresses, so STUN has to carry each connection, and no case can use the relay. The cases are: address fixed in the client (before #2935) and named by the server, no free relay place, refused relay login, and a silent server. Two more cases replace coturn with a responder 23 ms and 46 ms away and compare the connection times.

An older client against the current server: `TURN_CLIENT_REF=v0.36.0 TURN_TEST_DIRECT=1`. It brings a fixed local STUN address in place of its own.
