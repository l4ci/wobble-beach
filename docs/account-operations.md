# Kontobetrieb und Wiederherstellung

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Mailversand

Der SMTP-Adapter benötigt `PUBLIC_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` und `SMTP_FROM` (siehe `deploy/.env.example`). Port 587 verwendet verpflichtendes STARTTLS, Port 465 implizites TLS; Zertifikatsprüfung bleibt aktiv. Ohne Mailkonfiguration bleiben Gastspiel und der Geräte-Spiegel des Gaststands verfügbar, der Kontodienst meldet fehlende Verfügbarkeit. Geheimnisse gehören ausschließlich in die Deployment-Umgebung. Keine Token, Links oder Zugangsdaten in Betriebslogs kopieren.

Beispiel für [Resend SMTP](https://resend.com/docs/send-with-smtp), nachdem die Domain verifiziert wurde: `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=587`, `SMTP_SECURE=0`, `SMTP_USER=resend`, `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"`. Port 587 verwendet verpflichtendes STARTTLS mit Zertifikatsprüfung. Diese Verbindung wurde von Eve aus geprüft; Port 465 war dort nicht erreichbar. Als `SMTP_PASS` dient ein eigener API-Key mit **Sending access**, auf die verifizierte Domain beschränkt. Den Schlüssel ausschließlich in die Server-Umgebung eintragen, niemals ins Repository.

Auf Eve verwenden die laufenden Container `/srv/wobble-beach/repo/deploy/docker-compose.yml`; die ältere äußere `/srv/wobble-beach/compose.yaml` ist eine frühere reine Web-Konfiguration. Für Releases die Repository-Compose mit `/srv/wobble-beach/repo/deploy/.env` verwenden. Die Datei bleibt privat (Modus 600); keine expandierte Compose-Konfiguration mit Secrets ausgeben. Der API-Container erhält die SMTP-Variablen aus dieser Konfiguration. Eine erfolgreich angenommene Testmail bestätigt noch nicht den Eingang im Postfach; den vollständigen Anmeldeablauf nach dem Deployment separat prüfen.

Vor Aktivierung mit dem tatsächlichen Versanddienst Verbindung und Authentifizierung prüfen, danach eine kontrollierte Testmail an ein eigenes Postfach senden und den Link in einem zweiten Browser bestätigen. Eine erfolgreiche SMTP-Verbindungsprüfung allein beweist weder Absenderfreigabe noch Zustellung. Die Repository-Tests verwenden einen lokalen SMTP-Empfänger; produktiver Versand ist ohne reale Deployment-Konfiguration **nicht verifiziert**.

## Unterbrochene Spielstandwahl

Bei einer fehlgeschlagenen Spielstandwahl den Browserspeicher des betroffenen Geräts erhalten. Vor der Serveranfrage speichert das Gerät beide Kandidaten als ausstehende Wahl im lokalen Kontospeicher. Eine teilweise entfernte Gastkopie oder ein fehlgeschlagener lokaler Abschluss löscht diese Kandidaten nicht; nach dem Neuladen und Anmelden erscheint der ursprüngliche Konflikt erneut. Neue lokale Spielergebnisse bleiben ebenfalls darin erhalten. Erst ein erfolgreicher Abschluss entfernt die ausstehende Wahl samt dem verworfenen Stand. Der Server hält dafür keine Sicherheitskopie vor.

Nutzen mehrere Tabs dieselbe ausstehende Wahl, entfernt eine abgewiesene Serveranfrage deren Kandidaten nicht: Eine andere Anfrage könnte bereits erfolgreich gewesen sein. Ein Schreibversuch aus einem Tab mit veraltetem Stand wird während der Wiederherstellung abgewiesen. Den aktuellen Stand vor dem Weiterspielen neu laden. Eine Abmeldung wird vor der Serveranfrage abgelehnt, solange eine Wahl aussteht; zuerst die Wahl abschließen. Endet die Sitzung auf dem Server von selbst (401), bleibt die ausstehende Wahl auf dem Gerät erhalten und erscheint nach der nächsten Anmeldung erneut. Beim Sperren der Cloud (Kontolöschung oder Serverantwort 410) wird zuerst der aktuelle lokale Stand aus der ausstehenden Wahl wiederhergestellt; nur der andere Kandidat entfällt. Scheitert die Wiederherstellung, bleibt die ausstehende Wahl für einen erneuten Versuch erhalten.

Die ausstehende Wahl ist ein optionales zusätzliches Feld im lokalen Kontospeicher der Version 1. Bestehende Daten benötigen deshalb keine Migration. Ältere Programmstände ignorieren dieses Feld und bieten die Wiederherstellung nicht; während einer ausstehenden Wahl nicht auf einen älteren Build zurückgehen.

## Separates Löschjournal und Wiederherstellung

Der API-Container benötigt `DELETION_JOURNAL_PATH` auf einem eigenen dauerhaften Volume. Die Beispiel-Compose mountet `deletions` unter `/var/lib/wobble-deletions`, getrennt von `pgdata`. Das Journal enthält ausschließlich interne Konto-IDs und widerrufene Geräte-Tokenhashes, keine E-Mail-Adressen oder Spielstände. Ein Löschintent wird vor der Datenbanklöschung angehängt und per `fsync` gesichert. Beim Start wird das aktuelle Journal erneut auf die Datenbank angewandt, bevor Cloud/Auth erreichbar werden. Die Wiederholung löscht dieselben Daten wie die Kontolöschung, auch die Match-Tickets und das Schattenbuch für Gold und XP (`ledger_entries`, `ledger_balances`, siehe `docs/accounts.md`).

Einmalig bei der ersten kontrollierten Einrichtung, bevor Cloud/Auth aktiviert werden:

```sh
docker compose -f deploy/docker-compose.yml build api
docker compose -f deploy/docker-compose.yml run --rm --no-deps api node dist/journal-init.mjs
# Falls die API bereits mit gesperrter Cloud läuft: nach erfolgreicher Einrichtung neu starten.
docker compose -f deploy/docker-compose.yml restart api
```

Der Initialisierungsbefehl überschreibt keine vorhandene Datei. Spätere Starts legen ein fehlendes Journal niemals automatisch neu an. Bei fehlendem, unlesbarem oder beschädigtem Journal bleiben Cloud/Auth gesperrt; lokales Spielen ist weiterhin möglich. Liveness allein bestätigt keine Cloud-Bereitschaft; `GET /api/healthz` meldet sie als `"cloud":false` (siehe `docs/deploy.md`). Den Grund der Sperre nennt das API-Log einmal pro Ereignis: `cloud and accounts locked at start: …` (Start) oder `account deletion failed after its fence commit; …` (Löschung), jeweils mit Fehlerklasse, Code und Meldung, ohne Konto-IDs, E-Mail-Adressen oder Token-Hashes; die Sperre selbst bleibt unverändert bis zum Neustart. Die tatsächliche produktive Compose-Datei muss denselben dauerhaften Mount und Pfad bereitstellen; die Repository-Vorlage ist kein Nachweis der laufenden Serverkonfiguration.

Eine einzelne Anfrage ohne Cookie an `/api/account` prüft die Sperre ohne Mailversand: `401` bedeutet, dass die Authentifizierungsroute erreichbar ist, `503` bedeutet weiterhin nicht verfügbar. Das prüft weder SMTP-Zustellung noch Dateninhalte. Nicht als eng getakteten Monitor verwenden; die Route besitzt ein Anfragelimit.

Eine bereits autorisierte, unterbrochene Löschung sperrt das betroffene Konto dauerhaft gegen weitere Änderungen, bis die Wiederanlaufbereinigung abgeschlossen ist. Diese Sperre übersteht auch einen fehlgeschlagenen Datenbank-Commit und verhindert, dass ein zweiter API-Prozess den Kontostand wieder freigibt. Beim Wiederanlauf werden solche Löschungen mit dem vorhandenen Journal abgeschlossen. Eine Löschung wird erst nach dauerhaftem Journaleintrag und erfolgreicher Datenbankbereinigung als erfolgreich bestätigt.

Anmeldelinks besitzen bereits bei Ausstellung eine interne, noch nicht aktivierte Konto-ID. Erst die ausdrückliche Bestätigung aktiviert das Konto. Dadurch kann das aktuelle Löschjournal auch einen Datenbankstand vor der ersten Bestätigung sicher bereinigen. Migration 005 entwertet ältere Links ohne solche Eigentümerbindung; betroffene Spieler fordern einen neuen Link an. Bei alten SQL-Sicherungen deshalb die Migrationen vor Journal-Wiederholung und Freigabe von Cloud/Auth ausführen, wie beim normalen Produktionsstart.

Vor einem Datenbank-Restore Cloud/Auth vom Verkehr nehmen, die Anwendung stoppen und das **aktuelle** externe Journal erhalten. Nur die Datenbank zurückspielen, anschließend mit dem aktuellen Journal starten und erfolgreiche Bereinigung prüfen, bevor der Verkehr zurückkehrt. Das Journal nie zusammen mit einem älteren Datenbankstand zurückrollen. Fehlende oder beschädigte Journale verlangen kontrollierte Wiederherstellung aus dem neuesten dauerhaften Stand; keine leere Ersatzdatei anlegen und keine unvollständige Zeile still abschneiden. Gleichzeitiger Verlust oder Rückrollback von Datenbank und Journal ist nicht automatisch erkennbar und durch diese Wiederherstellung nicht abgesichert.

Nach Kontoschreibvorgängen ist ein altes Programm-Image allein kein sicherer Daten-Rollback. Konto-Routen sperren und die zusätzlichen Tabellen erhalten, statt sie zu löschen. Das Löschjournal wird als dauerhafte Widerrufsinformation aufbewahrt; es verspricht keine sofortige Entfernung unbekannter Infrastrukturbackups oder Providerlogs.

Betriebsprüfungen im konfigurierten API-Container (keine Zugangsdaten auf der Kommandozeile):

```sh
docker compose -f deploy/docker-compose.yml exec api node dist/smtp-check.mjs
docker compose -f deploy/docker-compose.yml exec api node dist/smtp-check.mjs eigenes-postfach@example.org
docker compose -f deploy/docker-compose.yml exec api node dist/account-role.mjs <Konto-UUID> admin
# Rücknahme: derselbe Befehl mit player; Rollenänderungen widerrufen alle Sitzungen.
```

Ein Befehl für die PostgreSQL-Integrationstests: `pnpm check:int` startet einen Wegwerf-`postgres:16-alpine`-Container auf einem freien Loopback-Port, setzt `DATABASE_URL` und `RESTORE_PG_CONTAINER`, führt `pnpm -F @wobble/server test:int` aus und entfernt den Container danach. Er ist Teil von `pnpm check` und damit des Gates. Ohne Docker bricht er mit einer klaren Meldung ab, er überspringt nichts. `WB_INT_REQUIRE_RESTORE=1` (vom Skript gesetzt) lässt die `pg_dump`-Restore-Tests fehlschlagen, wenn `RESTORE_PG_CONTAINER` fehlt.

Manuell, mit eigenem Container (Port aus dem Workerblock verwenden):

```sh
docker run --rm -d --name wobble-accounts-pg-w2 \
  -e POSTGRES_USER=wobble_test -e POSTGRES_PASSWORD=wobble_test \
  -e POSTGRES_DB=wobble_test_w2 -p 127.0.0.1:20410:5432 postgres:16-alpine
docker exec wobble-accounts-pg-w2 pg_isready -U wobble_test -d wobble_test_w2
DATABASE_URL=postgres://wobble_test:wobble_test@127.0.0.1:20410/wobble_test_w2 \
RESTORE_PG_CONTAINER=wobble-accounts-pg-w2 \
  pnpm -F @wobble/server test:int
SMTP_TEST_PORT=20402 pnpm -F @wobble/server exec vitest run test/smtp.test.ts
PORT=20400 pnpm test:accounts
docker stop wobble-accounts-pg-w2
```

`pnpm test:accounts` baut den eigenen Account-Harness und prüft die Browser-Flows ohne Postgres oder SMTP. Im Worker `PORT` auf einen Port aus dem zugeteilten `ROTA_PORT_BASE`-Block setzen. Für drei aufeinanderfolgende Durchläufe des Shared-Collection-Falls: `PORT=$ROTA_PORT_BASE pnpm test:accounts --grep "shared collection" --repeat-each=3`. Der Fall wartet nach einer Auswahl auf die neue Revision im anderen Browser, bevor dieser schreibt. Der anschließende automatische Empfang erhält 20 Sekunden: 15 Sekunden Idle-Poll plus Spielraum für HTTP und Menü-Aktualisierung.

Der Spec bedient das Konto-Tab über die Statuszeile statt über feste Knöpfe: „Confirm sign-in“, „Check again“ und „Reconnect cloud“ (der Spec läuft englisch) sind `[data-action="confirm"|"refresh"|"reactivate"]` in `#account-status`. Einen Spielstandkonflikt entscheidet der Spec im Popup mit zwei Ständen und einer zweiten Bestätigung; es gibt keine Backup-Ansicht mehr. Die Löschbox (`#account-del-text`) existiert nur geöffnet. Eine bestätigte Auswahl lädt die App neu; der Spec wartet darauf, bevor er das Profil wieder öffnet. Einen fehlgeschlagenen Lesezugriff zeigt ein angemeldetes Konto nicht als Text an; der Spec prüft ihn über die fehlgeschlagene Anfrage und den unveränderten Scope.

Diese Datenbank ist ausschließlich für Tests: Integrationstests löschen ihre Anwendungstabellen. Die Zugangsdaten oben sind wegwerfbare Testwerte. Erst nach erfolgreicher Bereitschaftsprüfung testen.

`RESTORE_PG_CONTAINER` aktiviert zusätzlich den echten SQL-Backup-/Restore-Test mit `pg_dump` und `psql` aus diesem Container. Er erstellt eine weitere isolierte Datenbank, spielt einen Stand vor der Kontolöschung zurück, wendet das aktuelle externe Journal über die produktive Startprüfung an und prüft erneut Widerruf und Entfernung der Cloud-Daten. Die zusätzliche Datenbank und das Testjournal werden anschließend entfernt; keine Produktionsdatenbank verwenden.

## Cutover day: Umstellung auf die Serverwirtschaft (#1347)

Runbook für den Tag, an dem `ECONOMY_LIVE=1` auf Eve gesetzt wird. Danach besitzt der Server Gold, XP, Gegenstände und Belohnungszähler jedes angemeldeten Profils. Grundlage ist der Plan in #1347 (`rota item note show 1347 --kind plan`). Alle Befehle laufen auf Eve in `/srv/wobble-beach/repo`, außer wo „Entwicklerrechner“ steht. Kein Schritt gibt `deploy/.env` oder eine expandierte Compose-Konfiguration aus.

Stand beim Schreiben (2026-11-25): Die Plan-Tasks T1 (#1518, Eröffnung beim Start), T2 (#1516, Schutz der Spielstände), T4 (#1513, Abgleichsbericht) und T6 (Rücknahme, Plan #1347) sind noch nicht auf `main`. Befehle und Logzeilen aus diesen Tasks stammen aus dem Plan und sind mit „liefert Tn, nicht geprüft“ markiert. Vor dem Termin gegen den gemergten Code prüfen.

### Offene Fragen des Maintainers

Bis zur Antwort gilt die Empfehlung des Plans. Betroffene Schritte nennen die Frage.

- **Q6** Späte Zeilen nach einer Rücknahme: Empfehlung (a), ein zweites Zurückschreiben nach 24 h zahlt ihr Gold und ihre XP in die Spielstände.
- **Q7** Zweite Umstellung nach einer Rücknahme: Empfehlung (a), erst bauen, wenn eine Rücknahme wirklich nötig war. Bis dahin keine zweite Umstellung.
- **Q9** Berichtsfenster: Empfehlung (a), Basislinie beim Deployment von T4, Bericht nach 3 Tagen Spiel.
- **Q10** Ort der Probe-Wiederherstellung: Empfehlung (a), auf Eve in Wegwerf-Containern.
- **Q11** Was #771 mindestens liefern muss: Empfehlung, die Kopien von Hand aus Schritt 4 bis 6 reichen; #771 bleibt geparkt. Offen ist dabei die Aufbewahrung (nächster Abschnitt).

### Was #771 mindestens liefern muss (Q11)

Ein geprüfter Dump der Datenbank und eine Kopie des Löschjournals, beide außerhalb von Eve, aufbewahrt bis zum Ende des Rücknahmefensters. Mehr verlangt die Umstellung nicht.

Offen für den Maintainer (Q11): Der Plan will den Umstellungsdump länger als 14 Tage behalten. #1378 verlangt, dass Daten gelöschter Konten nach 14 Tagen aus den Dumps verschwinden; deshalb löscht `deploy/migrate.sh` beim Deployment jeden `pre-deploy-*`-Dump, der älter als 14 Tage ist. Der Umstellungsdump heißt `cutover-*` und fällt nicht unter diese Löschung. Bis zur Antwort gilt: beide Kopien von Hand löschen, auf Eve und außerhalb, sobald der Maintainer das Rücknahmefenster schließt, spätestens nach 14 Tagen.

### Betreiberprüfungen vor dem Schalter

Kein PR beweist diese Punkte. Prüfungen 1 bis 10 laufen am Tag des Schalters nach Schritt 2 und vor Schritt 4 des Ablaufs, Prüfung 11 vor Schritt 8. Jede Prüfung mit falschem Ergebnis stoppt die Umstellung.

1. Die Umgebung des laufenden `api` prüfen:
   `docker compose -f deploy/docker-compose.yml exec -T api printenv MATCH_VERIFY`
   Gut: `1`. Danach `docker compose -f deploy/docker-compose.yml exec -T api printenv ECONOMY_LIVE`. Gut: eine leere Zeile (Compose reicht die Variable leer durch).
2. Die Revision des laufenden `api`-Images lesen:
   `docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$(docker compose -f deploy/docker-compose.yml ps -q api)"`
   Gut: gleich `git rev-parse HEAD` im Checkout nach dem Deployment aus Schritt 2.
3. Die Migrationsstände lesen:
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc "SELECT name FROM schema_migrations WHERE name >= '029' ORDER BY name"`
   Gut: jede Datei aus `ls packages/server/migrations` ab 029 steht in der Liste, mindestens bis 037 (037 liefert T1, 035 liefert T4). 036 gibt es nur, wenn #1511 eine Migration bringt; der Branch von #1511 hatte am 2026-11-25 keine.
4. Für jeden PR prüfen, ob er im laufenden Image steckt (Entwicklerrechner, im Checkout von `main`, `REV` = Revision aus Prüfung 2):
   `git merge-base --is-ancestor "$(gh pr view <PR> --json mergeCommit -q .mergeCommit.oid)" "$REV" && echo deployed`
   Gut: `deployed` für #1515 (#1346 Slice 4), #1502, #1520 (#1511) und die PRs von #1445, #1496 und #1339. Gemergt allein reicht nicht.
5. Die Basislinie des Berichts zählen (Tabelle liefert T4, nicht geprüft):
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc "SELECT count(*), min(created_at) FROM economy_report_baselines"`
   Gut: Anzahl größer 0, das Datum liegt mindestens 3 Tage zurück (Q9). Der Spaltenname `created_at` ist nicht geprüft.
6. Prüfen, dass das Löschjournal eine reguläre Datei ist:
   `docker compose -f deploy/docker-compose.yml exec -T api sh -c 'test -f /var/lib/wobble-deletions/journal.jsonl && echo regular'`
   Gut: `regular`. Stopp bei jeder anderen Ausgabe. Das Journal nie neu initialisieren, keine leere Ersatzdatei anlegen.
7. Prüfen, dass der letzte Start das Journal ohne Fehler angewendet hat:
   `curl -s https://wobble-beach.gg/api/healthz`
   Gut: `"cloud":true`. Bei `"cloud":false` stoppen und den Abschnitt „Separates Löschjournal und Wiederherstellung“ oben befolgen.
8. Offene Löschungen zählen:
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc 'SELECT count(*) FROM pending_account_deletions'`
   Gut: `0`. Sonst stoppen: Die Probe in Schritt 7 würde offene Löschungen an ihre Journal-Kopie anhängen und so von Produktion abweichen.
9. Die Rollback-Images auflisten:
   `docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^wobble-beach-(api|web):rollback-'`
   Gut: je mindestens ein Tag für `api` und `web`.
10. Die Quick-Match-Liste prüfen:
    `grep -E '^SIGNAL_BUILD_IDS=' deploy/.env`
    Gut: genau eine ID, gleich `docker run --rm --entrypoint cat wobble-beach-web:latest /etc/wobble-build-id`.
11. Die Kopien aus Schritt 4 bis 6 und die Probe aus Schritt 7 sind erledigt und gut. Freier Platz für einen zweiten Dump: `df -h /srv/wobble-beach/backups`. Gut: mehr frei als die doppelte Größe des Dumps aus Schritt 4.

### Ablauf

Die Schritte der Reihe nach ausführen. Jeder Schritt nennt den Befehl, das gute Ergebnis und wann zu stoppen ist. Nach einem Stopp nicht mit dem nächsten Schritt weitermachen; den Maintainer fragen.

1. **Termin und Ankündigung.** Der Maintainer nennt das Datum. Die Ankündigung „letzter Sync vor der Umstellung“ ist veröffentlicht. Profile, die nur auf einem Gerät liegen, beginnen nach der Umstellung neu (Q12).
   Stopp: ohne Datum oder Ankündigung.

2. **Dunkles Deployment.** `deploy/deploy.sh`
   Es baut, schreibt und prüft seinen Dump, wendet die neuen Migrationen an und erstellt `api` und `web` neu. `ECONOMY_LIVE` bleibt leer.
   Gut: Exit-Code 0, die Logzeile `migrate.sh: dump written to …`, danach die Release-Prüfung: `curl -s https://wobble-beach.gg/api/healthz` zeigt die neue `version` und `"cloud":true`, und `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://wobble-beach.gg/api/account/matches/tickets` antwortet `401`.
   Stopp: bei jedem anderen Exit-Code. `deploy.sh` hat dann schon zurückgerollt (siehe `docs/deploy.md`, „Datenbank-Migrationen“). Danach die Betreiberprüfungen oben ausführen.

3. **Zeitstempel und Sicherungsordner festlegen** (in derselben Shell für Schritt 4 bis 9):
   `B=/srv/wobble-beach/backups; TS=$(date -u +%Y%m%dT%H%M%SZ); umask 077`

4. **Frischer Dump.**
   `docker compose -f deploy/docker-compose.yml exec -T db pg_dump -U wobble --no-owner --no-privileges wobble | gzip > "$B/cutover-$TS.sql.gz"`
   Dann prüfen: `gzip -t "$B/cutover-$TS.sql.gz" && gzip -dc "$B/cutover-$TS.sql.gz" | grep -Fx -- '-- PostgreSQL database dump complete'`
   Gut: die Schlusszeile erscheint. Der Name beginnt mit `cutover-`, deshalb löscht `migrate.sh` diesen Dump nicht nach 14 Tagen.
   Stopp: ohne Schlusszeile. Die Datei löschen und den Schritt wiederholen.

5. **Kopie des Löschjournals.**
   `docker compose -f deploy/docker-compose.yml exec -T api cat /var/lib/wobble-deletions/journal.jsonl > "$B/cutover-$TS-journal.jsonl"`
   Dann vergleichen: `docker compose -f deploy/docker-compose.yml exec -T api wc -c /var/lib/wobble-deletions/journal.jsonl` und `wc -c "$B/cutover-$TS-journal.jsonl"`
   Gut: dieselbe Byte-Zahl. Das Original im Volume bleibt unberührt.
   Stopp: bei anderer Zahl.

6. **Kopien außerhalb von Eve** (Entwicklerrechner, `TS` aus Schritt 3 übernehmen):
   `scp "eve:/srv/wobble-beach/backups/cutover-$TS.sql.gz" "eve:/srv/wobble-beach/backups/cutover-$TS-journal.jsonl" .`
   Dann auf beiden Seiten die Prüfsumme bilden: `sha256sum cutover-$TS*` auf Eve, `shasum -a 256 cutover-$TS*` auf dem Mac.
   Gut: gleiche Prüfsummen. Die Dateien liegen dort mit Modus 600.
   Stopp: bei abweichender Prüfsumme.

7. **Probe-Wiederherstellung auf Eve (Q10).** Mit dem Image aus Schritt 2, nie mit einem Image von Hand bauen (das verliert Rollback-Images, #1392). Die Probe verwendet eine **Kopie** des Journals, nie das Volume `wobble-beach_deletions`: Der Start hängt offene Löschungen an das Journal an. Das Kennwort `rehearsal` ist ein Wegwerfwert. Alle Befehle sind nicht auf Eve geprüft.
   1. Internes Netz anlegen: `docker network create --internal wobble-rehearsal`
   2. Wegwerf-Datenbank starten: `docker run -d --name wobble-rehearsal-db --network wobble-rehearsal -e POSTGRES_USER=wobble -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=wobble postgres:16-alpine`
   3. Warten, bis sie bereit ist: `docker exec wobble-rehearsal-db pg_isready -U wobble -d wobble`. Gut: `accepting connections`.
   4. Dump einspielen: `gzip -dc "$B/cutover-$TS.sql.gz" | docker exec -i wobble-rehearsal-db psql -q -v ON_ERROR_STOP=1 -U wobble -d wobble`. Gut: Exit-Code 0. Stopp: bei jedem Fehler.
   5. Journal-Kopie in ein eigenes Volume legen, beschreibbar für den Benutzer `node`: `docker volume create wobble-rehearsal-journal`, dann `docker run --rm -i --user root --entrypoint sh -v wobble-rehearsal-journal:/j wobble-beach-api:latest -c 'cat > /j/journal.jsonl && chown -R node:node /j' < "$B/cutover-$TS-journal.jsonl"`
   6. Migrationen anwenden: `docker run --rm --network wobble-rehearsal -e DATABASE_URL=postgres://wobble:rehearsal@wobble-rehearsal-db:5432/wobble wobble-beach-api:latest node dist/migrate.mjs`. Gut: Exit-Code 0, nichts mehr zu tun (der Dump ist schon migriert).
   7. Profile im Dump zählen: `docker exec wobble-rehearsal-db psql -U wobble -d wobble -tAc "SELECT count(*) FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d WHERE d->>'key' LIKE 'profile:%' AND jsonb_typeof(d->'body') <> 'null'"`. Die Zahl als `n` notieren.
   8. Eine API mit Schalter starten, ohne veröffentlichten Port: `docker run -d --name wobble-rehearsal-api --network wobble-rehearsal -e DATABASE_URL=postgres://wobble:rehearsal@wobble-rehearsal-db:5432/wobble -e DELETION_JOURNAL_PATH=/var/lib/wobble-deletions/journal.jsonl -e MATCH_VERIFY=1 -e ECONOMY_LIVE=1 -v wobble-rehearsal-journal:/var/lib/wobble-deletions wobble-beach-api:latest`
   9. Das Log lesen: `docker logs wobble-rehearsal-api 2>&1 | grep -E 'economy|cloud and accounts locked'`. Gut: `economy opened: epoch 1, <n> profiles` mit `n` aus Unterschritt 7 (liefert T1, nicht geprüft) und keine Zeile `cloud and accounts locked`. Stopp: bei einer anderen Zahl, einer Fehlerzeile zur Eröffnung oder einer Sperre.
   10. Drei Profile stichprobenartig vergleichen: `docker exec wobble-rehearsal-db psql -U wobble -d wobble -c "SELECT o.profile_id, o.gold, o.xp, d->'body'->>'gold' AS save_gold, d->'body'->>'xp' AS save_xp FROM economy_openings o JOIN account_collections c ON c.account_id = o.account_id CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d WHERE d->>'key' = 'stats:' || o.profile_id ORDER BY random() LIMIT 3"`. Gut: `gold` gleich `save_gold`, `xp` gleich `save_xp` (ein fehlender Wert im Spielstand zählt als 0). Tabelle liefert T1; die Lage von Gold und XP im Dokument `stats:<id>` ist aus `packages/server/src/ledger.ts` abgeleitet, nicht an Produktionsdaten geprüft.
   11. Die Probe-API ohne Schalter neu starten: `docker rm -f wobble-rehearsal-api`, dann denselben Befehl wie in Unterschritt 8 ohne `-e ECONOMY_LIVE=1`.
   12. Das Log lesen: `docker logs wobble-rehearsal-api 2>&1 | grep economy`. Gut: `economy closed: <n> saves written back` mit demselben `n` (liefert T6, nicht geprüft). Stopp: bei einer anderen Zahl.
   13. Aufräumen: `docker rm -f -v wobble-rehearsal-api wobble-rehearsal-db && docker volume rm wobble-rehearsal-journal && docker network rm wobble-rehearsal`. Gut: `docker ps -a --filter name=wobble-rehearsal -q` gibt nichts aus.
   Jeden Unterschritt, der vom Text abweicht, im PR oder Issue notieren und diesen Abschnitt korrigieren.

8. **Abgleichsbericht auf Produktion** (liefert T4, nicht geprüft; Fenster nach Q9):
   `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs`
   Dann dieselben Zeilen als Datei: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --json > "$B/cutover-$TS-report.json"` (Modus 600 durch `umask 077` aus Schritt 3).
   Gut: Exit-Code 0. Die Bezeichnungen `quest-gap` und `achievement-gap` sind erwartet: Vor dem Schalter sendet der Client keine Einlösungen an den Server. `held` zählt nicht.
   Der Maintainer liest die Zeilen mit `unexplained` und sagt Go oder No-Go. Stopp: ohne ausdrückliches Go.

9. **Sicherung von `deploy/.env`.**
   `cp deploy/.env "$B/env-$TS"`
   Gut: `ls -l "$B/env-$TS"` zeigt Modus `-rw-------`.

10. **Schalter setzen.** Prüfen, ob die Zeile schon existiert: `grep -c '^ECONOMY_LIVE=' deploy/.env`. Bei `0`: `echo 'ECONOMY_LIVE=1' >> deploy/.env`. Bei `1`: `sed -i 's/^ECONOMY_LIVE=.*/ECONOMY_LIVE=1/' deploy/.env`.
    Gut: `grep -x 'ECONOMY_LIVE=1' deploy/.env` gibt genau diese Zeile aus.

11. **Nur `api` neu erstellen.**
    `docker compose -f deploy/docker-compose.yml up -d --no-deps api`
    Gut: `curl -s https://wobble-beach.gg/api/healthz` antwortet `200` mit `"cloud":true`. Ein bloßer Neustart übernimmt die Variable nicht.

12. **Eröffnung im Log prüfen** (liefert T1, nicht geprüft):
    `docker compose -f deploy/docker-compose.yml logs --since 10m api | grep economy`
    Gut: `economy opened: epoch 1, <n> profiles`. `n` passt zur Zählung aus Schritt 7.7, plus Profile, die seit dem Dump dazukamen.
    Stopp: meldet das Log eine gescheiterte Eröffnung, läuft die API geschlossen (`live: false`, kein Schutz, kein 426). Schalter zurücknehmen (Rücknahme, Schritt R1 bis R3) und die Ursache suchen.

13. **Lesen der Wirtschaft prüfen.** Mit dem angemeldeten Testgerät das Spiel öffnen und in den Entwicklerwerkzeugen die Antwort von `GET /api/account/economy/<Testprofil-ID>` lesen.
    Gut: `"live":true`, Gold und XP wie vor dem Schalter.
    Stopp: bei `"live":false`. Weiter wie in Schritt 12 beim Stopp.

14. **Alte Clients prüfen** (liefert T2, nicht geprüft):
    `curl -s -o /dev/null -w '%{http_code}\n' -X PUT https://wobble-beach.gg/api/v3/account/saves`
    Gut: `426`. Stopp: bei jedem anderen Code, denn dann schreiben alte Tabs weiter Gold. Rücknahme ausführen.

15. **Eine Stunde beobachten.**
    - Fehler im Log: `docker compose -f deploy/docker-compose.yml logs --since 1h api | grep -E '"status":5[0-9][0-9]|error'`. Gut: keine neuen Fehler gegenüber der Stunde vor dem Schalter.
    - Eröffnungen gleich Spielstand: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs` (liefert T4, nicht geprüft). Gut: keine neuen `unexplained`-Zeilen.
    - Release-Prüfung wie in Schritt 2.
    - Testgerät: zweimal synchronisieren. Gut: genau eine neue Revision. Zwei Revisionen heißen, dass T9 fehlt oder nicht wirkt.
    Stopp: bei einem dieser Fehler die Rücknahme ausführen.

### Rücknahme

Nur auf Entscheidung des Maintainers. Spieler behalten, was sie während des Schalters verdient haben (liefert T6, nicht geprüft).

- **R1** `deploy/.env` sichern: `( umask 077; cp deploy/.env /srv/wobble-beach/backups/env-$(date -u +%Y%m%dT%H%M%SZ) )`
- **R2** Den Schalter entfernen: `sed -i '/^ECONOMY_LIVE=/d' deploy/.env`. Gut: `grep -c '^ECONOMY_LIVE=' deploy/.env` gibt `0` aus.
- **R3** Nur `api` neu erstellen: `docker compose -f deploy/docker-compose.yml up -d --no-deps api`
- **R4** Das Log prüfen: `docker compose -f deploy/docker-compose.yml logs --since 10m api | grep economy`. Gut: `economy closed: <n> saves written back`. Ein zweiter Start schreibt nichts mehr. Stopp: ohne diese Zeile; dann nicht neu starten, sondern den Maintainer fragen.
- **R5** Nach 24 h die späten Zeilen auflisten (Tickets aus der Zeit mit Schalter, die die Warteschlange noch abschließt): `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --late` (liefert T6, nicht geprüft). Danach nach Q6 handeln; bis zur Antwort gilt (a): ein zweites Zurückschreiben zahlt Gold und XP dieser Zeilen aus. Der Befehl dafür steht noch nicht fest.
- **R6** Keine zweite Umstellung ohne Antwort auf Q7.
- **R7** Nur bei beschädigten Daten: den Dump aus Schritt 4 nach dem Abschnitt „Separates Löschjournal und Wiederherstellung“ oben zurückspielen, mit dem **aktuellen** Journal, nie mit der Kopie aus Schritt 5. Alle Schreibvorgänge seit dem Dump gehen verloren. Das Journal wird nie neu initialisiert.
