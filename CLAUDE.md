@AGENTS.md

## Produktionsdomain und Eve

- Öffentliche Origin: `https://wobble-beach.gg`; `www.wobble-beach.gg` leitet auf Eve zur Hauptdomain um. Die alten `.fun`-Namen zeigen weiter auf Eve; das Edge-Snippet leitet sie auf die Hauptdomain um.
- SSH: `eve`. Deployment: `/srv/wobble-beach/repo/deploy/docker-compose.yml`, private Umgebung: `deploy/.env` (Modus 600). Die äußere `/srv/wobble-beach/compose.yaml` ist veraltet.
- Edge-Caddy: Container `edge-caddy`, Wobble-Snippet `/etc/caddy/wobble-beach.fun.caddy`; Vorlage im Repository unter demselben historischen Dateinamen. Der Host importiert ihn aus einem gemeinsam genutzten, von einem anderen Projekt verwalteten Caddyfile. Nur das Wobble-Snippet ändern, vollständige Konfiguration validieren und Caddy neu laden. Die Ausnahmen aus #1401 vom 2026-11-23 im gemeinsamen Caddyfile und in der Edge-Compose-Datei stehen in `docs/deploy.md`.
- Web/API bleiben auf Loopback `8092`/`8093`. `/api/*` wird ohne Präfix an die API geleitet; WebSocket-Upgrades laufen über denselben Proxy.
- `PUBLIC_ORIGIN=https://wobble-beach.gg`; Resend-Absender `Wobble Beach <login@wobble-beach.gg>`. Neue Versanddomains separat in Resend verifizieren; der Sending-Key muss die Domain erlauben. SMTP auf Eve: Port 587, verpflichtendes STARTTLS.
- Geheimnisse weder ausgeben noch committen; keine expandierte Compose-Konfiguration ausgeben. Umgebungsänderungen durch Neuerstellen des betroffenen Containers übernehmen.
- Der Domainwechsel migriert keine Browser-Speicher oder Cookies (vom Betreiber ausdrücklich so gewählt). PostgreSQL und Löschjournal bleiben erhalten; das vorhandene Löschjournal niemals neu initialisieren.
- Betriebsdetails und Prüfungen stehen in `docs/deploy.md`, `docs/accounts.md` und `docs/account-operations.md`.
