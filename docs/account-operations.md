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

## Abgleichbericht vor der Umstellung auf die Serverwirtschaft

`economy-report` (#1513, Aufgabe T4 des Plans auf #1347) vergleicht je Profil die Änderung im Kontospielstand seit einer Grundlinie mit den Ledger-Zeilen, die der Server seitdem gebucht hat: Gold, XP, Gegenstände (`inventory`, Anzahl neuer Gegenstände gegen Käufe), `goldEarned` und `rewardLevel`. Das Vergleichsfenster beginnt mit dem ersten `--baseline`-Lauf auf Eve. Deshalb die Grundlinie gleich nach dem Deploy von Migration 035 speichern. Befehle in `/srv/wobble-beach/repo`:

```sh
# Einmal nach dem Deploy: Grundlinie speichern. Ein weiterer Lauf behält jede gespeicherte Zeile und ergänzt nur neue Profile.
docker compose -f deploy/docker-compose.yml exec api node dist/economy-report.mjs --baseline
# Bericht: eine Zeile je abweichendem Feld, dann eine Zusammenfassung. Nur lesend (Read-only-Transaktion).
docker compose -f deploy/docker-compose.yml exec api node dist/economy-report.mjs
# Dieselben Zeilen als JSON in eine Datei mit Modus 600 (sie enthält Konto-IDs); nach dem Lesen löschen.
(umask 077; docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --json > economy-report.json)
```

Die Grundlinie liegt in `economy_report_baselines` und geht mit ihrem Konto (`ON DELETE CASCADE`); keine Datei außerhalb der Datenbank hält Konto-IDs. Der Bericht nennt Konten nur über ihre ID, nie über die E-Mail-Adresse, und lässt Konten mit laufender Löschung aus. Er migriert nicht und ändert nichts; nur `--baseline` schreibt. Exit-Code 0, bei einem Fehler 1.

Je Zeile: `client` ist die Änderung im Spielstand, `server` die Summe der Ledger-Zeilen nach der Grundlinie, `diff` der Unterschied. Gleiche Zahlen ergeben keine Zeile. Die Markierungen:

- `quest-gap`: Quests, die der Spielstand seit der Grundlinie eingelöst hat und die der Server abgeschlossen, aber nicht eingelöst hält, mit ihrem Gold.
- `achievement-gap`: Erfolgsstufen in `achClaims` seit der Grundlinie ohne Serverbuchung, mit ihrem Gold.
- `quest-settled`: Quest-Zeilen ohne `request_id`, vor #1501 bei der Abrechnung gebucht. Ihr Gold steckt in `server`.
- `held`: gehaltenes Gold oder XP (#1445). Es steht nicht im Schattensaldo, zählt aber in `server`, weil der Client gehaltene Matches lokal auszahlt. Allein erzeugt es keine Zeile; auf einer abweichenden Zeile nennt die Markierung nur den Betrag.
- `late`: Zeilen nach einer Rücknahme der Umstellung. Erst Aufgabe T6 setzt sie; vorher erscheint sie nie.
- `unexplained`: der Rest, den keine Markierung erklärt.

Vor der Umstellung schließen sich `quest-gap` und `achievement-gap` nie: Der Client sendet Einlösungen erst, wenn die Serverwirtschaft aktiv ist. Sie sind erwartet und kein Fehler. Zu beurteilen sind die `unexplained`-Zeilen. Levelgold rechnet der Bericht im Levelrahmen des Clients: von `rewardLevel` der Grundlinie bis zum Level aus Grundlinien-XP plus Server-XP. Die `level`-Zeilen des Schattenledgers zählen nicht, weil dessen Saldo bei null begann. Meilensteingegenstände dieser Level gewährt der Client selbst (#1529); sie zählen in `server` beim Inventar wie Käufe.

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

Der Löschschutz für Kontotabellen (`packages/server/test/deletion-coverage.int.test.ts`, #1512) findet jede Spalte mit Fremdschlüssel auf `accounts` und jede `uuid`-Spalte mit `account` im Namen. Er legt in jeder dieser Tabellen eine Zeile des Kontos an, löscht das Konto über den produktiven Weg und meldet jede Tabelle, die danach noch eine Zeile hält (`table <name> keeps <n> row of deleted account`), sowie jede Tabelle ohne Testzeile. Eine neue Kontotabelle braucht deshalb `ON DELETE CASCADE` auf `accounts` oder eine Zeile in `purge()` (`pg-deletion-store.ts`) und eine Testzeile in `seedEconomyRows` (`test/deletion-coverage.ts`). Der Restore-Test oben prüft dieselben Tabellen nach Rückspielen und Journal-Replay. Der Test läuft in einem Wegwerf-Schema und liest nur sein eigenes Testjournal.
