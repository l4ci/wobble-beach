@AGENTS.md

## Production domain and Eve

- Public origin (`PUBLIC_ORIGIN`): `https://wobble-beach.gg`. The Eve edge snippet redirects `www.wobble-beach.gg` and the old `.fun` names (still pointing to Eve) to it.
- SSH: `eve`. Deployment: `/srv/wobble-beach/repo/deploy/docker-compose.yml`, private env: `deploy/.env` (mode 600). The outer `/srv/wobble-beach/compose.yaml` is obsolete.
- Edge Caddy: container `edge-caddy`, Wobble snippet `/etc/caddy/wobble-beach.fun.caddy`; same historic file name for the repo template. The host imports it from a shared Caddyfile owned by another project. Change only the Wobble snippet, validate the full config, reload Caddy. `docs/deploy.md` lists the #1401 exceptions (2026-11-23) in the shared Caddyfile and edge compose file.
- Web/API stay on loopback `8092`/`8093`. `/api/*` goes to the API, prefix stripped; WebSocket upgrades use the same proxy.
- Resend sender `Wobble Beach <login@wobble-beach.gg>`. Verify new sending domains separately in Resend; the sending key must allow it. SMTP on Eve: port 587, mandatory STARTTLS.
- Never print or commit secrets; never print expanded compose config. Apply env changes by recreating the affected container.
- The domain switch migrates no browser storage or cookies (operator's explicit choice). PostgreSQL and the deletion journal stay; never re-initialise the existing journal.
- Operations and checks: `docs/deploy.md`, `docs/accounts.md`, `docs/account-operations.md`.
