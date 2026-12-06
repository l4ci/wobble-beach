<p align="center"><img src="docs/brand/logo.png" alt="Wobble Beach" width="373"></p>

# Wobble Beach

[![API Uptime](https://healthchecks.io/b/2/63da0e6e-aa79-4f83-851f-5a7648d79138.svg)](https://wobble-beach.gg)
[![Game Uptime](https://healthchecks.io/b/2/0087dbc6-b048-41c0-90fc-eb6799488726.svg)](https://wobble-beach.gg)
![Backup](https://healthchecks.io/b/2/a37be5a7-64b5-49db-973f-92e93cc5e297.svg)

Browser beach volleyball in TypeScript + Vite, grown from a single file (`legacy/Wobble Beach.html`) that stays as the visual-test reference.

Source of **[wobble-beach.gg](https://wobble-beach.gg)**, built with [rota](https://github.com/l4ci/rota): backlog, planning and implementation via rota skills and parallel workers, state in `.rota/`.

## Commands

```
pnpm dev          # Vite dev server
pnpm build        # production build to dist/
pnpm test         # Vitest (unit tests)
pnpm test:visual  # Playwright: 23 pixel scenarios (legacy or reference images) + smoke spec
pnpm test:visual:refs  # regenerate reference images (separate commit)
pnpm typecheck    # tsc --noEmit
pnpm check        # typecheck + test + build
pnpm gen:golden   # regenerate golden fixtures
pnpm asset:sheet <teil-id>  # compact contact sheet with quality check
```

## Contents

- [Docs and contributing](docs/README.md)
- [Menus and navigation](docs/menus.md)
- [Language URLs, screen routes and shared links](docs/navigation.md)
- [Local replays](docs/replays.md)
- [Controls and tilt](docs/controls.md)
- [Match and rules](docs/match.md)
- [Online flow and pauses](docs/online.md)
- [Cosmetics and beach decor](docs/cosmetics.md)
- [Optional player accounts](docs/accounts.md)
- [Daily and weekly quests](docs/quests.md)
- [Deploy](docs/deploy.md)
- [Account operations, mail and recovery](docs/account-operations.md)
- [Admin metrics](docs/admin.md)
- [Development and folder structure](docs/development.md)

## Licence

MIT, see [LICENSE](LICENSE). Fonts and other third-party material keep their licences: [docs/licences.md](docs/licences.md).

## Deploy

Eve setup and updates: [deploy guide](docs/deploy.md). Failed online connection attempts are single JSON lines with `event: "connect-failure"` in the API log:

```sh
docker compose -f deploy/docker-compose.yml logs --since 1h api | rg '"event":"connect-failure"'
```

Reports hold failure reason, role (`host`, `guest`, `quick`), duration (ms), reached ICE/gathering states, local and remote candidate types, build hash and coarse browser family. No addresses, room codes, account or device ids, or full user agent. Handshake failures leave the ICE fields empty: the already open link does not expose that history.

`POST /api/connect-failures` accepts at most 1024 bytes and ten reports per minute per API instance. The global quota stores no IP or device keys. The route answers the CORS preflight and allows any origin without credentials, so cross-origin reports arrive. Invalid reports are dropped; a failed send does not change the player's view. Unreported: successful connections, match stats, player aborts, in-match reconnects. Each failed automatic quick-pairing attempt may report separately.
