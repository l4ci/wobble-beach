# Deploy

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Client, API und Postgres per Docker Compose, Edge-Modus: 80/443 und TLS gehören einem Edge-Caddy auf dem Host. `web` (Caddy) serviert `dist/` als Klartext-HTTP und publiziert nur `127.0.0.1:${WEB_PORT:-8092}`, `api` (Fastify samt Signaling, `packages/server`) nur `127.0.0.1:${API_PORT:-8093}`, `db` (Postgres 16) gar nichts. Der Edge-Caddy leitet `/api/*` ohne Präfix an den API-Port und alles andere an den Web-Port; `api` läuft mit `TRUST_PROXY=loopback,uniquelocal` (Liste von Proxy-Adressen, CIDRs oder den Namen `loopback`, `linklocal`, `uniquelocal`; `1` und `true` lehnt der Start ab): `req.ip` ist der nächste `X-Forwarded-For`-Eintrag, der nicht zu diesen Netzen gehört, ein vom Client gefälschter Header zählt nicht. Per-IP-Budgets schlüsseln IPv6 auf das /64. Der Client sichert Profile, Statistik und Streaks nur in die Cloud, wenn er mit `VITE_API_ORIGIN` gebaut wurde (Compose setzt `/api`, Build-Argument `API_ORIGIN`). Migrationen laufen beim Start von `api`. Prüfen: `curl -X POST https://<domain>/api/devices` antwortet mit 201.

Voraussetzungen auf dem VPS: Docker mit Compose-Plugin, `git`, ein Edge-Caddy auf 80/443, DNS für `wobble-beach.gg` und `www.wobble-beach.gg` zeigt auf den VPS (Eve: IPv4 `46.62.212.243`; AAAA nur mit erreichbarer IPv6-Adresse). Der Edge-Caddy importiert das Snippet aus `deploy/caddy/wobble-beach.fun.caddy` (Kopie nach `/etc/caddy/`, dort `import wobble-beach.fun.caddy` im `Caddyfile`, danach Caddy neu laden). Es leitet `/api/*` ohne Präfix direkt an `127.0.0.1:8093` (API und Signaling, damit stimmt auch die Client-IP) und alles andere an `127.0.0.1:8092`.

Die öffentliche Origin ist `https://wobble-beach.gg`. `www.wobble-beach.gg` leitet auf Eve dauerhaft auf diese Adresse weiter; Pfad und Query bleiben erhalten. Die Weiterleitung der alten `.fun`-Domain wird separat bei Hover verwaltet, nicht auf Eve. Der historische Snippet-Dateiname bleibt bestehen, weil Eves gemeinsam genutztes Caddyfile ihn importiert. Änderungen nur im Wobble-Snippet vornehmen, die vollständige Caddy-Konfiguration validieren und anschließend `edge-caddy` neu laden.

`PUBLIC_ORIGIN=https://wobble-beach.gg` und `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"` müssen in `deploy/.env` gesetzt sein. Resend benötigt eine eigene Verifikation der neuen Domain und einen Sending-Key, der sie freigibt. Nach einer Änderung der Umgebung den API-Container mit `docker compose -f deploy/docker-compose.yml up -d --no-deps api` neu erstellen; ein bloßer Neustart übernimmt keine neuen Variablen. Browser-Speicher und Cookies bleiben an ihre jeweilige Domain gebunden; beim Wechsel von `.fun` werden sie nicht migriert.

Ersteinrichtung:

```
git clone <repo-url> /srv/wobble-beach/repo && cd /srv/wobble-beach/repo
cp deploy/.env.example deploy/.env      # POSTGRES_PASSWORD eintragen, optional WEB_PORT und API_PORT ändern
docker compose -f deploy/docker-compose.yml up -d --build
curl -H "Host: wobble-beach.gg" http://127.0.0.1:8092/    # 200 mit index.html
curl -X POST http://127.0.0.1:8093/devices                 # 201: API läuft
```

Update mit dem Ball-Spielstand-Upgrade:

```
git pull
docker compose -f deploy/docker-compose.yml build api web
docker compose -f deploy/docker-compose.yml up -d --no-deps api
# Erst nach Bereitschaft der v2-Spielstandrouten den neuen Client bereitstellen.
docker compose -f deploy/docker-compose.yml up -d --no-deps web
```

Die API mit v2-Spielstandunterstützung muss vor dem neuen Client laufen. Ältere Clients erhalten danach an den bisherigen Spielstandrouten `426 save-upgrade-required` und müssen neu laden; ihre lokalen Kopien bleiben erhalten. Sign-in, Geräteregistrierung und Signaling behalten ihre bisherigen Routen. Ein neuer Client an einem alten Server bekommt für v2 `404` und hält Änderungen lokal zurück.

Für die Farb-Kosmetik gilt dieselbe Reihenfolge: Der API-Container muss vor dem Web-Container neu gebaut und gestartet werden. Der neue Client spricht `/v3/sync` und `/v3/account/saves`; die `v2`-Spielstandrouten antworten alten Clients mit `426 save-upgrade-required`, ohne gespeicherte Dokumente oder Revisionen zu ändern. Ein neuer Client an einem alten Server bekommt `404`, hält Änderungen lokal zurück und fällt nicht auf `/v2` zurück.

Nach dem Speichern neuer Ball-Ausrüstung darf die API nicht auf einen alten Spielstanddecoder zurückgerollt werden. Bei einem Präsentationsfehler nur die Darstellung zurücknehmen; der aktuelle Spielstanddecoder und die v2-Unterstützung in Client und API müssen erhalten bleiben. Alternativ ist eine koordinierte Datenwiederherstellung nötig. Ein altes API-Image könnte Besitz entfernen und verbrauchtes Gold wiederherstellen.

Für Updates ohne solchen Datenformatwechsel gilt der bisherige Rollback per Tag: vor dem Update `git tag deploy-<datum>` setzen. Zurück mit `git checkout deploy-<datum>` und erneutem `docker compose -f deploy/docker-compose.yml up -d --build`. Vor dem nächsten Update mit `git checkout main` zurück auf den Branch wechseln, sonst scheitert `git pull` am losgelösten HEAD.

## Content-Security-Policy (report-only)

`deploy/Caddyfile` (web) and the edge snippet send `Content-Security-Policy-Report-Only`. It blocks nothing; violations show only in the browser console. Enforcing is a follow-up.

What the page needs, and what must change before enforcing:

- Scripts: only the bundled module `/assets/*.js`. No inline script, no `eval`. `script-src 'self'` is already enforceable.
- Styles: `style="..."` attributes in screen templates (about 34 in `src/ui/screens/*.ts`, plus inline SVG fills in `main-menu.ts`). This needs `style-src 'unsafe-inline'`. To drop it, move the attributes into CSS classes or custom properties set through CSSOM.
- Google Fonts: `index.html` loads `fonts.googleapis.com` (CSS) and `fonts.gstatic.com` (fonts). Self-host the fonts to drop both origins.
- Images: ball thumbnails are `canvas.toDataURL()` in `<img src>` (`render/ball-styles.ts`), so `img-src data:`.
- Network: `connect-src 'self' wss://wobble-beach.gg` covers `/api/*` and the signaling WebSocket. WebRTC STUN/TURN is not governed by CSP.
- Not governed: the JSON export is a `blob:` download link; credit links are plain navigation.

Edit the value in both files together; `tests/unit/deploy/csp-report-only.test.ts` fails if they differ.

## Link previews for room links

Social networks that scrape `https://wobble-beach.gg/de/?room=CODE` or `/en/?room=CODE` get a playful challenge that names the host. Old `/?room=CODE` links still work. The web container's Caddy (`deploy/Caddyfile`, matcher `@preview`) sends requests to `/`, `/de/` and `/en/` with a `room` query and a known crawler User-Agent to `GET /preview?room=CODE&path=/de/` (with the requested path). The API accepts only `/`, `/de/` or `/en/` for `og:url`; other values fall back to `/`. Everyone else gets the normal SPA. The edge Caddy needs no change. Client IP on this hop: edge Caddy -> web Caddy -> API. The web Caddy's global `servers { trusted_proxies static private_ranges }` makes it keep the edge's `X-Forwarded-For` (and append the edge address) instead of replacing it with the edge address, so the API's per-IP `/preview` budget (`previewPerMinutePerIp`) sees the real crawler IP. Without it every crawler shares one bucket and anyone can exhaust it. The API must trust both private hops: `TRUST_PROXY=loopback,uniquelocal` (the list form from #718). With the old `TRUST_PROXY=1` the API would read the edge address as the client, so switch to the list before or together with this change. `tests/deploy/language-entries.mjs` asserts the header reaches the upstream.

- The host's name and UI language travel in the signaling `create` message and live only as long as the room. Unknown, expired, quick-match and nameless rooms get the generic challenge in English.
- Add a crawler to the User-Agent list in `@preview` when a network does not show the preview.
- Check locally: `curl -A facebookexternalhit/1.1 'http://127.0.0.1:8092/de/?room=CODE'` returns the preview HTML. The same URL with a browser User-Agent returns `index.html`.
- Roll out by recreating the `web` and `api` containers. Chat apps cache previews, so test with a fresh code or a debugger such as opengraph.xyz.


## Quick-match limits

The API bounds the quick-match queue (`packages/server/src/config.ts`, env overrides in `deploy/.env`):

- `SIGNAL_QUICK_KEYS` (default 64): distinct build ids that may wait at once. Beyond it a new listing gets `queue-full`.
- `SIGNAL_QUICK_PER_IP` (default 2): listings one client address may hold at once. A third gets `queue-full`. Joining a listing does not count. The address is the one the API sees (`X-Forwarded-For` from the edge Caddy).
- The `quick` message accepts only a build id of 12 lowercase hex characters (the client's `buildId`). Anything else gets `bad-request`.

Trade-off: players behind one shared address (CGNAT, office, school) share the cap of 2 listings. The client does not retry on `queue-full`. Raise `SIGNAL_QUICK_PER_IP` if such networks report failed quick matches. Recreate the `api` container to apply it.

## Anonymous quotas

Anyone can register a device (`POST /devices`, 10 per hour per address), so the API bounds what unauthenticated clients can hold. Overrides go in `deploy/.env`; recreate the `api` container to apply them.

### Unused devices

- `MAX_DEVICES` (default 50000): devices in total. Beyond it registration answers 507.
- `UNUSED_DEVICE_DAYS` (default 30): a device that has no account and never stored a document (a tombstone counts as a document) is deleted this many days after it was created, so it stops counting against `MAX_DEVICES`. The API checks at start and then every hour. Devices with data or an account are never expired.

Trade-off: a player who registered but did not sync for 30 days gets 401 from the API on the next sync and a fresh device on the next page load. Nothing is lost, since the device held no data. Raise `UNUSED_DEVICE_DAYS` to be more lenient.

### Shared replays

A share (`POST /replays/share`) is at most 512 KiB, lives 30 days and costs a device 10 per hour. Devices are free, so two more ceilings apply:

- `MAX_SHARED_BYTES` (default 268435456, 256 MiB): bytes of all stored shares together. Expired rows not yet purged count, since they still use disk. Beyond it a share answers 507 `quota`; the hourly purge frees space.
- `SHARE_BYTES_PER_DAY_PER_IP` (default 16777216, 16 MiB): bytes one client address may share per 24 hours (a fixed window, kept in memory, cleared by an API restart). Beyond it a share answers 429 `share-quota`. IPv6 addresses count per /64, like the other per-address limits.

Trade-off: players behind one shared address share the 16 MiB. That is 32 shares of the maximum size, or hundreds of typical ones. Migration `010_shared_replay_bytes.sql` adds a `bytes` column to `shared_replays` and fills it for existing rows.

### Signaling sockets

- `SIGNAL_SOCKETS_PER_IP` (default 50): open `/signal` sockets one client address may hold. The next upgrade gets 429 until one closes. A normal player holds one socket. IPv6 addresses count per /64.
- Liveness: the API pings every `/signal` socket every 30 seconds. A socket that sends nothing and does not answer the next ping is terminated, and its room partner hears `peer-left`. Browsers answer pings on their own, so a quiet but connected socket stays open. A paired room is never closed by a timer while both ends answer, so a running match is not affected. The ping interval is a constant (`SIGNAL_PING_MS`).
- A socket in no room that sends nothing for 5 minutes (`SIGNAL_IDLE_MS`, the same time a one-member room lives) is closed with code 1000 `idle`.

Gap: two sockets that join one room and answer pings stay open without traffic. The per-address cap bounds this; it is not closed by a timer, because that would also cut a live match.

## Language entry documents

`pnpm build` and `pnpm build:cloud` generate a root entry plus real `de/index.html` and `en/index.html` documents. Each localized response contains its translated head before JavaScript runs, its own canonical URL and reciprocal `de`/`en` alternatives (`x-default` points to `/`). Room queries and screen fragments never enter the canonical URL. Translation metadata comes from the existing language tables through `src/config/language-meta.ts`.

Vite keeps `base: './'`: the root document also works under a hosting subpath such as `/dist/index.html`. Nested language entries refer to `../assets/` and parent icons. Caddy redirects `/de` and `/en` to their trailing-slash directories, preserving the query, and serves all entry documents with `Cache-Control: no-cache`. Hashed `/assets/*` retain immutable caching. The unhashed public files `/og-image.png`, `/favicon.svg`, `/favicon-32.png` and `/apple-touch-icon.png` get `Cache-Control: public, max-age=86400, must-revalidate` (one day, then revalidate via ETag). Changes to the Caddyfile need a rebuild of the `web` container. Unknown server paths return 404 with the static `404.html` (copied from `public/`, generated by `scripts/gen-not-found.mjs`; the web container's `handle_errors` block, language from the `/de/` or `/en/` prefix, else the browser). Responses from `/api/*` come from the API and are unchanged. An unknown screen route (`#/foo`) shows the in-game 404 screen (`m-notfound`) instead. Screen routes live in the fragment.

Run the production configuration smoke locally after building (use the ports allocated to your worker):

```sh
pnpm build
PORT=20200 SIGNAL_PORT=20201 node tests/deploy/language-entries.mjs
```

This starts an isolated native Caddy, or a disposable `caddy:2-alpine` Docker container, against the actual `deploy/Caddyfile` and `dist/`. It checks redirects, delivered localized HTML in a JavaScript-disabled browser, asset status/MIME, caching and language-aware crawler rewrites. Its local preview upstream is a routing probe; `pnpm -F @wobble/server test test/preview.test.ts` separately checks the API's real preview HTML and requested-path validation. The smoke removes its own container/process on exit. `LANGUAGE_DIST=dist-cloud` selects the cloud build. Optional `WEB_ROOT` and `API_UPSTREAM` Caddy environment variables support this local smoke; production defaults remain `/srv` and `api:3000`.

## TURN relay

Der optionale coturn-Service auf Eve ergänzt die direkten ICE-Pfade. Host- und srflx-Kandidaten behalten ihre normale Priorität; TURN ist der Fallback, wenn mDNS oder NAT-Hairpinning den direkten Weg verhindern. Signaling und Spielprotokoll bleiben gleich. Die folgenden Schritte führt der Maintainer nach dem Merge auf Eve aus.

1. In `deploy/.env` `TURN_EXTERNAL_IP` auf Eves öffentliche IPv4 setzen. Ein privates Shared Secret erzeugen und direkt in die Datei schreiben, ohne es auszugeben:

   ```sh
   umask 077
   printf '\nTURN_SECRET=%s\n' "$(openssl rand -hex 32)" >> deploy/.env
   chmod 600 deploy/.env
   ```

   Einen bestehenden `TURN_SECRET`-Eintrag vorher entfernen. Die API startet nicht, wenn `TURN_SECRET` gesetzt ist, aber kürzer als 32 Hex-Zeichen oder nicht hexadezimal (`openssl rand -hex 32` erfüllt das). API und coturn beziehen dasselbe Secret aus dieser Datei. Es gehört weder ins Repository noch in `VITE_`-Variablen oder einen Client-Build. `docker compose config` nie ohne `--quiet` oder `--services` weitergeben: die expandierte Konfiguration enthält Secrets.

2. In der Firewall **3478/UDP**, **3478/TCP** und **49160–49200/UDP** öffnen; coturn läuft im Host-Netz (`network_mode: host`) und bindet diese Ports direkt auf der in `TURN_EXTERNAL_IP` genannten öffentlichen IPv4; Docker veröffentlicht keine Ports. So bleibt die Peer-Adresse eines zweiten Relay-Teilnehmers auf demselben Server öffentlich und fällt nicht in die gesperrten privaten Bereiche. Damit kann ein Relay-Peer auch andere UDP-Dienste auf Eves öffentlicher IPv4 erreichen; dort lauscht außer coturn kein UDP-Dienst, und das muss so bleiben (`ss -lun` auf Eve prüfen). Caddy verarbeitet weiterhin nur HTTP/WebSocket auf 80/443. Das bestehende Repository-Snippet `deploy/caddy/wobble-beach.fun.caddy` leitet `/api/ice` bereits als `/ice` zur API; keine zusätzliche Caddy-Route und kein TURN-Proxy sind nötig. TURN über TLS/443 ist hier nicht eingerichtet.

3. Relay starten und die Konfiguration prüfen:

   ```sh
   docker compose -f deploy/docker-compose.yml --profile turn config --quiet
   docker compose -f deploy/docker-compose.yml --profile turn up -d coturn
   ```

   Das Secret steht nicht in der coturn-Kommandozeile (`ps`, `docker inspect` Config.Cmd). Der Entrypoint liest `TURN_SECRET` aus `deploy/.env`, schreibt `static-auth-secret=…` nach `/run/coturn/secret.conf` (tmpfs, umask 077) und startet `turnserver --config-file=/run/coturn/secret.conf`. Nach einem Secret-Wechsel `api` und `coturn` neu erstellen (`up -d --force-recreate`). Prüfen: `docker inspect` zeigt in `Config.Cmd` kein Secret.

   Der Service startet ohne `TURN_SECRET` oder `TURN_EXTERNAL_IP` nicht. Er erlaubt UDP-Relay-Endpunkte, auch wenn der Client über TCP/3478 ankommt. Private, lokale und Multicast-Peer-Adressen sind gesperrt, damit der öffentliche Relay keinen Zugang zum internen Netz eröffnet. Ein Eintrag `--denied-peer-ip=::` darf nicht dazukommen: coturn 4.18 sperrt damit jeden IPv4-Peer (#437). Pro Username sind 4 Allokationen, insgesamt 80 erlaubt; der UDP-Portbereich begrenzt die tatsächlich verfügbare Kapazität zusätzlich. `--max-bps=200000` bedeutet **200000 Bytes/s je Richtung** (1,6 Mbit/s), nicht 200 kbit/s. Siehe [coturn-Optionen](https://github.com/coturn/coturn/blob/master/README.turnserver).

4. In `deploy/.env` den Relay bewerben:

   ```dotenv
   TURN_URLS=turn:wobble-beach.gg:3478?transport=udp,turn:wobble-beach.gg:3478?transport=tcp
   ```

   Danach `api` mit `docker compose -f deploy/docker-compose.yml up -d --build --no-deps api` neu erstellen und den Client wie oben aktualisieren. `GET /api/ice` liefert STUN und eine TURN-Konfiguration mit zufälligem Username und abgeleitetem HMAC-SHA1-Passwort, gültig für **7200 Sekunden**. Die Route setzt `Cache-Control: no-store` und erlaubt **20 Abrufe je Minute und IP**. Der Client fragt vor jedem Verbindungsversuch neu an; bei HTTP-Fehlern, ungültiger Antwort oder nach **2000 ms** verwendet er die STUN-Liste. Erst danach startet die bestehende **15000-ms**-Verbindungsfrist (bei Quick Match ab dem Pairing).

5. **Von einem Rechner außerhalb Eves** eine frische Antwort von `https://wobble-beach.gg/api/ice` lokal lesen und deren kurzlebige `username`/`credential` für einen Reichweitentest mit installiertem coturn verwenden:

   ```sh
   turnutils_uclient -v -y -c -m 1 -n 10 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   # Zusätzlich den Client-zu-TURN-TCP-Pfad prüfen, mit frischen Zugangsdaten:
   turnutils_uclient -v -y -c -m 1 -n 10 -t -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   # Berechtigung für einen öffentlichen Peer (eigene öffentliche IPv4), wieder mit frischen Zugangsdaten:
   turnutils_uclient -v -c -m 1 -n 3 -e '<eigene-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   ```

   Für jeden Lauf neue Zugangsdaten von `/api/ice` holen und `-c -m 1` beibehalten: ein Username darf höchstens 4 Allokationen halten, mehr Testclients oder ein zweiter Lauf mit denselben Daten enden mit `error 486`. Allokationen, `channel bind` und der Datenaustausch zwischen den Testclients müssen erfolgreich sein; `error 403` bei `channel bind` zeigt eine gesperrte Peer-Adresse. Ein `docker compose exec coturn ...` auf Eve allein prüft die externe Firewall nicht. Anschließend das zuvor fehlgeschlagene Quick Match auf dem betroffenen LAN wiederholen: Spielstart vor der Frist und `[net] connected (quick), candidate pair: relay` bestätigen den Fallback. Auf einem funktionierenden direkten Netz weiterhin `host` oder `srflx` erwarten. Vor einer Verkürzung der TTL zusätzlich eine lange Relay-Session und Allokations-Refresh prüfen. Diese Live-Prüfungen erfolgen nach dem Deploy durch den Maintainer; sie werden vom lokalen Merge-Gate nicht abgedeckt.

Bei einem Fehler nennt die fünfte Konsolenzeile angebotene STUN-/TURN-Einträge, Quelle (`api` oder `fallback`) und gesammelte Relay-Kandidaten je Seite. `turn x1` mit `local 0` bedeutet: angeboten, aber lokal kein Relay-Kandidat gesammelt. `turn unavailable` zeigt STUN-only. Der anonyme `/connect-failures`-Bericht enthält eine kompakte, höchstens 64 Zeichen lange Entsprechung; URLs und Zugangsdaten werden nicht berichtet.

Rollback: `TURN_SECRET` und `TURN_URLS` in `deploy/.env` leeren, `api` neu erstellen und `docker compose -f deploy/docker-compose.yml --profile turn stop coturn` ausführen. Die API liefert dann nur STUN; der Client behält seine bisherigen direkten Verbindungen. Beim Rotieren des Shared Secrets laufende Relay-Matches auslaufen lassen: ihre alten Credentials können danach keine Allokation mehr erneuern.
