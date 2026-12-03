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

## Anfragen je Sitzung zählen

Das Anfrage-Log der API (Format in `docs/deploy.md`) trägt seit #1655 zwei Felder. `session` sind 10 Hexziffern eines HMAC-SHA256 der Sitzung. `build` ist die Build-ID des Clients. Anfragen ohne angemeldete Sitzung haben kein `session`; fehlt oder ist der Header ungültig, fehlt `build`. Der HMAC-Schlüssel entsteht bei jedem Start des API-Prozesses neu und wird nirgends gespeichert. Deshalb gilt: derselbe Wert bedeutet dieselbe Sitzung nur innerhalb eines Containerlaufs. Nach einem Neustart oder Neuerstellen der API hat dieselbe Sitzung einen anderen Wert. Zählungen nur innerhalb eines Laufs vergleichen. Aus dem Wert lassen sich weder Sitzung noch Konto bestimmen.

```sh
# Save-Polls (aktuelles und vorheriges Präfix, /v4 und /v3) je Sitzung und Build im gewählten Zeitfenster; nur Zählwerte, session und build.
docker compose -f /srv/wobble-beach/repo/deploy/docker-compose.yml logs --no-log-prefix --since 2026-12-01T20:00:00Z --until 2026-12-01T20:01:00Z api \
  | grep '"event":"request"' | grep -E '"route":"/v[34]/account/saves/poll"' \
  | jq -r '[.session // "-", .build // "-"] | join(" ")' | sort | uniq -c | sort -rn | head
```

Die Zeile hat keinen Zeitstempel; das Zeitfenster bestimmen allein `--since` und `--until` (Beispiel: eine Minute). Ohne beide zählt der Befehl das ganze Log seit dem Containerstart. Abgewiesene Anfragen (429) einer angemeldeten Sitzung tragen deren `session`-Wert ebenfalls.

## Separates Löschjournal und Wiederherstellung

Der API-Container benötigt `DELETION_JOURNAL_PATH` auf einem eigenen dauerhaften Volume. Die Beispiel-Compose mountet `deletions` unter `/var/lib/wobble-deletions`, getrennt von `pgdata`. Das Journal enthält ausschließlich interne Konto-IDs und widerrufene Geräte-Tokenhashes, keine E-Mail-Adressen oder Spielstände. Ein Löschintent wird vor der Datenbanklöschung angehängt und per `fsync` gesichert. Beim Start wird das aktuelle Journal erneut auf die Datenbank angewandt, bevor Cloud/Auth erreichbar werden. Die Wiederholung entfernt dieselben Kontodaten wie die Kontolöschung, darunter das Schattenbuch für Gold und XP (`ledger_entries`, `ledger_balances`). Gemeinsame Match-Tickets bleiben mit anonymisiertem gelöschtem Sitz für das andere Konto erhalten; Tickets ohne anderes Konto werden samt Ergebnis gelöscht (siehe `docs/accounts.md`).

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

Das Journal wird **nie aus einem Datenbankbackup wiederhergestellt**. Die tägliche Sicherung hält eine verschlüsselte Journal-Kopie als separate Datei (siehe [Deploy: Tägliche Sicherung](deploy.md#tägliche-sicherung)); nach einem Datenbank-Restore muss das **aktuelle** Journal erneut abgespielt werden, damit inzwischen gelöschte Konten gelöscht bleiben. Die API erledigt das beim Start vor Cloud/Auth; erst nach erfolgreichem Replay und Bereitschaftsprüfung den Verkehr freigeben.

Nach einem **Ganzplatten-Image-Restore** können Datenbank und Journal gemeinsam auf einen alten Stand zurückfallen. Deshalb den wiederhergestellten Host zunächst vom Cloud/Auth-Verkehr isoliert halten und die API nicht freigeben. Den neuesten dauerhaften Journalstand außerhalb dieses Images beschaffen, kontrolliert wiederherstellen und mit den Migrationen erneut anwenden lassen. Auch die letzte tägliche Kopie kann seitdem bestätigte Löschungen vermissen: Ihre Aktualität muss geklärt sein. Fehlt ein vollständiger aktueller Widerrufsstand, bleiben Cloud/Auth gesperrt, bis der Maintainer die Wiederherstellung geklärt hat. Ein altes Journal oder eine leere Neuanlage kann den Verlust nicht reparieren; der gemeinsame Rückrollback ist nicht automatisch erkennbar.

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
- `late`, `late-written`, `late-unopened`: Zeilen nach einer Rücknahme der Umstellung (T6, PR #1543). Sie erscheinen nur mit `--late`, nie im Bericht ohne Flag; vor einer Rücknahme gibt es sie nicht. `late`: noch nicht im Spielstand; `late-written`: von `--write-late` eingetragen; `late-unopened`: Profil ohne Eröffnung (erst während des Schalters synchronisiert); wird nie zurückgeschrieben, auch nicht von Hand (Entscheidung auf #1544). Preis: Bei einer Rücknahme verlieren diese Profile ihr spätes Gold und ihre späten XP. Ablauf im Runbook unten, Rücknahme R5.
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

## Cutover day: Umstellung auf die Serverwirtschaft (#1347)

Runbook für den Tag, an dem `ECONOMY_LIVE=1` auf Eve gesetzt wird. Danach besitzt der Server Gold, XP, Gegenstände und Belohnungszähler jedes angemeldeten Profils. Grundlage ist der Plan in #1347 (`rota item note show 1347 --kind plan`). Alle Befehle laufen auf Eve in `/srv/wobble-beach/repo`, außer wo „Entwicklerrechner“ steht. Kein Schritt gibt `deploy/.env` oder eine expandierte Compose-Konfiguration aus.

Stand beim Schreiben (2026-11-26, `main` bei 2da18b1bf): Auf `main` sind T1 (#1518, PR #1527), T2 (#1516, PR #1524), T4 (#1513, PR #1536), T6 (#1532, PR #1543), T7 (#1519, PR #1525), T9 (#1533, PR #1545), der Setkauf im Client (#1523, PR #1537), der Zaun der Levelbelohnungen (#1529, PR #1546) und das Warten auf das Ticket beim Start (#1540, PR #1542). Befehle und Logzeilen aus diesen Tasks sind gegen den Code auf `main` geprüft, aber nicht auf Eve ausgeführt. Vor dem Termin die Vorbedingungen unten prüfen.

### Vorbedingungen

- **T9 deployt** (#1533, PR #1545): Der Client übernimmt die geschützten Felder aus jeder Antwort auf einen Spielstand. T9 wird vor dem Schalter deployt, mit leerem `ECONOMY_LIVE` (Entscheidung auf #1547). Betreiberprüfung 4 weist das nach. Ohne T9 schreibt jedes Synchronisieren zwei Revisionen (Schritt 15).
- **Hingenommener Preis von T9** (Entscheidung auf #1547): Ab dem Deployment von T9, auch bei ausgeschaltetem Schalter, verdient ein angemeldetes Gerät, dessen erster Wirtschaftsabruf fehlschlägt, kein Gold und keine XP; Shop und Einlösungen zeigen „needs connection“, bis ein Abruf gelingt. Meldet ein Spieler das, ist es kein Fehler der Umstellung: Verbindung prüfen, das Spiel neu laden.

### Entscheidungen des Maintainers

Alle am 2026-11-25 entschieden (Entscheidungskommentare auf #1347 und #1521).

- **Q6** Späte Zeilen nach einer Rücknahme: Nach 24 h schreibt ein Betreiberbefehl ihr Gold und ihre XP in die Spielstände: `economy-report.mjs --write-late` (T6, PR #1543). Ein zweiter Lauf schreibt nichts mehr (R5).
- **Q7** Zweite Umstellung nach einer Rücknahme: erlaubt, aber erst mit einer Basislinie der Erfolge je Epoche. Die wird erst gebaut, wenn eine Rücknahme wirklich passiert. Jetzt gibt es nur Epoche 1 (R6).
- **Q9** Berichtsfenster: keine feste Wartezeit (ersetzt am 2026-11-26 die frühere Entscheidung „1 Tag“; Entscheidung auf #1347). Die Basislinie entsteht nach dem Deployment von T4; der Schalter darf folgen, sobald die übrigen Schritte erledigt sind. Der Bericht läuft trotzdem einmal auf Produktion, und der Maintainer gibt auf seine `unexplained`-Zeilen das Go (Schritt 9). Preis dieser Wahl: Der Bericht enthält sehr wenige Matches, ein seltener Buchungsfehler kann unentdeckt bleiben.
- **Q10** Probe-Wiederherstellung: auf Eve in Wegwerf-Containern, mit Kopien von Dump und Journal. Produktionsdaten verlassen Eve dafür nicht; das Produktionsvolume und das echte Journal werden nie eingehängt (Schritt 8).
- **Q11** Sicherung vor dem Schalter: ein geprüfter Dump und eine Kopie des Löschjournals, beide auch außerhalb von Eve, von Hand nach diesem Runbook (Schritt 3 bis 5). Beide Kopien werden innerhalb von 14 Tagen von Hand gelöscht, wie #1378 es für Dumps mit gelöschten Konten verlangt. Danach ist keine Rücknahme per Restore mehr möglich, die Rücknahme per Zurückschreiben (T6) schon. Die spätere Entscheidung auf #771 vom 2026-11-26 ergänzt eine tägliche Sicherung; diese einmaligen Cutover-Kopien behalten ihren Löschtermin. Die Löschbefehle stehen im Abschnitt „Kopien löschen (Q11)“ unten.
- **Q12** Profile, die beim Schalter nur auf einem Gerät liegen (nie synchronisiert), beginnen neu, wie angekündigt.
- **#1529 (b)** Levelbelohnungen über den Schalter: Der Client gewährt den Meilensteingegenstand (Level 5, 10, 15 und 20). Der Zaun des Servers behält einen gesendeten Meilensteingegenstand nur bis zum Level aus den Server-XP. Keine Migration. Hingenommen: Ein veränderter Client bekommt höchstens diese vier Kosmetikteile für Level, die er auf dem Server erreicht hat, auch außerhalb der Saison. Den Zaun liefert #1529, die Clientseite T9 (#1533). Beide müssen vor dem Schalter deployt sein (Prüfung 4).

### Vorlauf: Basislinie vor dem Umstellungstag

Das Deployment von T4 ist ein eigenes, früheres Deployment, nicht Schritt 6 am Umstellungstag.

- **V1** T4 deployen: `deploy/deploy.sh`. Gut: Exit-Code 0, Release-Prüfung wie in Schritt 6. Stopp: bei jedem anderen Exit-Code.
- **V2** Basislinie schreiben (T4, PR #1536): `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --baseline`. Gut: Exit-Code 0 und `economy-report baseline: <n> profiles stored, <k> kept from an earlier run` mit `n` größer 0 beim ersten Lauf. Ein späterer Lauf behält jede gespeicherte Zeile und ergänzt nur neue Profile; das Vergleichsfenster beginnt beim ersten Lauf. Stopp: bei `economy-report failed: …`; ohne Basislinie gibt es keinen Bericht.
- **V3** Keine Mindestwartezeit (Q9). Der Umstellungstag darf direkt nach V2 beginnen. Je länger zwischen V2 und Schritt 9 gespielt wird, desto mehr Matches enthält der Bericht. Schritt 6 schreibt keine neue Basislinie.

### Betreiberprüfungen

Kein PR beweist diese Punkte. Jede Prüfung nennt, wann sie läuft. Jede Prüfung mit falschem Ergebnis stoppt die Umstellung.

1. Nach Schritt 6: die Umgebung des laufenden `api` prüfen.
   `docker compose -f deploy/docker-compose.yml exec -T api printenv MATCH_VERIFY`
   Gut: `1`. Danach `docker compose -f deploy/docker-compose.yml exec -T api printenv ECONOMY_LIVE`. Gut: eine leere Zeile (Compose reicht die Variable leer durch).
2. Nach Schritt 6: die Revision des laufenden `api`-Images lesen.
   `docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$(docker compose -f deploy/docker-compose.yml ps -q api)"`
   Gut: gleich `git rev-parse HEAD` im Checkout nach Schritt 6.
3. Nach Schritt 6: die Migrationsstände lesen.
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc "SELECT name FROM schema_migrations WHERE name >= '029' ORDER BY name"`
   Gut: jede Datei aus `ls packages/server/migrations` ab 029 steht in der Liste, mindestens bis 037 (037 aus T1, 035 aus T4). 036 gibt es nur, wenn #1511 eine Migration bringt; PR #1520 bringt keine.
4. Nach Schritt 6, auf dem Entwicklerrechner im Checkout von `main`, mit `REV` = Revision aus Prüfung 2: für jeden PR prüfen, ob er im laufenden Image steckt.
   `git merge-base --is-ancestor "$(gh pr view <PR> --json mergeCommit -q .mergeCommit.oid)" "$REV" && echo deployed`
   Gut: `deployed` für #1515 (#1346 Slice 4), #1502, #1520 (#1511), #1524 (T2, der Client wechselt auf `/v4`), #1525 (T7), #1527 (T1), #1536 (T4), #1537 (#1523, Setkauf im Client), #1543 (T6), #1546 (#1529, Zaun der Levelbelohnungen), #1542 (#1540, Warten auf das Ticket), #1545 (T9), der PR von T5 und die PRs von #1445, #1496 und #1339. Gemergt allein reicht nicht.
   Danach: `gh issue view 1529 --json state -q .state` und dasselbe für #1530. Gut: `CLOSED` für beide (Nacharbeiten aus den Reviews von #1524 und #1527).
5. Vor Schritt 9: die Basislinie des Berichts prüfen (Tabelle aus Migration 035, T4).
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc "SELECT count(*), to_timestamp(min(taken_at) / 1000) FROM economy_report_baselines"`
   Gut: Anzahl größer 0, der Zeitpunkt liegt vor Schritt 6 (V2). `taken_at` speichert Millisekunden, daher die Division.
6. Vor Schritt 3: prüfen, dass das Löschjournal eine reguläre Datei ist.
   `docker compose -f deploy/docker-compose.yml exec -T api sh -c 'test -f /var/lib/wobble-deletions/journal.jsonl && echo regular'`
   Gut: `regular`. Stopp bei jeder anderen Ausgabe. Das Journal nie neu initialisieren, keine leere Ersatzdatei anlegen.
7. Vor Schritt 3 und nach Schritt 6: prüfen, dass der letzte Start das Journal ohne Fehler angewendet hat.
   `curl -s https://wobble-beach.gg/api/healthz`
   Gut: `"cloud":true`. Bei `"cloud":false` stoppen und den Abschnitt „Separates Löschjournal und Wiederherstellung“ oben befolgen.
8. Vor Schritt 3 und noch einmal direkt vor Schritt 11: offene Löschungen zählen.
   `docker compose -f deploy/docker-compose.yml exec -T db psql -U wobble -d wobble -tAc 'SELECT count(*) FROM pending_account_deletions'`
   Gut: `0`. Sonst stoppen: Vor Schritt 3 würde die Probe in Schritt 8 offene Löschungen an ihre Journal-Kopie anhängen und so von Produktion abweichen. Vor Schritt 11 würde der Start mit Schalter ein Konto eröffnen, das gerade gelöscht wird; erst warten, bis die Löschung durch ist.
9. Nach Schritt 6: die Rollback-Images auflisten.
   `docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^wobble-beach-(api|web):rollback-'`
   Gut: je mindestens ein Tag für `api` und `web`.
10. Nach Schritt 6: die Quick-Match-Liste prüfen.
    `grep -E '^SIGNAL_BUILD_IDS=' deploy/.env`
    Gut: genau eine ID, gleich `docker run --rm --entrypoint cat wobble-beach-web:latest /etc/wobble-build-id`.
11. Vor Schritt 9: Die Kopien aus Schritt 3 bis 5 und die Probe aus Schritt 8 sind erledigt und gut. Freier Platz: `df -h /srv/wobble-beach/backups`. Gut: mehr frei als die doppelte Größe des Dumps aus Schritt 3.

### Ablauf am Umstellungstag

Die Schritte der Reihe nach ausführen. Jeder Schritt nennt den Befehl, das gute Ergebnis und wann zu stoppen ist. Nach einem Stopp nicht weitermachen; den Maintainer fragen.

1. **Termin und Ankündigung.** Der Maintainer nennt das Datum. Die Ankündigung „letzter Sync vor der Umstellung“ ist veröffentlicht. V2 ist erledigt. Betreiberprüfungen 6 bis 8 sind grün.
   Stopp: ohne Datum, ohne Ankündigung oder ohne Basislinie aus V2.

2. **Zeitstempel und Sicherungsordner festlegen** (in derselben Shell bis Schritt 10):
   `B=/srv/wobble-beach/backups; TS=$(date -u +%Y%m%dT%H%M%SZ); umask 077`

3. **Dump vor den Migrationen.**
   `docker compose -f deploy/docker-compose.yml exec -T db pg_dump -U wobble --no-owner --no-privileges wobble | gzip > "$B/cutover-$TS.sql.gz"`
   Dann prüfen: `gzip -t "$B/cutover-$TS.sql.gz" && gzip -dc "$B/cutover-$TS.sql.gz" | grep -Fx -- '-- PostgreSQL database dump complete'`
   Gut: die Schlusszeile erscheint. Der Name beginnt mit `cutover-`, deshalb löscht `migrate.sh` diesen Dump nicht; er wird nach Q11 von Hand gelöscht.
   Stopp: ohne Schlusszeile. Die Datei löschen und den Schritt wiederholen.

4. **Kopie des Löschjournals.**
   `docker compose -f deploy/docker-compose.yml exec -T api cat /var/lib/wobble-deletions/journal.jsonl > "$B/cutover-$TS-journal.jsonl"`
   Dann vergleichen: `docker compose -f deploy/docker-compose.yml exec -T api wc -c /var/lib/wobble-deletions/journal.jsonl` und `wc -c "$B/cutover-$TS-journal.jsonl"`
   Gut: dieselbe Byte-Zahl. Das Original im Volume bleibt unberührt.
   Stopp: bei anderer Zahl.

5. **Kopien außerhalb von Eve, vor den Migrationen.** Auf dem Entwicklerrechner, `TS` aus Schritt 2 übernehmen, in einem eigenen Ordner:
   `scp "eve:/srv/wobble-beach/backups/cutover-$TS.sql.gz" "eve:/srv/wobble-beach/backups/cutover-$TS-journal.jsonl" .`
   Prüfsummen auf Eve: `( cd "$B" && sha256sum cutover-$TS.sql.gz cutover-$TS-journal.jsonl )`. Auf dem Mac im Ordner der Kopien: `shasum -a 256 cutover-$TS.sql.gz cutover-$TS-journal.jsonl`.
   Gut: gleiche Prüfsummen. Die Dateien haben Modus 600. Den Löschtermin (Dump-Datum plus 14 Tage) notieren.
   Stopp: bei abweichender Prüfsumme.

6. **Dunkles Deployment.** `deploy/deploy.sh`
   Es baut, schreibt seinen eigenen Dump `pre-deploy-*` (bleibt auf Eve), wendet die neuen Migrationen an und erstellt erst `api`, dann `web` neu. Diese Reihenfolge ist nötig: Der neue Client spricht `/v4` (T2), die API muss zuerst laufen. `ECONOMY_LIVE` bleibt leer.
   Gut: Exit-Code 0, die Logzeile `migrate.sh: dump written to …`, danach die Release-Prüfung: `curl -s https://wobble-beach.gg/api/healthz` zeigt die neue `version` und `"cloud":true`, und `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://wobble-beach.gg/api/account/matches/tickets` antwortet `401`.
   Stopp: bei jedem anderen Exit-Code. `deploy.sh` hat dann schon zurückgerollt (siehe `docs/deploy.md`, „Datenbank-Migrationen“).

7. **Betreiberprüfungen 1 bis 4, 7, 9 und 10** ausführen. Stopp: bei einem falschen Ergebnis.

8. **Probe-Wiederherstellung auf Eve (Q10).** Mit dem Image aus Schritt 6, nie mit einem Image von Hand bauen (das verliert Rollback-Images, #1392). Die Probe verwendet eine **Kopie** des Journals, nie das Volume `wobble-beach_deletions`: Der Start hängt offene Löschungen an das Journal an. Das Kennwort `rehearsal` ist ein Wegwerfwert. Die Probe lief am 2026-11-26 auf Eve mit dem Image von 2da18b1bf (Entscheidungskommentar auf #1347): Jeder Unterschritt gab das gute Ergebnis, keiner musste geändert werden (`n` = 2 Profile, `m` = 1 Spielstand). Nicht geprobt sind ein gescheitertes Schließen, der Ausweg in R4 und `--write-late` mit echten späten Zeilen.
   1. Internes Netz anlegen: `docker network create --internal wobble-rehearsal`
   2. Wegwerf-Datenbank starten, mit demselben Image wie `db` in `deploy/docker-compose.yml`: `docker run -d --name wobble-rehearsal-db --network wobble-rehearsal -e POSTGRES_USER=wobble -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=wobble postgres:16-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139`. Ändert sich der Digest in der Compose-Datei, diesen übernehmen.
   3. Warten, bis sie bereit ist: `docker exec wobble-rehearsal-db pg_isready -U wobble -d wobble`. Gut: `accepting connections`.
   4. Dump aus Schritt 3 einspielen: `gzip -dc "$B/cutover-$TS.sql.gz" | docker exec -i wobble-rehearsal-db psql -q -v ON_ERROR_STOP=1 -U wobble -d wobble`. Gut: Exit-Code 0. Stopp: bei jedem Fehler.
   5. Journal-Kopie in ein eigenes Volume legen, beschreibbar für den Benutzer `node`: `docker volume create wobble-rehearsal-journal`, dann `docker run --rm -i --user root --entrypoint sh -v wobble-rehearsal-journal:/j wobble-beach-api:latest -c 'cat > /j/journal.jsonl && chown -R node:node /j' < "$B/cutover-$TS-journal.jsonl"`
   6. Migrationen anwenden: `docker run --rm --network wobble-rehearsal -e DATABASE_URL=postgres://wobble:rehearsal@wobble-rehearsal-db:5432/wobble wobble-beach-api:latest node dist/migrate.mjs`. Gut: Exit-Code 0; es wendet dieselben Migrationen an wie Schritt 6, auf demselben Datenstand. Stopp: bei einem Fehler.
   7. Profile im Dump zählen: `docker exec wobble-rehearsal-db psql -U wobble -d wobble -tAc "SELECT count(*) FROM account_collections c CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d WHERE d->>'key' LIKE 'profile:%' AND jsonb_typeof(d->'body') <> 'null'"`. Die Zahl als `n` notieren.
   8. Eine API mit Schalter starten, ohne veröffentlichten Port: `docker run -d --name wobble-rehearsal-api --network wobble-rehearsal -e DATABASE_URL=postgres://wobble:rehearsal@wobble-rehearsal-db:5432/wobble -e DELETION_JOURNAL_PATH=/var/lib/wobble-deletions/journal.jsonl -e MATCH_VERIFY=1 -e ECONOMY_LIVE=1 -v wobble-rehearsal-journal:/var/lib/wobble-deletions wobble-beach-api:latest`
   9. Das Log lesen: `docker logs wobble-rehearsal-api 2>&1 | grep -E 'economy|cloud and accounts locked'`. Gut: `economy opened: epoch 1, <n> profiles` mit `n` aus Unterschritt 7 (T1, PR #1527) und keine Zeile `cloud and accounts locked`. Stopp: bei einer anderen Zahl, bei `economy opening failed: …` oder bei einer Sperre.
   10. Drei Profile stichprobenartig vergleichen: `docker exec wobble-rehearsal-db psql -U wobble -d wobble -c "SELECT o.profile_id, o.gold, o.xp, d->'body'->>'gold' AS save_gold, d->'body'->>'xp' AS save_xp FROM economy_openings o JOIN account_collections c ON c.account_id = o.account_id CROSS JOIN LATERAL jsonb_array_elements(c.body::jsonb) d WHERE d->>'key' = 'stats:' || o.profile_id ORDER BY random() LIMIT 3"`. Gut: `gold` gleich `save_gold`, `xp` gleich `save_xp` (ein fehlender Wert im Spielstand zählt als 0). Tabelle aus Migration 037 (T1); Gold und XP liegen im Dokument `stats:<id>`, so auch in der Probe am 2026-11-26. Ein Profil ohne Dokument `stats:<id>` ergibt keine Zeile in diesem Vergleich; weniger als drei Zeilen sind dann kein Fehler. Stopp: bei einer Abweichung.
   11. Die Probe-API ohne Schalter neu starten: `docker rm -f wobble-rehearsal-api`, dann derselbe Befehl wie in Unterschritt 8 ohne `-e ECONOMY_LIVE=1`.
   12. Das Log lesen: `docker logs wobble-rehearsal-api 2>&1 | grep economy`. Gut: `economy closed: epoch 1, <m> saves written back`. `m` zählt Spielstände (Konten mit mindestens einem Profil), nicht Profile; `m` ist größer 0 und höchstens `n` aus Unterschritt 7. Stopp: bei `economy closing failed: …` oder ohne diese Zeile. Die Probe-API hat keine Neustart-Regel: Sie beendet sich dann mit Exit-Code 1 und bleibt aus (`docker inspect -f '{{.State.ExitCode}}' wobble-rehearsal-api` zeigt `1`). Aufräumen und den Fehler im Issue notieren.
   13. Aufräumen: `docker rm -f -v wobble-rehearsal-api wobble-rehearsal-db && docker volume rm wobble-rehearsal-journal && docker network rm wobble-rehearsal`. Gut: `docker ps -a --filter name=wobble-rehearsal -q` gibt nichts aus.
   Jeden Unterschritt, der vom Text abweicht, im Issue notieren und diesen Abschnitt korrigieren.

9. **Abgleichsbericht auf Produktion** (T4, PR #1536). Erst Betreiberprüfungen 5 und 11.
   `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs`
   Dann dieselben Zeilen als Datei: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --json > "$B/cutover-$TS-report.json"` (Modus 600 durch `umask 077` aus Schritt 2).
   Gut: Exit-Code 0 und die Zusammenfassung `economy-report: <n> profiles compared since <Zeitpunkt>; <d> differ in <r> rows (labels: …).` Der Zeitpunkt ist der aus Prüfung 5. Die Markierungen erklärt der Abschnitt „Abgleichbericht vor der Umstellung auf die Serverwirtschaft“ oben. `quest-gap` und `achievement-gap` sind erwartet: Vor dem Schalter sendet der Client keine Einlösungen an den Server. `held` ist nur ein Hinweis: Das gehaltene Gold zählt in `server`, allein erzeugt es keine Zeile. Meilensteingegenstände der Level gewährt der Client selbst (#1529 (b)); sie zählen beim Inventar in `server` wie Käufe. Stopp: bei `economy-report: no baseline yet`; zurück zu V2, dann Schritt 9 wiederholen. Wenige Zeilen sind kein Grund zum Stopp: Der Bericht enthält sehr wenige Matches (Q9).
   Der Maintainer liest die Zeilen mit `unexplained` und sagt Go oder No-Go. Stopp: ohne ausdrückliches Go.

10. **Sicherung von `deploy/.env`.**
    `cp deploy/.env "$B/cutover-$TS-env"`
    Gut: `ls -l "$B/cutover-$TS-env"` zeigt Modus `-rw-------`. Der Name beginnt mit `cutover-`: `deploy/deploy.sh` räumt nur `env-*` in diesem Ordner auf (behält 10), diese Sicherung bleibt also bis zum Löschen nach Q11. Stopp: wenn die Datei fehlt oder anderen Modus hat.

11. **Schalter setzen.** Nur mit dem ausdrücklichen Go des Maintainers aus Schritt 9 und nach Betreiberprüfung 8 (direkt davor). Stopp: ohne Go diesen Schritt nicht beginnen.
    Prüfen, ob die Zeile schon existiert: `grep -c '^ECONOMY_LIVE=' deploy/.env`. Bei `0`: `echo 'ECONOMY_LIVE=1' >> deploy/.env`. Bei `1`: `sed -i 's/^ECONOMY_LIVE=.*/ECONOMY_LIVE=1/' deploy/.env`.
    Gut: `grep -x 'ECONOMY_LIVE=1' deploy/.env` gibt genau diese Zeile aus. Stopp: bei keiner oder mehr als einer Zeile; die Sicherung aus Schritt 10 zurückkopieren.

12. **Nur `api` neu erstellen.**
    `docker compose -f deploy/docker-compose.yml up -d --no-deps api`
    Gut: `curl -s https://wobble-beach.gg/api/healthz` antwortet `200` mit `"cloud":true` und `"economy":"live"`. Das Feld `economy` gibt es nur mit `ECONOMY_LIVE=1` (#1530, `packages/server/src/routes/health.ts`, `docs/deploy.md` „Health-Route“). Ein bloßer Neustart übernimmt die Variable nicht. Stopp: bei einem anderen Status, `"cloud":false`, `"economy":"closed"` oder ohne Feld `economy`; Rücknahme ab R1.

13. **Prüfen, dass live an ist.** Eine gescheiterte oder aufgeschobene Eröffnung zeigt `/api/healthz` als `"economy":"closed"`; die API läuft dann geschlossen weiter. Erst `curl -s https://wobble-beach.gg/api/healthz`, gut: `"economy":"live"`. Dann die Ursache im Log (Logzeilen aus T1, PR #1527, und `main.ts`):
    `docker compose -f deploy/docker-compose.yml logs --since 10m api | grep -E 'economy (opened|live|opening failed|opening deferred|stays closed)'`
    Gut: `economy opened: epoch 1, <n> profiles`. `n` passt zur Zählung aus Schritt 8.7, plus Profile, die seit dem Dump dazukamen.
    Danach im angemeldeten Testgerät in den Entwicklerwerkzeugen die Antwort von `GET /api/account/economy/<Testprofil-ID>` lesen. Gut: `"live":true`, Gold und XP wie vor dem Schalter.
    Dann auf dem Testgerät ein Match gegen Bots starten. Ein Start mit Schalter wartet höchstens 1,5 s auf sein Ticket (#1540, PR #1542); nach kurzer Zeit erscheint dabei ein Spinner, Klicks und Tasten wirken nicht. Gut: das Match beginnt nach höchstens 1,5 s und zahlt am Ende Gold. Ein Match, das ohne Ticket beginnt, zahlt nichts. Stopp: wenn jeder Start ohne Gold endet; dann kommen keine Tickets an. Rücknahme ausführen.
    Stopp: bei `"economy":"closed"`, `economy opening failed: …`, `economy opening deferred: …` (Löschjournal nicht abgeglichen), `economy stays closed` oder `"live":false`. Die API läuft dann geschlossen (kein Schutz, kein 426). Rücknahme R1 bis R3 und die Ursache suchen.

14. **Alte Clients prüfen** (T2, PR #1524):
    `curl -s -o /dev/null -w '%{http_code}\n' -X PUT https://wobble-beach.gg/api/v3/account/saves`
    Gut: `426`. Stopp: bei jedem anderen Code, denn dann schreiben alte Tabs weiter Gold. Rücknahme ausführen.

15. **Eine Stunde beobachten.**
    - Fehler im Log (nicht geprüft, ob das Muster alle Fehlerzeilen trifft): `docker compose -f deploy/docker-compose.yml logs --since 1h api | grep -E '"status":5[0-9][0-9]|error'`. Gut: keine neuen Fehler gegenüber der Stunde vor dem Schalter.
    - Eröffnungen gleich Spielstand: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs` (T4). Gut: keine neuen `unexplained`-Zeilen.
    - Release-Prüfung wie in Schritt 6.
    - Testgerät: zweimal synchronisieren (T9, PR #1545). Gut: genau eine neue Revision. Zwei Revisionen heißen, dass T9 fehlt oder nicht wirkt.
    Stopp: bei einem dieser Fehler die Rücknahme ausführen.

### Rücknahme

Nur auf Entscheidung des Maintainers. Spieler behalten, was sie während des Schalters verdient haben (T6, PR #1543): Ein Start ohne `ECONOMY_LIVE` schließt die offene Epoche und schreibt die Sicht des Servers in die Spielstände. Den Start nicht über `deploy/deploy.sh` auslösen, sondern wie in R3.

- **R1** `deploy/.env` sichern: `( umask 077; cp deploy/.env /srv/wobble-beach/backups/rollback-$(date -u +%Y%m%dT%H%M%SZ)-env )`. Nicht `env-*`: Diese Namen räumt `deploy/deploy.sh` auf.
- **R2** Den Schalter entfernen: `sed -i '/^ECONOMY_LIVE=/d' deploy/.env`. Gut: `grep -c '^ECONOMY_LIVE=' deploy/.env` gibt `0` aus.
- **R3** Nur `api` neu erstellen: `docker compose -f deploy/docker-compose.yml up -d --no-deps api`
- **R4** Das Log prüfen, mit Zeitstempel: `docker compose -f deploy/docker-compose.yml logs -t --since 10m api | grep economy`. Gut: `economy closed: epoch 1, <m> saves written back` und `curl -s https://wobble-beach.gg/api/healthz` antwortet `200`. Ein späterer Start schreibt nichts mehr und loggt keine solche Zeile.
  - Bei `economy closing failed: <Ursache>; the epoch stays open and the API does not start until a boot closes it` beendet sich die API mit Exit-Code 1, und Docker startet sie immer wieder neu (`restart: unless-stopped`). Das sieht der Betreiber: `docker compose -f deploy/docker-compose.yml ps api` zeigt `Restarting`, `/api/healthz` antwortet nicht mit `200`. Das ist gewollt: Mit offener Epoche und ohne Schalter darf die API nicht laufen. Tun: die Ursache aus der Logzeile beheben (zum Beispiel eine nicht erreichbare Datenbank); der nächste Neustart schließt die Epoche dann selbst. Nicht neu deployen und das Journal nicht anfassen. Hält der Fehler an, entscheidet der Maintainer: entweder warten und beheben, oder die Sicherung aus R1 zurückkopieren und `api` wie in R3 neu erstellen. Dann läuft die API wieder mit Schalter, die Epoche bleibt offen; die Rücknahme wird später wiederholt. Dieser Ausweg ist vom Maintainer bestätigt (Entscheidung auf #1521), aber nicht geprobt.
  - Bei `economy closing (if an epoch is open) deferred: the deletion journal is not reconciled; the economy is not live` ist das Löschjournal nicht abgeglichen. Erst den Abschnitt „Separates Löschjournal und Wiederherstellung“ oben befolgen; der nächste Start schließt die Epoche.
- **R5** Frühestens 24 h nach der Zeile `economy closed: …` aus R4 (deren Zeitstempel im Log notieren) die späten Zeilen auflisten. Der Code prüft diese Frist nicht; der Betreiber wacht über sie. Späte Zeilen stammen von Tickets aus der Zeit mit Schalter, die der Client erst danach abschließt. Befehl: `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --late`. Gut: je Profil eine Zeile mit `late`, `late-written` oder `late-unopened`, dann `economy-report --late: <p> profiles with late rows not yet written back (gold <g>, xp <x>); …`. Mit `--json` dieselben Zeilen als JSON.
  Dann zurückschreiben (Q6): `docker compose -f deploy/docker-compose.yml exec -T api node dist/economy-report.mjs --write-late`. Gut: `economy-report --write-late: <p> profiles written back (gold <g>, xp <x>), <s> skipped (no longer in the save)`. Ein zweiter Lauf schreibt nichts mehr. Solange eine Epoche offen ist, verweigert der Befehl: `economy-report failed: epoch <n> is open: late rows exist only after the rollback closed it`; dann ist R4 nicht durchgelaufen.
  `late-unopened`-Zeilen (Profile, die erst während des Schalters synchronisiert wurden) listet `--late` auf, `--write-late` bezahlt sie nie (Entscheidung auf #1544, endgültig). Preis: Diese Profile verlieren bei einer Rücknahme ihr spätes Gold und ihre späten XP. Nicht von Hand nachbuchen.
- **R6** Eine zweite Umstellung braucht zuerst die Basislinie der Erfolge je Epoche (Q7). Ohne sie bleibt die Wirtschaft beim nächsten Start geschlossen, das Log sagt `economy stays closed (live: false): …` (T1, PR #1527).
- **R7** Nur bei beschädigten Daten und nur bis 14 Tage nach dem Dump (Q11): den Dump aus Schritt 3 nach dem Abschnitt „Separates Löschjournal und Wiederherstellung“ oben zurückspielen, mit dem **aktuellen** Journal, nie mit der Kopie aus Schritt 4. Danach die Migrationen anwenden wie beim normalen Start. Alle Schreibvorgänge seit dem Dump gehen verloren. Das Journal wird nie neu initialisiert. Nach 14 Tagen bleibt nur die Rücknahme per Zurückschreiben (R1 bis R5).

### Kopien löschen (Q11)

Spätestens am Löschtermin aus Schritt 5 (Datum des Dumps aus Schritt 3 plus 14 Tage, #1378). Danach gibt es keine Rücknahme per Restore (R7) mehr, R1 bis R5 bleiben möglich. `TS` ist der Zeitstempel aus Schritt 2.

- **L1** Auf Eve: `cd /srv/wobble-beach/backups && ls -l cutover-$TS* rollback-*-env 2>/dev/null`. Gut: die Liste zeigt nur Dateien dieser Umstellung: `cutover-$TS.sql.gz` (Dump), `cutover-$TS-journal.jsonl` (Journal-Kopie), `cutover-$TS-report.json` (Bericht mit Konto-IDs), `cutover-$TS-env` (Sicherung von `deploy/.env`) und, nach einer Rücknahme, `rollback-<Zeit>-env` aus R1.
- **L2** Auf Eve löschen: `rm -f cutover-$TS.sql.gz cutover-$TS-journal.jsonl cutover-$TS-report.json cutover-$TS-env rollback-*-env`. Gut: `ls cutover-$TS* rollback-*-env 2>/dev/null` gibt nichts aus. `pre-deploy-*`-Dumps aus Schritt 6 löscht `migrate.sh` nach 14 Tagen selbst.
- **L3** Auf dem Entwicklerrechner im Ordner aus Schritt 5: `rm -f cutover-$TS.sql.gz cutover-$TS-journal.jsonl`. Gut: `ls cutover-$TS* 2>/dev/null` gibt nichts aus. Weitere Kopien (Time Machine, Cloud-Ablage) gibt es nicht; liegen doch welche vor, dort ebenfalls löschen.
- **L4** Im Issue #1347 notieren: Datum der Löschung, auf Eve und außerhalb.
