<p align="center"><img src="docs/brand/logo.png" alt="Wobble Beach" width="373"></p>

# Wobble Beach

Beach-Volleyball im Browser. Läuft als TypeScript/Vite-App. Entstanden aus einer Einzeldatei (`legacy/Wobble Beach.html`), die als Referenz für den visuellen Test erhalten bleibt.

Dieses Repo ist die Quelle für **[wobble-beach.gg](https://wobble-beach.gg)**. Gebaut wird es mit [rota](https://github.com/l4ci/rota): Backlog, Planung und Umsetzung laufen über rota-Skills und parallele Worker, der Zustand liegt in `.rota/`.

Bei Bot gegen Bot bietet das Pausemenü „Spiel beenden“ (Englisch: „End game“). In laufenden Matches mit menschlichen Spielern heißt die Aktion „Aufgeben“ beziehungsweise „Give up“.

Im Einzelspiel lassen sich unter „Eingabe“ mehrere Steuerungen gleichzeitig aktivieren. Neue Profile starten am Desktop mit Maus, WASD, Pfeiltasten und Gamepad, auf Mobilgeräten mit Touch. Touch und Neigung wechseln sich ab; mindestens eine Eingabe bleibt aktiv. Die Auswahl gilt auf diesem Gerät je lokalem Profil (für Gäste separat), bleibt nach dem Neuladen erhalten und wird nicht per Cloud-Sync übertragen.

Im lokalen Zweispielermodus verwendet jede Person genau eine Eingabe. Eine gültige Aufteilung bleibt erhalten; kollidierende oder nicht verfügbare Startbelegungen werden automatisch aufgeteilt, soweit die vorhandenen Geräte das erlauben. Dabei ändern sich möglichst wenige Zuordnungen. Bei Gleichstand bleibt P1s Auswahl erhalten; Alternativen folgen der Reihenfolge Maus, WASD, Pfeiltasten, Gamepad, Touch. Belegte exklusive Eingaben sind für die andere Person deaktiviert. Die Mehrfachauswahl fürs Einzelspiel bleibt unverändert.

Zwei Touch-Hälften können gemeinsam verwendet werden; zwei Gamepad-Zuordnungen benötigen zwei angeschlossene Controller. Ein verbundener Controller bleibt seiner Person zugeordnet, wenn der andere ausfällt. Fehlt eine gewählte Eingabe, bleibt der Start gesperrt, bis das Gerät wieder verfügbar ist oder eine passende Alternative gewählt wird. Der Hinweis steht direkt bei den Eingabefeldern. Im Turnier werden Kollisionen weiterhin vor dem jeweiligen Match manuell aufgelöst.

Auf Geräten mit Neigungssteuerung lässt sich die Neigungssensibilität bei der Eingabeauswahl von 1 bis 10 einstellen. Höhere Werte reagieren auf weniger Kippen; Standard 5 erhält das bisherige Spielgefühl. Die Wahl gilt für alle lokalen Profile auf diesem Gerät, bleibt nach dem Neuladen erhalten und wirkt auch nach einer Änderung während einer Matchpause.

Unter dem Logo steht pro Seitenbesuch ein zufälliger Spruch. Beim Wechsel zwischen Menüs oder Einstellungen bleibt er erhalten; ein Sprachwechsel übersetzt dieselbe Zeile. Auch die Spielauswahl hat einen eigenen Untertitel.

„Neigung neu ausrichten“ steht ausschließlich in den Einstellungen, auch während eines Matches über das Zahnrad oben rechts: Der aktuelle Haltewinkel wird zur neutralen Mitte. Beschriftung, Erklärung und Bestätigung folgen der gewählten Sprache; ohne Sensorfreigabe ist die Aktion deaktiviert.

Ein Klick oder Tipp auf das Kreuzfahrtschiff lässt es auseinanderbrechen und sinken. Die Drachenschnur reißt an der berührten Stelle, der Drachen fliegt davon. Sandburgen fallen bei direkter Berührung oder einer Landung in der Nähe zusammen. Diese Dekoration verändert weder Spielphysik noch Punkte oder Belohnungen.

Bots tragen zufällige Namen und Outfits aus dem bestehenden Kosmetikkatalog. Setup und Spiel zeigen dieselbe Identität mit Roboterzeichen und übersetzter Schwierigkeit, etwa „🤖 Pixel Pirat (Schwer)“. Name und Outfit bleiben über Sätze, Pause und Sprachwechsel erhalten; ein neues Match oder der automatische Neustart bei Bots gegen Bots lost sie neu aus. Im Puristen-Modus erscheinen die Standardfiguren. Die Bot-Outfits verändern weder Besitz noch Spielstärke.

## Einstellungen

Das Zahnrad oben rechts öffnet die Einstellungen aus Hauptmenü, Spielauswahl, Match- und Turniervorbereitung, Spielplan und Online-Raum. Zurück oder Escape stellt dieselbe Ansicht wieder her; Entwürfe, Raum und Turnier bleiben erhalten. Während eines Matches öffnet es zuerst die normale Pause. Zurück führt in das Pausenmenü; erst „Fortsetzen“ setzt das Spiel fort. Online laufen Pausenfristen und das Pausenkonto während der Einstellungen weiter. Startet der Raum währenddessen, bleibt der Editor geöffnet und das neue Match wird regulär pausiert.

## Satzanzeige

Bei Matches über mehrere Sätze steht über den Punkten eine Raute für jeden möglichen Satz. Ein beendeter Satz füllt die nächste Raute in der Farbe des Gewinners. Die Zahl 1 oder 2 in der Raute gehört zur gleichen Zahl neben dem Spielernamen; dadurch bleibt die Zuordnung auch bei ähnlichen Farben eindeutig. Bei einem vorzeitigen Matchsieg bleiben ungespielte Rauten leer. Einzelne Sätze zeigen keine Rauten.

Screenreader erhalten den aktuellen Punktestand, die Satzbilanz und die Ergebnisse aller beendeten Sätze mit vollständigen Namen. Neue Satzsiege werden einmal angekündigt. Online zählt dafür ausschließlich der bestätigte Verlauf. Ein Rematch beginnt mit leeren Rauten.

## Online-Spielfluss

Online-Matches puffern lokale Eingaben für 2–4 Spielticks. Fehlen kurz gegnerische Eingaben, werden Ball und Figuren gemeinsam bis zu acht Ticks vorhergesagt; danach wartet das Spiel. Bei Normaltempo sind das rund 33–67 ms Eingabepuffer und höchstens 133 ms Vorlauf. Eine verspätete Eingabe kann Positionen und Ballkontakte sichtbar korrigieren. Punkte, Effekte und Ergebnisse stammen ausschließlich aus bestätigten Eingaben; das Endergebnis wartet zusätzlich auf den Prüfsummenvergleich.

Mit `?wbdebug=1` liefert `__wbDebug.online.netStats()` RTT, Schwankungen, bestätigten und dargestellten Fortschritt, Wartephasen, Korrekturen und lokale Frame-Abstände. Ein großer Frame-Abstand belegt einen lokalen Aussetzer; fehlende gegnerische Eingaben allein beweisen keine Netzwerkursache. Die Diagnose ändert den ausgehandelten Puffer während des Matches nicht.

## Online-Pausen

Für Code-Räume und Quick-Match gilt pro Spieler ein Pausenkonto von 30 Sekunden über alle Sätze. Menüpause und Fokusverlust zählen gleich. Nach dem ersten Punkt darf der aktive Gegner ein verbrauchtes Konto mit einer Niederlage für den Pausierenden beenden. Nach 60 Sekunden durchgehender bestätigter Pause endet das Match automatisch. Laufen beide Pausen gleichzeitig ab, bleibt es ungewertet.

Solange bestätigt noch kein Punkt gefallen ist, endet die Wartezeit nach 15 Sekunden ohne Wertung. Eine unklare Verbindungsunterbrechung belastet kein Pausenkonto und zählt für niemanden; bei unklarem Punktstand bleibt das Wiederverbindungsfenster vorsichtshalber 60 Sekunden offen. Ein gewerteter Pausenabbruch verändert nur Spiele, Siege und Niederlagen, ohne zusätzliche XP, Gold oder Erfolge. Nach rechtzeitiger Rückkehr wird das Match fortgesetzt. Ein Rematch ist bei bestehender Verbindung möglich, sonst führt die Endanzeige zu einem neuen Raum.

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
pnpm asset:sheet <teil-id>  # Kompakter Kontaktbogen mit Qualitätsprüfung
```

`pnpm asset:sheet <teil-id> --out docs/asset-sheets/<teil-id>.png` zeigt Verformungen, Gegenrichtung, Kopfformen und Farbvarianten im PR-Streifen. Darunter stehen Rahmen-, Spiegel-, Farb- und Gesichtsmesswerte. Rahmenverletzungen, Spiegelabweichung ab 3 %, Farbänderung bis 30 % und Ruhe-Gesichtsüberdeckung über 2 % enden nach dem PNG-Schreiben mit Exit 1. Extrem-Gesichtsüberdeckung und Körperkontakt sind Warnungen. Details und Ausnahmen stehen im [Cosmetic-Skill](.claude/skills/new-cosmetic/SKILL.md).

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

Update:

```
git pull && docker compose -f deploy/docker-compose.yml up -d --build
```

Rollback per Tag: vor dem Update `git tag deploy-<datum>` setzen. Zurück mit `git checkout deploy-<datum>` und erneutem `docker compose -f deploy/docker-compose.yml up -d --build`. Vor dem nächsten Update mit `git checkout main` zurück auf den Branch wechseln, sonst scheitert `git pull` am losgelösten HEAD.

## Optionale Spielerkonten

Im Cloud-Build erscheint unter **Einstellungen → Konto** die Anmeldung per E-Mail-Link. Ohne Konto bleibt das Spiel spielbar. Ein Link wird erst durch den Bestätigungsknopf verbraucht; der Browser, der ihn bestätigt, erhält die Sitzung. Ein anderer Browser, der den Link angefordert hat, wird dadurch nicht angemeldet. Der Client entfernt das Token sofort aus der Adresszeile. Sitzungen liegen in einem HttpOnly-/Secure-/SameSite-Cookie; Browser und API müssen dieselbe öffentliche Origin verwenden.

Der SMTP-Adapter benötigt `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` und `SMTP_FROM` (siehe `deploy/.env.example`). Port 587 verwendet verpflichtendes STARTTLS, Port 465 implizites TLS; Zertifikatsprüfung bleibt aktiv. Ohne Mailkonfiguration bleiben Gastspiel und Geräte-Sicherung verfügbar, der Kontodienst meldet fehlende Verfügbarkeit. Geheimnisse gehören ausschließlich in die Deployment-Umgebung. Keine Token, Links oder Zugangsdaten in Betriebslogs kopieren.

Beispiel für [Resend SMTP](https://resend.com/docs/send-with-smtp), nachdem die Domain verifiziert wurde: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=0`, `SMTP_USER=resend`, `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"`. Port 587 verwendet verpflichtendes STARTTLS mit Zertifikatsprüfung. Diese Verbindung wurde von Eve aus geprüft; Port 465 war dort nicht erreichbar. Als `SMTP_PASS` dient ein eigener API-Key mit **Sending access**, auf die verifizierte Domain beschränkt. Den Schlüssel ausschließlich in die Server-Umgebung eintragen, niemals ins Repository.

Auf Eve verwenden die laufenden Container `/srv/wobble-beach/repo/deploy/docker-compose.yml`; die ältere äußere `/srv/wobble-beach/compose.yaml` ist eine frühere reine Web-Konfiguration. Für Releases die Repository-Compose mit `/srv/wobble-beach/repo/deploy/.env` verwenden. Die Datei bleibt privat (Modus 600); keine expandierte Compose-Konfiguration mit Secrets ausgeben. Der API-Container erhält die SMTP-Variablen aus dieser Konfiguration. Eine erfolgreich angenommene Testmail bestätigt noch nicht den Eingang im Postfach; den vollständigen Anmeldeablauf nach dem Deployment separat prüfen.

Vor Aktivierung mit dem tatsächlichen Versanddienst Verbindung und Authentifizierung prüfen, danach eine kontrollierte Testmail an ein eigenes Postfach senden und den Link in einem zweiten Browser bestätigen. Eine erfolgreiche SMTP-Verbindungsprüfung allein beweist weder Absenderfreigabe noch Zustellung. Die Repository-Tests verwenden einen lokalen SMTP-Empfänger; produktiver Versand ist ohne reale Deployment-Konfiguration **nicht verifiziert**.

Konten speichern E-Mail-Adresse, interne Konto-ID, serverseitige Rolle sowie Token-/Sitzungsmetadaten. Spielprofile bleiben von der Kontoidentität getrennt. Der Betreiber muss den tatsächlich eingesetzten Maildienst und dessen Aufbewahrung sowie die eigene Infrastruktur-Backupregelung dokumentieren; das Repository legt keinen Dienst und keine externe Aufbewahrungsfrist fest. Abgelaufene Authentifizierungsdaten werden entsprechend ihrem technischen Lebenszyklus bereinigt. Keine erfundenen Fristen oder Zusagen zur sofortigen Löschung externer Logs.

Beim Verbinden zeigt die Kontoansicht die lokale Profilsammlung, die bisherige Geräte-Sicherung und den Kontostand. Unterschiedliche Ausgangsstände bleiben vor der ausdrücklichen Auswahl als benannte Wiederherstellungssicherungen erhalten. Die Sammlung umfasst Profile, Statistiken und Serien; Eingabepräferenzen und Einstellungen bleiben lokal pro Gerät und Konto. Gleichzeitige Änderungen führen erneut zur Auswahl. Eine ausgeschöpfte Sicherungsquote bricht die Auswahl ab, ohne einen Ausgangsstand zu ersetzen. Abmelden hält die lokale Kontokopie zurück; sie wird nicht als Gast-Sicherung hochgeladen. Auch konkurrierende abgeschlossene Spiele in mehreren Tabs desselben Browsers bleiben als getrennte lokale Sammlungen erhalten. Die Kontoansicht zeigt diese zur ausdrücklichen Auswahl; vor der Auswahl werden alle Varianten als Kontosicherungen gespeichert. Statistiken und Belohnungen werden dabei nicht addiert. Scheitert das Sichern, bleiben die lokalen Alternativen bestehen.

Die Kontolöschung benötigt einen frischen E-Mail-Nachweis und eine ausdrückliche Bestätigung. Sie entfernt Konto, Sitzungen, offene Anmeldelinks und alle verknüpften Anwendungs-Cloud-Sicherungen einschließlich Wiederherstellungssicherungen. Lokale Kopien bleiben spielbar, die automatische Cloud-Sicherung bleibt abgeschaltet. Auch ein später wieder online gehendes Gerät darf seinen widerrufenen Geräteschlüssel nicht durch automatische Neuregistrierung ersetzen. Eine erneute Cloud-Aktivierung erfordert eine bewusste Nutzeraktion. Infrastrukturbackups und Versanddienstlogs liegen außerhalb dieser Anwendungstransaktion; deren reale Aufbewahrung ist vor Aktivierung zu dokumentieren.

Nach erfolgreicher Kontolöschung führt die erneute Cloud-Aktivierung über eine neue E-Mail-Anmeldung, **Cloud ausdrücklich erneut verbinden** und die anschließende Spielstandauswahl. Auch bei gleicher E-Mail-Adresse entsteht eine neue Konto-ID. Ein anonymer Cloud-Neustart nach Kontolöschung wird derzeit nicht angeboten; lokales Gastspiel und die Sicherung zuvor nie verknüpfter Gastgeräte bleiben verfügbar.

### Separates Löschjournal und Wiederherstellung

Der API-Container benötigt `DELETION_JOURNAL_PATH` auf einem eigenen dauerhaften Volume. Die Beispiel-Compose mountet `deletions` unter `/var/lib/wobble-deletions`, getrennt von `pgdata`. Das Journal enthält ausschließlich interne Konto-IDs und widerrufene Geräte-Tokenhashes, keine E-Mail-Adressen oder Spielstände. Ein Löschintent wird vor der Datenbanklöschung angehängt und per `fsync` gesichert. Beim Start wird das aktuelle Journal erneut auf die Datenbank angewandt, bevor Cloud/Auth erreichbar werden.

Einmalig bei der ersten kontrollierten Einrichtung, bevor Cloud/Auth aktiviert werden:

```sh
docker compose -f deploy/docker-compose.yml build api
docker compose -f deploy/docker-compose.yml run --rm --no-deps api pnpm journal:init
# Falls die API bereits mit gesperrter Cloud läuft: nach erfolgreicher Einrichtung neu starten.
docker compose -f deploy/docker-compose.yml restart api
```

Der Initialisierungsbefehl überschreibt keine vorhandene Datei. Spätere Starts legen ein fehlendes Journal niemals automatisch neu an. Bei fehlendem, unlesbarem oder beschädigtem Journal bleiben Cloud/Auth gesperrt; lokales Spielen ist weiterhin möglich. Liveness allein bestätigt keine Cloud-Bereitschaft. Die tatsächliche produktive Compose-Datei muss denselben dauerhaften Mount und Pfad bereitstellen; die Repository-Vorlage ist kein Nachweis der laufenden Serverkonfiguration.

Eine einzelne Anfrage ohne Cookie an `/api/account` prüft die Sperre ohne Mailversand: `401` bedeutet, dass die Authentifizierungsroute erreichbar ist, `503` bedeutet weiterhin nicht verfügbar. Das prüft weder SMTP-Zustellung noch Dateninhalte. Nicht als eng getakteten Monitor verwenden; die Route besitzt ein Anfragelimit.

Eine bereits autorisierte, unterbrochene Löschung sperrt das betroffene Konto dauerhaft gegen weitere Änderungen, bis die Wiederanlaufbereinigung abgeschlossen ist. Diese Sperre übersteht auch einen fehlgeschlagenen Datenbank-Commit und verhindert, dass ein zweiter API-Prozess den Kontostand wieder freigibt. Beim Wiederanlauf werden solche Löschungen mit dem vorhandenen Journal abgeschlossen. Eine Löschung wird erst nach dauerhaftem Journaleintrag und erfolgreicher Datenbankbereinigung als erfolgreich bestätigt.

Anmeldelinks besitzen bereits bei Ausstellung eine interne, noch nicht aktivierte Konto-ID. Erst die ausdrückliche Bestätigung aktiviert das Konto. Dadurch kann das aktuelle Löschjournal auch einen Datenbankstand vor der ersten Bestätigung sicher bereinigen. Migration 005 entwertet ältere Links ohne solche Eigentümerbindung; betroffene Spieler fordern einen neuen Link an. Bei alten SQL-Sicherungen deshalb die Migrationen vor Journal-Wiederholung und Freigabe von Cloud/Auth ausführen, wie beim normalen Produktionsstart.

Vor einem Datenbank-Restore Cloud/Auth vom Verkehr nehmen, die Anwendung stoppen und das **aktuelle** externe Journal erhalten. Nur die Datenbank zurückspielen, anschließend mit dem aktuellen Journal starten und erfolgreiche Bereinigung prüfen, bevor der Verkehr zurückkehrt. Das Journal nie zusammen mit einem älteren Datenbankstand zurückrollen. Fehlende oder beschädigte Journale verlangen kontrollierte Wiederherstellung aus dem neuesten dauerhaften Stand; keine leere Ersatzdatei anlegen und keine unvollständige Zeile still abschneiden. Gleichzeitiger Verlust oder Rückrollback von Datenbank und Journal ist nicht automatisch erkennbar und durch diese Wiederherstellung nicht abgesichert.

Nach Kontoschreibvorgängen ist ein altes Programm-Image allein kein sicherer Daten-Rollback. Konto-Routen sperren und die zusätzlichen Tabellen/Sicherungen erhalten, statt sie zu löschen. Das Löschjournal wird als dauerhafte Widerrufsinformation aufbewahrt; es verspricht keine sofortige Entfernung unbekannter Infrastrukturbackups oder Providerlogs.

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
RESTORE_PG_CONTAINER=wobble-accounts-pg-w2 \
  pnpm -F @wobble/server test:int
SMTP_TEST_PORT=20402 pnpm -F @wobble/server exec vitest run test/smtp.test.ts
VITE_API_ORIGIN=/api pnpm exec vite build --config tests/accounts/vite.config.ts
PORT=20400 ACCOUNT_TEST_BUILD=tests/visual/__out__/accounts \
  pnpm exec playwright test --config tests/accounts/playwright.config.ts
docker stop wobble-accounts-pg-w2
```

Diese Datenbank ist ausschließlich für Tests: Integrationstests löschen ihre Anwendungstabellen. Die Zugangsdaten oben sind wegwerfbare Testwerte. Erst nach erfolgreicher Bereitschaftsprüfung testen.

`RESTORE_PG_CONTAINER` aktiviert zusätzlich den echten SQL-Backup-/Restore-Test mit `pg_dump` und `psql` aus diesem Container. Er erstellt eine weitere isolierte Datenbank, spielt einen Stand vor der Kontolöschung zurück, wendet das aktuelle externe Journal über die produktive Startprüfung an und prüft erneut Widerruf und Entfernung der Cloud-Daten. Die zusätzliche Datenbank und das Testjournal werden anschließend entfernt; keine Produktionsdatenbank verwenden.

### Admin-Kennzahlen

Ein bestätigtes Admin-Konto sieht im Hauptmenü den Einstieg **Admin-Kennzahlen**. `GET /api/admin/stats` prüft bei jedem Abruf die bestehende Kontositzung und die aktuelle Serverrolle, verwendet das gemeinsame Auth-Anfragelimit und liefert `Cache-Control: no-store`. Ohne Sitzung folgt 401, ohne Adminrolle 403; bei gesperrtem Löschjournal bleibt auch diese Route mit 503 geschlossen. Abmelden, Kontowechsel und festgestellter Rechteentzug entfernen angezeigte Summen und verwerfen laufende Antworten. Aktualisiert wird beim Öffnen oder über **Aktualisieren**.

Die Ansicht enthält ausschließlich Summen: aktivierte Konten, bekannte unverknüpfte Gastgeräte, neue Konten/Geräte in den letzten 7/30 Tagen und getrennte Dokument-, Löschmarker-, Konto- und Wiederherstellungssicherungszahlen samt Bytes. Gäste sind Geräte, keine Menschenzahl; rein offline spielende Gäste fehlen. Neue Geräte umfassen auch verknüpfte Geräte. Gezählt werden aktuelle Bestände, daher können Löschungen Werte reduzieren. Migration 006 erfasst für neue Konten die erste Aktivierung; unbestätigte Anmeldelinks zählen nicht. Historische Konten ohne belegbaren Zeitpunkt erscheinen separat als unbekannt und fehlen in den 7/30-Tage-Werten. Der Memory-Adapter meldet die Datenbankgröße als nicht verfügbar.

Offene Signalisierungsräume beziehen sich auf diese Serverinstanz einschließlich wartender Räume, nicht auf laufende P2P-Matches. Die letzten 30 UTC-Tage zeigen erfolgreiche Code-/Quick-Neuanlagen; Beitritte und fehlgeschlagene Anfragen zählen nicht, Reconnect-Neuanlagen zählen erneut. Migration 007 ergänzt ausschließlich Metriktabellen. Ereignisse enthalten eine zufällige Deduplizierungs-ID, Zeitpunkt und Raumtyp, keine Spieler- oder Gerätekennung. Die Signalisierung wartet nie auf Metrikspeicher. Eine Queue mit höchstens 256 Ereignissen wird nebenläufig gesichert; Wiederholungen zählen nicht doppelt.

Vor dem Erfassungsbeginn bleiben Tageswerte unbekannt. Angefangene Tage, Überlauf, Speicherfehler und nicht nachweisbare Neustartintervalle sind sichtbar unvollständig; ihre Werte sind Untergrenzen. Auch ein früherer sauberer Abschluss beweist keine vollständige Abdeckung bis zum nächsten Start, weil dazwischen ein ganzer Prozess ohne erreichbare Datenbank gelaufen sein könnte. Erfolgreiches Nachsichern entfernt solche Lücken nicht. Bei einem hängenden Metrikzugriff bleiben Raumaktionen verfügbar und die Queue begrenzt; die Admin-Ansicht meldet fehlende Verfügbarkeit. Die Gesamtgröße der PostgreSQL-Datenbank umfasst auch diese Metriktabellen.

Gezielte isolierte Prüfung, zusätzlich zu den Konto-Integrationstests unten (Port und Datenbanknamen im Workerblock wählen):

```sh
docker run --rm -d --name wobble-admin-pg-w1 \
  -e POSTGRES_USER=wobble_test -e POSTGRES_PASSWORD=wobble_test \
  -e POSTGRES_DB=wobble_test_w1 -p 127.0.0.1:20002:5432 postgres:16-alpine
docker exec wobble-admin-pg-w1 pg_isready -U wobble_test -d wobble_test_w1
DATABASE_URL=postgres://wobble_test:wobble_test@127.0.0.1:20002/wobble_test_w1 \
  pnpm -F @wobble/server exec vitest run --config vitest.int.config.ts test/admin-store.int.test.ts test/room-metrics-store.int.test.ts
pnpm build:cloud
PORT=20000 pnpm exec playwright test tests/visual/admin.spec.ts --project=desktop --project=mobile
docker stop wobble-admin-pg-w1
```

Vor der Integration die Bereitschaft abwarten. Die Testdatenbank ist wegwerfbar; die Tests leeren ihre Anwendungstabellen. Kein Produktions-`DATABASE_URL` verwenden.

## Doku

- Design-Spec: [docs/superpowers/specs/2026-11-01-modular-refactor-design.md](docs/superpowers/specs/2026-11-01-modular-refactor-design.md)
- Plan: [docs/superpowers/plans/2026-11-01-modular-refactor.md](docs/superpowers/plans/2026-11-01-modular-refactor.md)
- Spielmechanik (generiert, `pnpm gen:docs`): [docs/mechanics/](docs/mechanics/)
- Architektur und Eigenheiten: [KNOWLEDGE.md](KNOWLEDGE.md)
- Offene Punkte: [GitHub-Issues](https://github.com/l4ci/wobble-beach/issues)
