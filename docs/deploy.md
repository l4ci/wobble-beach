# Deploy

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Client, API und Postgres per Docker Compose, Edge-Modus: 80/443 und TLS gehören einem Edge-Caddy auf dem Host. `web` (Caddy) serviert `dist/` als Klartext-HTTP und publiziert nur `127.0.0.1:${WEB_PORT:-8092}`, `api` (Fastify samt Signaling, `packages/server`) nur `127.0.0.1:${API_PORT:-8093}`, `db` (Postgres 16) gar nichts. Der Edge-Caddy leitet `/api/*` ohne Präfix an den API-Port und alles andere an den Web-Port; `api` läuft mit `TRUST_PROXY=1`, damit es die Client-IP aus dem Proxy-Header liest. Der Client sichert Profile, Statistik und Streaks nur in die Cloud, wenn er mit `VITE_API_ORIGIN` gebaut wurde (Compose setzt `/api`, Build-Argument `API_ORIGIN`). Migrationen laufen beim Start von `api`. Prüfen: `curl -X POST https://<domain>/api/devices` antwortet mit 201.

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

Nach dem Speichern neuer Ball-Ausrüstung darf die API nicht auf einen alten Spielstanddecoder zurückgerollt werden. Bei einem Präsentationsfehler nur die Darstellung zurücknehmen; der aktuelle Spielstanddecoder und die v2-Unterstützung in Client und API müssen erhalten bleiben. Alternativ ist eine koordinierte Datenwiederherstellung nötig. Ein altes API-Image könnte Besitz entfernen und verbrauchtes Gold wiederherstellen.

Für Updates ohne solchen Datenformatwechsel gilt der bisherige Rollback per Tag: vor dem Update `git tag deploy-<datum>` setzen. Zurück mit `git checkout deploy-<datum>` und erneutem `docker compose -f deploy/docker-compose.yml up -d --build`. Vor dem nächsten Update mit `git checkout main` zurück auf den Branch wechseln, sonst scheitert `git pull` am losgelösten HEAD.

## Link previews for room links

Social networks that scrape `https://wobble-beach.gg/de/?room=CODE` or `/en/?room=CODE` get a playful challenge that names the host. Old `/?room=CODE` links still work. The web container's Caddy (`deploy/Caddyfile`, matcher `@preview`) sends requests to `/`, `/de/` and `/en/` with a `room` query and a known crawler User-Agent to `GET /preview?room=CODE&path=/de/` (with the requested path). The API accepts only `/`, `/de/` or `/en/` for `og:url`; other values fall back to `/`. Everyone else gets the normal SPA. The edge Caddy needs no change.

- The host's name and UI language travel in the signaling `create` message and live only as long as the room. Unknown, expired, quick-match and nameless rooms get the generic challenge in English.
- Add a crawler to the User-Agent list in `@preview` when a network does not show the preview.
- Check locally: `curl -A facebookexternalhit/1.1 'http://127.0.0.1:8092/de/?room=CODE'` returns the preview HTML. The same URL with a browser User-Agent returns `index.html`.
- Roll out by recreating the `web` and `api` containers. Chat apps cache previews, so test with a fresh code or a debugger such as opengraph.xyz.


## Language entry documents

`pnpm build` and `pnpm build:cloud` generate a root entry plus real `de/index.html` and `en/index.html` documents. Each localized response contains its translated head before JavaScript runs, its own canonical URL and reciprocal `de`/`en` alternatives (`x-default` points to `/`). Room queries and screen fragments never enter the canonical URL. Translation metadata comes from the existing language tables through `src/config/language-meta.ts`.

Vite keeps `base: './'`: the root document also works under a hosting subpath such as `/dist/index.html`. Nested language entries refer to `../assets/` and parent icons. Caddy redirects `/de` and `/en` to their trailing-slash directories, preserving the query, and serves all entry documents with `Cache-Control: no-cache`. Hashed `/assets/*` retain immutable caching. Unknown server paths return 404; screen routes live in the fragment.

Run the production configuration smoke locally after building (use the ports allocated to your worker):

```sh
pnpm build
PORT=20200 SIGNAL_PORT=20201 node tests/deploy/language-entries.mjs
```

This starts an isolated native Caddy, or a disposable `caddy:2-alpine` Docker container, against the actual `deploy/Caddyfile` and `dist/`. It checks redirects, delivered localized HTML in a JavaScript-disabled browser, asset status/MIME, caching and language-aware crawler rewrites. Its local preview upstream is a routing probe; `pnpm -F @wobble/server test test/preview.test.ts` separately checks the API's real preview HTML and requested-path validation. The smoke removes its own container/process on exit. `LANGUAGE_DIST=dist-cloud` selects the cloud build. Optional `WEB_ROOT` and `API_UPSTREAM` Caddy environment variables support this local smoke; production defaults remain `/srv` and `api:3000`.
