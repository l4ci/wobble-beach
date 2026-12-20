<p align="center"><img src="docs/brand/logo.png" alt="Wobble Beach" width="373"></p>

# Wobble Beach

[![API Uptime](https://healthchecks.io/b/2/63da0e6e-aa79-4f83-851f-5a7648d79138.svg)](https://wobble-beach.gg)
[![Game Uptime](https://healthchecks.io/b/2/0087dbc6-b048-41c0-90fc-eb6799488726.svg)](https://wobble-beach.gg)
![Backup](https://healthchecks.io/b/2/a37be5a7-64b5-49db-973f-92e93cc5e297.svg)

Browser beach volleyball in TypeScript + Vite: local two-player, online duels, tournaments and bots. It grew from a single file (`legacy/Wobble Beach.html`), which is frozen and now only sources golden fixtures.

Source of **[wobble-beach.gg](https://wobble-beach.gg)**, built with [rota](https://github.com/l4ci/rota): backlog, planning and implementation via rota skills and parallel workers, state in `.rota/`.

## Commands

```
pnpm install      # pnpm 11, Node 22
pnpm dev          # Vite dev server
pnpm build        # production build to dist/
pnpm check        # typecheck, lint, unit and server tests, build
pnpm gate         # full gate: check plus visual, engines and browser suites
```

All commands and the verification rules: [AGENTS.md](AGENTS.md).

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
- [Releases and news drafts](docs/release.md)
- [Account operations, mail and recovery](docs/account-operations.md)
- [Admin metrics](docs/admin.md)
- [Development and folder structure](docs/development.md)
- [Architecture and decisions](docs/architecture.md)
- [UI library](docs/ui-library.md)
- [Translation glossary](docs/i18n-glossary.md)
- [Online latency](docs/online-latency.md)
- [Frame pacing](docs/frame-pacing.md)
- [Stats sync and claim gold](docs/stats-sync.md)

## Licence

MIT, see [LICENSE](LICENSE). Fonts and other third-party material keep their licences: [docs/licences.md](docs/licences.md).

## Deploy

Eve setup, updates and monitoring: [deploy guide](docs/deploy.md).

## Security

Report vulnerabilities privately: [SECURITY.md](SECURITY.md).
