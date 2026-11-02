# Wobble Beach

Beach-Volleyball im Browser. Läuft als TypeScript/Vite-App. Entstanden aus einer Einzeldatei (`legacy/Wobble Beach.html`), die als Referenz für den visuellen Test erhalten bleibt.

Dieses Repo ist die Quelle für **[wobble-beach.fun](https://wobble-beach.fun)**. Gebaut wird es mit [rota](https://github.com/l4ci/rota): Backlog, Planung und Umsetzung laufen über rota-Skills und parallele Worker, der Zustand liegt in `.rota/`.

Im Einzelspiel lassen sich unter „Eingabe“ mehrere Steuerungen gleichzeitig aktivieren. Neue Profile starten am Desktop mit Maus, WASD, Pfeiltasten und Gamepad, auf Mobilgeräten mit Touch. Touch und Neigung wechseln sich ab; mindestens eine Eingabe bleibt aktiv. Die Auswahl gilt auf diesem Gerät je lokalem Profil (für Gäste separat), bleibt nach dem Neuladen erhalten und wird nicht per Cloud-Sync übertragen.

Spielen zwei Personen am selben Gerät, verwendet jede genau eine Eingabe. Zunächst wird jeweils die erste aktive Eingabe aus der persönlichen Auswahl übernommen. Bei einer Kollision wählen die Spieler selbst eine andere Zuordnung, bevor das Match startet. Zwei Touch-Hälften können gemeinsam verwendet werden; zwei Gamepad-Zuordnungen benötigen zwei angeschlossene Controller. Die Mehrfachauswahl fürs Einzelspiel bleibt dabei erhalten.

Auf Geräten mit Neigungssteuerung lässt sich die Neigungssensibilität bei der Eingabeauswahl von 1 bis 10 einstellen. Höhere Werte reagieren auf weniger Kippen; Standard 5 erhält das bisherige Spielgefühl. Die Wahl gilt für alle lokalen Profile auf diesem Gerät, bleibt nach dem Neuladen erhalten und wirkt auch nach einer Änderung über Pause → Einstellungen.

## Befehle

```
pnpm dev          # Vite Dev-Server
pnpm build        # Produktions-Build nach dist/
pnpm test         # Vitest (Unit-Tests)
pnpm test:visual  # Playwright: 23 Pixel-Szenarien (Legacy oder Referenzbilder) + Smoke-Spec
pnpm test:visual:refs  # Referenzbilder neu erzeugen (eigener Commit)
pnpm typecheck    # tsc --noEmit
pnpm check        # typecheck + test + build
pnpm gen:golden   # Golden-Fixtures neu erzeugen
```

## Ordnerstruktur

```
index.html                 <head>, <canvas>, Mount-Punkte, <script type="module">
src/main.ts                Einstiegspunkt, ruft app/ auf
src/config/                Konstanten, Schwierigkeit, Regeln
src/data/                  Farben, Namen, Sprüche, Länder, Erfolge
src/sim/                   deterministische Simulation (Blob, Ball, Kollision, Regeln, Match, Bot)
src/storage/               SaveRepository, localStorage, Memory, Codecs (Migration und Normalisierung liegen in `*-codec.ts`, es gibt kein eigenes Migrationsmodul)
src/tournament/            Turniermodell, Bracket, Records
src/profile/               Profilmodell, Erfolge, Statistik
src/audio/                 AudioContext, SFX
src/fx/                    Partikel, Konfetti, Wolken, Gimmicks
src/render/                Canvas-Rendering (View, Hintergrund, Netz, Blob, Ball, HUD, Text)
src/input/                 Tastatur, Zeiger, Touch-Sticks, Geräte
src/ui/                    Router, Tastaturnavigation, Komponenten, Screens
src/game/                  App-Zustand, Session, Loop, Effekt-Brücke
src/app/                   Verdrahtung und Bootstrap
src/styles/                CSS, aus dem Original geschnitten
tests/unit/                Vitest: Sim, Regeln, Bot, Storage, UI, Architektur
tests/visual/              Playwright: Pixel-Vergleich legacy vs. build, Smoke-Spec
tests/fixtures/            Golden-Fixtures und Skripte zu ihrer Erzeugung
legacy/                    Originaldatei (eingefroren, Referenz)
```

## Deploy

Client, API und Postgres per Docker Compose, Edge-Modus: 80/443 und TLS gehören einem Edge-Caddy auf dem Host. `web` (Caddy) serviert `dist/` als Klartext-HTTP und publiziert nur `127.0.0.1:${WEB_PORT:-8092}`, `api` (Fastify samt Signaling, `packages/server`) nur `127.0.0.1:${API_PORT:-8093}`, `db` (Postgres 16) gar nichts. Der Edge-Caddy leitet `/api/*` ohne Präfix an den API-Port und alles andere an den Web-Port; `api` läuft mit `TRUST_PROXY=1`, damit es die Client-IP aus dem Proxy-Header liest. Der Client sichert Profile, Statistik und Streaks nur in die Cloud, wenn er mit `VITE_API_ORIGIN` gebaut wurde (Compose setzt `/api`, Build-Argument `API_ORIGIN`). Migrationen laufen beim Start von `api`. Prüfen: `curl -X POST https://<domain>/api/devices` antwortet mit 201.

Voraussetzungen auf dem VPS: Docker mit Compose-Plugin, `git`, ein Edge-Caddy auf 80/443, DNS-A/AAAA für Domain und `www` zeigt auf den VPS. Der Edge-Caddy importiert das Snippet aus `deploy/caddy/wobble-beach.fun.caddy` (Kopie nach `/etc/caddy/`, dort `import wobble-beach.fun.caddy` im `Caddyfile`, danach Caddy neu laden). Es leitet `/api/*` ohne Präfix direkt an `127.0.0.1:8093` (API und Signaling, damit stimmt auch die Client-IP) und alles andere an `127.0.0.1:8092`.

Ersteinrichtung:

```
git clone <repo-url> /srv/wobble-beach/repo && cd /srv/wobble-beach/repo
cp deploy/.env.example deploy/.env      # POSTGRES_PASSWORD eintragen, optional WEB_PORT und API_PORT ändern
docker compose -f deploy/docker-compose.yml up -d --build
curl -H "Host: wobble-beach.fun" http://127.0.0.1:8092/    # 200 mit index.html
curl -X POST http://127.0.0.1:8093/devices                 # 201: API läuft
```

Update:

```
git pull && docker compose -f deploy/docker-compose.yml up -d --build
```

Rollback per Tag: vor dem Update `git tag deploy-<datum>` setzen. Zurück mit `git checkout deploy-<datum>` und erneutem `docker compose -f deploy/docker-compose.yml up -d --build`. Vor dem nächsten Update mit `git checkout main` zurück auf den Branch wechseln, sonst scheitert `git pull` am losgelösten HEAD.

## Optionale Spielerkonten

Im Cloud-Build erscheint unter **Einstellungen → Konto** die Anmeldung per E-Mail-Link. Ohne Konto bleibt das Spiel spielbar. Ein Link wird erst durch den Bestätigungsknopf verbraucht; der Browser, der ihn bestätigt, erhält die Sitzung. Ein anderer Browser, der den Link angefordert hat, wird dadurch nicht angemeldet. Der Client entfernt das Token sofort aus der Adresszeile. Sitzungen liegen in einem HttpOnly-/Secure-/SameSite-Cookie; Browser und API müssen dieselbe öffentliche Origin verwenden.

Der SMTP-Adapter benötigt `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` und `SMTP_FROM` (siehe `deploy/.env.example`). Port 587 verwendet verpflichtendes STARTTLS, Port 465 implizites TLS; Zertifikatsprüfung bleibt aktiv. Ohne Mailkonfiguration bleiben Gastspiel und Geräte-Sicherung verfügbar, der Kontodienst meldet fehlende Verfügbarkeit. Geheimnisse gehören ausschließlich in die Deployment-Umgebung. Keine Token, Links oder Zugangsdaten in Betriebslogs kopieren.

Vor Aktivierung mit dem tatsächlichen Versanddienst Verbindung und Authentifizierung prüfen, danach eine kontrollierte Testmail an ein eigenes Postfach senden und den Link in einem zweiten Browser bestätigen. Eine erfolgreiche SMTP-Verbindungsprüfung allein beweist weder Absenderfreigabe noch Zustellung. Die Repository-Tests verwenden einen lokalen SMTP-Empfänger; produktiver Versand ist ohne reale Deployment-Konfiguration **nicht verifiziert**.

Konten speichern E-Mail-Adresse, interne Konto-ID, serverseitige Rolle sowie Token-/Sitzungsmetadaten. Spielprofile bleiben von der Kontoidentität getrennt. Der Betreiber muss den tatsächlich eingesetzten Maildienst und dessen Aufbewahrung sowie die eigene Infrastruktur-Backupregelung dokumentieren; das Repository legt keinen Dienst und keine externe Aufbewahrungsfrist fest. Abgelaufene Authentifizierungsdaten werden entsprechend ihrem technischen Lebenszyklus bereinigt. Keine erfundenen Fristen oder Zusagen zur sofortigen Löschung externer Logs.

Betriebsprüfungen im konfigurierten API-Container (keine Zugangsdaten auf der Kommandozeile):

```sh
docker compose -f deploy/docker-compose.yml exec api pnpm mail:check
docker compose -f deploy/docker-compose.yml exec api pnpm mail:check eigenes-postfach@example.org
docker compose -f deploy/docker-compose.yml exec api pnpm account:role <Konto-UUID> admin
# Rücknahme: derselbe Befehl mit player; Rollenänderungen widerrufen alle Sitzungen.
```

Reproduzierbare isolierte Prüfung (Port aus dem Workerblock verwenden):

```sh
docker run --rm -d --name wobble-accounts-pg-w2 \
  -e POSTGRES_USER=wobble_test -e POSTGRES_PASSWORD=wobble_test \
  -e POSTGRES_DB=wobble_test_w2 -p 127.0.0.1:20410:5432 postgres:16-alpine
docker exec wobble-accounts-pg-w2 pg_isready -U wobble_test -d wobble_test_w2
DATABASE_URL=postgres://wobble_test:wobble_test@127.0.0.1:20410/wobble_test_w2 \
  pnpm -F @wobble/server test:int
SMTP_TEST_PORT=20402 pnpm -F @wobble/server exec vitest run test/smtp.test.ts
pnpm build:cloud
PORT=20400 pnpm exec playwright test --config tests/accounts/playwright.config.ts
docker stop wobble-accounts-pg-w2
```

Diese Datenbank ist ausschließlich für Tests: Integrationstests löschen ihre Anwendungstabellen. Die Zugangsdaten oben sind wegwerfbare Testwerte. Erst nach erfolgreicher Bereitschaftsprüfung testen.

## Doku

- Design-Spec: [docs/superpowers/specs/2026-11-01-modular-refactor-design.md](docs/superpowers/specs/2026-11-01-modular-refactor-design.md)
- Plan: [docs/superpowers/plans/2026-11-01-modular-refactor.md](docs/superpowers/plans/2026-11-01-modular-refactor.md)
- Spielmechanik (generiert, `pnpm gen:docs`): [docs/mechanics/](docs/mechanics/)
- Architektur und Eigenheiten: [KNOWLEDGE.md](KNOWLEDGE.md)
- Offene Punkte: [GitHub-Issues](https://github.com/l4ci/wobble-beach/issues)
