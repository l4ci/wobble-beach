# Deploy

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Client, API und Postgres per Docker Compose, Edge-Modus: 80/443 und TLS gehören einem Edge-Caddy auf dem Host. `web` (Caddy) serviert `dist/` als Klartext-HTTP und publiziert nur `127.0.0.1:${WEB_PORT:-8092}`, `api` (Fastify samt Signaling, `packages/server`) nur `127.0.0.1:${API_PORT:-8093}`, `db` (Postgres 16) gar nichts. Der Edge-Caddy leitet `/api/*` ohne Präfix an den API-Port und alles andere an den Web-Port; `api` läuft mit `TRUST_PROXY=loopback,uniquelocal` (Liste von Proxy-Adressen, CIDRs oder den Namen `loopback`, `linklocal`, `uniquelocal`; `1` und `true` lehnt der Start ab): `req.ip` ist der nächste `X-Forwarded-For`-Eintrag, der nicht zu diesen Netzen gehört, ein vom Client gefälschter Header zählt nicht. Per-IP-Budgets schlüsseln IPv6 auf das /64. Der Client sichert Profile, Statistik und Streaks nur in die Cloud, wenn er mit `VITE_API_ORIGIN` gebaut wurde (Compose setzt `/api`, Build-Argument `API_ORIGIN`). Migrationen laufen beim Start von `api`; Updates, auch mit neuer Migration, laufen über `deploy/deploy.sh`, das vor dem Neuerstellen `deploy/migrate.sh` ausführt (Abschnitt „Datenbank-Migrationen“). Prüfen: `curl -X POST https://<domain>/api/devices` antwortet mit 201.

Voraussetzungen auf dem VPS: Docker mit Compose-Plugin, `git`, ein Edge-Caddy auf 80/443, DNS für `wobble-beach.gg` und `www.wobble-beach.gg` zeigt auf den VPS (Eve: IPv4 `46.62.212.243`; AAAA nur mit erreichbarer IPv6-Adresse). Der Edge-Caddy importiert das Snippet aus `deploy/caddy/wobble-beach.fun.caddy` (Kopie nach `/etc/caddy/`, dort `import wobble-beach.fun.caddy` im `Caddyfile`, danach Caddy neu laden). Es leitet `/api/*` ohne Präfix direkt an `127.0.0.1:8093` (API und Signaling, damit stimmt auch die Client-IP) und alles andere an `127.0.0.1:8092`.

Die öffentliche Origin ist `https://wobble-beach.gg`. `www.wobble-beach.gg` leitet auf Eve dauerhaft auf diese Adresse weiter; Pfad und Query bleiben erhalten. `wobble-beach.fun` und `www.wobble-beach.fun` zeigen per A- und AAAA-Eintrag auf Eve; das Edge-Snippet leitet sie dauerhaft auf `https://wobble-beach.gg` um, Pfad und Query bleiben erhalten. Der historische Snippet-Dateiname bleibt bestehen, weil Eves gemeinsam genutztes Caddyfile ihn importiert. Änderungen nur im Wobble-Snippet vornehmen, die vollständige Caddy-Konfiguration validieren und anschließend `edge-caddy` neu laden.

`PUBLIC_ORIGIN=https://wobble-beach.gg` und `SMTP_FROM="Wobble Beach <login@wobble-beach.gg>"` müssen in `deploy/.env` gesetzt sein. Resend benötigt eine eigene Verifikation der neuen Domain und einen Sending-Key, der sie freigibt. Nach einer Änderung der Umgebung den API-Container mit `docker compose -f deploy/docker-compose.yml up -d --no-deps api` neu erstellen; ein bloßer Neustart übernimmt keine neuen Variablen. Browser-Speicher und Cookies bleiben an ihre jeweilige Domain gebunden; beim Wechsel von `.fun` werden sie nicht migriert.

Die optionalen Anmelde-Limits stehen in `deploy/.env.example`; Regeln und Zeitfenster beschreibt [Konten](accounts.md). `AUTH_MAIL_ADDRESS_BUCKET_CAPACITY` begrenzt die eigene Registry der Mail-Buckets je Adresse, `AUTH_BUCKET_CAPACITY` die übrigen Konto-Buckets (je IP, globale Mail-Grenzen, Bestätigung und Sitzung). Beide haben unabhängig voneinander den Standard 10000 und die Obergrenze 1000000 Buckets. Compose reicht fehlende Werte als leere Zeichenfolge durch; der Server verwendet dann den Standard. Bestehende `deploy/.env`-Dateien, auch auf Eve, brauchen für die neue Adresskapazität keinen Eintrag. Ein Wert in `AUTH_BUCKET_CAPACITY` ändert die Adresskapazität nicht.

Ganzzahlige API-Umgebungswerte (Ports, Limits und Zeitfenster) dürfen nur Dezimalziffern `0` bis `9` enthalten; führende Nullen sind erlaubt. Leer oder nicht gesetzt bedeutet Standard. Vorzeichen, Leerzeichen, Dezimalpunkte, Exponenten wie `1e3` und Hexadezimalwerte wie `0x10` stoppen den Start. Die bisherigen Wertebereiche bleiben bestehen. Integer-Fehlermeldungen nennen die Variable und den erlaubten Bereich, ohne den eingegebenen Wert auszugeben.

Eine Sicherungskopie von `deploy/.env` gehört nie in den Checkout: Dort ist sie unversioniert und macht `git status` schmutzig (`.gitignore` ignoriert `deploy/.env.*` außer `deploy/.env.example`, aber die Datei läge trotzdem neben den Geheimnissen im Repository). Sicherungen unter `/srv/wobble-beach/backups` ablegen, mit Modus 600:

```
sudo install -d -m 700 /srv/wobble-beach/backups
( umask 077; cp deploy/.env /srv/wobble-beach/backups/env-$(date -u +%Y%m%d-%H%M%S) )
```

`deploy/deploy.sh` legt dort vor jeder eigenen Änderung an `deploy/.env` selbst eine Sicherung an. Nach der Ersteinrichtung per `up -d --build` ist `SIGNAL_BUILD_IDS` leer (Quick-Match-Schutz aus), bis das erste `deploy/deploy.sh` läuft.

Ersteinrichtung:

```
git clone <repo-url> /srv/wobble-beach/repo && cd /srv/wobble-beach/repo
cp deploy/.env.example deploy/.env      # eigenes POSTGRES_PASSWORD eintragen (deploy.sh lehnt leer und change-me ab), optional WEB_PORT und API_PORT ändern
docker compose -f deploy/docker-compose.yml up -d --build
curl -H "Host: wobble-beach.gg" http://127.0.0.1:8092/    # 200 mit index.html
curl -X POST http://127.0.0.1:8093/devices                 # 201: API läuft
```

Das Web-Image baut mit `pnpm build` (`deploy/Dockerfile.web`) und ohne `WB_DEBUG_HOOK`. Der Debug-Hook (`window.__wbDebug` mit Punkte-Fixtures) gehört nur in Test-Builds (`pnpm build:test`, `pnpm build:cloud:test`, `WB_DEBUG_HOOK=1`). Ein Release-Build ignoriert `?wbdebug=1`; `tests/unit/build/debug-hook-flag.test.ts` baut ohne Flag und prüft, dass die Fixtures fehlen. Setze `WB_DEBUG_HOOK` nie in `deploy/Dockerfile.web` oder in der Compose-Datei.

Update mit dem Ball-Spielstand-Upgrade:

```
git pull
docker compose -f deploy/docker-compose.yml build api web
docker compose -f deploy/docker-compose.yml up -d --no-deps api
# Erst nach Bereitschaft der v2-Spielstandrouten den neuen Client bereitstellen.
docker compose -f deploy/docker-compose.yml up -d --no-deps web
```

Die API mit v2-Spielstandunterstützung muss vor dem neuen Client laufen. Ältere Clients erhalten danach an den bisherigen Spielstandrouten `426 save-upgrade-required` und müssen neu laden; ihre lokalen Kopien bleiben erhalten. Sign-in, Geräteregistrierung und Signaling behalten ihre bisherigen Routen. Ein neuer Client an einem alten Server bekommt für v2 `404` und hält Änderungen lokal zurück.

Für die Farb-Kosmetik gilt dieselbe Reihenfolge: Der API-Container muss vor dem Web-Container neu gebaut und gestartet werden. Der neue Client spricht `/v4/sync` und `/v4/account/saves`; `/v3` antwortet gleich, bis die Serverwirtschaft live ist, dann wie die `v2`-Spielstandrouten mit `426 save-upgrade-required`, ohne gespeicherte Dokumente oder Revisionen zu ändern. Ein neuer Client an einem alten Server bekommt `404`, hält Änderungen lokal zurück und fällt nicht auf `/v2` zurück.

Nach dem Speichern neuer Ball-Ausrüstung darf die API nicht auf einen alten Spielstanddecoder zurückgerollt werden. Bei einem Präsentationsfehler nur die Darstellung zurücknehmen; der aktuelle Spielstanddecoder und die v2-Unterstützung in Client und API müssen erhalten bleiben. Alternativ ist eine koordinierte Datenwiederherstellung nötig. Ein altes API-Image könnte Besitz entfernen und verbrauchtes Gold wiederherstellen.

Für Updates ohne solchen Datenformatwechsel gilt `deploy/deploy.sh` (Abschnitt unten). Der frühere Rollback per `git checkout deploy-<datum>` entfällt; er ließ den Checkout losgelöst und brach das nächste `git pull`.

## Tägliche Sicherung

`deploy/backup.sh` ist die Vorlage für eine tägliche Sicherung: ein PostgreSQL-Custom-Dump (`pg_dump -Fc` aus `db`) und eine **separate**, nur gelesene Kopie des Löschjournals aus `api`. Beide bekommen denselben UTC-Zeitstempel im Namen (`backup-<UTC>-<Prozess-ID>.dump` und `backup-<UTC>-<Prozess-ID>-journal.jsonl`). Erst wird in `.partial` geschrieben, dann umbenannt. Ein abgebrochener Dump wird nicht als fertige Sicherung veröffentlicht. Das Skript erzeugt weder Container noch ein Journal und gibt weder Umgebungswerte noch die expandierte Compose-Konfiguration aus.

Vor dem Transfer verschlüsselt `age` jede Datei einzeln mit dem öffentlichen Empfänger aus der Konfiguration (`.age`). Der private **age**-Schlüssel bleibt ausschließlich auf dem Wiederherstellungsrechner, nie auf dem Host. Ohne Empfänger endet der Lauf mit Fehler; die lokalen Klartextkopien bleiben zum kontrollierten Nachholen erhalten. Nur die verschlüsselten Dateien gehen per SFTP im Batch-Modus über SSH durch das private Netz auf einen getrennten Speicher beim Maintainer. Jede Datei wird dort zuerst unter `.partial` hochgeladen und erst danach auf ihren endgültigen Namen umbenannt. Das Ziel benötigt nur SFTP, weder eine Shell noch `rsync`. Ziel, Zugang und Hostschlüssel bleiben ausschließlich außerhalb des Checkouts; ins Repository und in Issues/PRs gehören keine echten Zieldaten.

Jeder Lauf behält den **unverschlüsselten Datenbank-Dump und die unverschlüsselte Journal-Kopie** neben den `.age`-Dateien auf dem Host für `BACKUP_KEEP_DAYS` (Standard 14 Tage), bis die lokale Aufbewahrung sie entfernt. Das ist akzeptiert, weil der Host die produktive Datenbank und das aktuelle Journal bereits hält; das Backup-Verzeichnis hat Modus 700, neue Dateien Modus 600. Die Verschlüsselung schützt den Transport und den getrennten Speicher, nicht diese lokalen Kopien.

Nach erfolgreichem Transfer entfernt das Skript seine eigenen fertigen Dateien, die älter als `BACKUP_KEEP_DAYS` (Standard **14 Tage**) sind, anhand der Änderungszeit. `cutover-*`, `rollback-*`, `pre-deploy-*`, `env-*` und fremde Namen bleiben immer unberührt. Die Löschung läuft nur bei erfolgreichen Sicherungen; einen längeren Ausfall muss der Betreiber auch wegen alter lokaler Kopien beheben.

Mit `BACKUP_REMOTE_KEEP_DAYS` entfernt das Skript nach erfolgreichem Upload auch entfernte Sicherungen: 1–9999 setzt die Frist in Tagen, leer oder fehlend gilt **14 Tage** (#1378, #1867: die Dumps enthalten auch gelöschte Konten). Nur ein ausdrückliches `0` deaktiviert die Löschung; dann bleiben entfernte Dumps unbefristet liegen, und der Betreiber muss sie anders auf 14 Tage begrenzen. Nur exakte fertige Namen `backup-<UTC>-<Prozess-ID>.dump.age` und `backup-<UTC>-<Prozess-ID>-journal.jsonl.age` sind zulässig; ihr UTC-Zeitstempel bestimmt das Alter, nicht die entfernte Änderungszeit. Es listet ausschließlich das konfigurierte Zielverzeichnis und löscht ausgewählte Namen einzeln, ohne Wildcards. Der Backup-Zugang braucht deshalb standardmäßig auch Löschrechte; vor dem ersten Lauf mit dieser Version prüfen, sonst endet jeder Lauf nach dem Upload mit `remote retention remove failed`. Fehler beim Auflisten oder Löschen beenden den Lauf ohne Erfolgsmeldung; die gerade hochgeladenen Dateien bleiben erhalten. Eine eigene Frist höchstens 14 Tage lang wählen und Snapshots sowie weitere Kopien zusätzlich auf dem Speicher begrenzen (#1378). Die manuellen Cutover-Kopien behalten ihren eigenen Löschtermin; `pre-deploy-*` verwaltet weiterhin `migrate.sh`.

Der Maintainer ist für fehlgeschlagene oder ausgebliebene Läufe zuständig. Fehler nennen den betroffenen Schritt und Exit-Code und enden mit Exit-Code ungleich 0; sie stehen in `journalctl -u wobble-backup.service`; die lokalen fertigen Dateien bleiben bei einem Transferfehler erhalten. Optional meldet `BACKUP_DEADMAN_URL` nur einen vollständig erfolgreichen Lauf an einen externen Dead-Man-Check. Dessen Erwartungsintervall auf täglich mit Nachholreserve einstellen und den Maintainer als Empfänger hinterlegen. Ohne diesen Wert gibt es keine automatische Benachrichtigung; der Betreiber muss Timer und Journal täglich prüfen. Das ist keine allgemeine Monitoring-Einrichtung.

Installation (erst nach Merge gemeinsam mit dem Maintainer; die Vorlage selbst installiert nichts):

1. Auf dem Host `age`, OpenSSH-Client (mit `sftp`), `curl` und `flock` (util-linux) installieren; Docker Compose muss bereits funktionieren. Den öffentlichen age-Empfänger auf dem Wiederherstellungsrechner erzeugen und den privaten Schlüssel dort sicher verwahren. Für den Transfer einen eigenen, auf das Backup-Ziel beschränkten SSH-Zugang einrichten; dessen Authentisierungsschlüssel liegt geschützt auf dem Host und ist vom age-Entschlüsselungsschlüssel unabhängig.
2. `sudo install -m 600 -o root -g root deploy/backup.env.example /etc/wobble-beach-backup.env`. Werte nur in dieser Datei eintragen, ohne Shell-Ausdrücke (optionale doppelte Anführungszeichen sind erlaubt). Die Beispieldatei enthält nur Schlüsselnamen. `BACKUP_DIR` ist ein lokales Verzeichnis außerhalb des Checkouts, etwa `/srv/wobble-beach/backups`. Der Wert ist verpflichtend; leere, relative und auf das Wurzelverzeichnis aufgelöste Pfade werden abgelehnt. Ein vorhandenes Verzeichnis muss bereits Modus 700 haben: Das Skript ändert dessen Rechte nie. Ein fehlendes Verzeichnis wird mit Modus 700 angelegt. `BACKUP_KEEP_DAYS` leer bedeutet 14; `BACKUP_REMOTE_KEEP_DAYS` leer oder 0 deaktiviert die Remote-Retention. `BACKUP_TARGET` hat die Form `backup@nas.example:/backups/` (Platzhalter); der absolute Pfad bezieht sich auf die gegebenenfalls eingeschränkte SFTP-Sicht und muss bereits existieren. `BACKUP_SSH_KEY` und `BACKUP_KNOWN_HOSTS` sind absolute Pfade ohne Leerzeichen oder Shell-Sonderzeichen, z. B. `/etc/wobble-beach-backup/key` und `/etc/wobble-beach-backup/known_hosts`. `BACKUP_AGE_RECIPIENT` ist der öffentliche Empfänger, `BACKUP_DEADMAN_URL` optional. Nicht `source` verwenden.
3. Das separate `known_hosts` nach unabhängigem Vergleich des Hostschlüssels mit dem Betreiber des Speichers anlegen und root-eigen schützen; ein ungeprüftes `ssh-keyscan` allein bestätigt keinen Schlüssel. Der Lauf setzt `StrictHostKeyChecking=yes`, `BatchMode=yes` und ignoriert die allgemeine SSH-Konfiguration. Schlüsselwechsel kontrolliert prüfen, nicht die Prüfung abschalten.
4. Das in `BACKUP_DIR` eingetragene Verzeichnis anlegen, etwa `sudo install -d -m 700 /srv/wobble-beach/backups` (auf Eve: `/var/backups/wobble-beach`). `sudo install -m 644 deploy/wobble-backup.service deploy/wobble-backup.timer /etc/systemd/system/`. In der Service-Datei den Checkout-Pfad bei Bedarf anpassen. Die Konfiguration muss eine reguläre, root-eigene Datei mit Modus 600 außerhalb des Checkouts sein. `BACKUP_CONFIG_FILE` erlaubt einen anderen absoluten Konfigurationspfad unter denselben Regeln.
5. `sudo systemctl daemon-reload && sudo systemctl start wobble-backup.service`. Exit-Code und `sudo journalctl -u wobble-backup.service` prüfen, die beiden verschlüsselten Dateien auf dem Ziel bestätigen und einmal außerhalb des Hosts entschlüsseln. Erst danach `sudo systemctl enable --now wobble-backup.timer`. `systemctl list-timers wobble-backup.timer` muss den nächsten täglichen Lauf zeigen; `Persistent=true` holt einen verpassten Lauf nach. Der Lauf hält eine Kernel-Sperre auf `.backup.lock`; ein Prozessende gibt sie frei, die Datei darf liegen bleiben. Nach Erwerb der Sperre entfernt der nächste Start nur unvollständige `.partial`-Dateien mit den exakten Namen dieses Skripts. Normales Ende und HUP/INT/TERM räumen die unvollständige Datei dieses Laufs auf. Die Unit setzt nach 30 Minuten ein Startzeitlimit und beendet einen dann noch aktiven Lauf; SSH verwendet 30 Sekunden Verbindungsaufbau und Keepalives alle 30 Sekunden mit höchstens drei unbeantworteten Prüfungen. Ein Link, der keine Daten mehr voranbringt, bleibt damit nicht unbegrenzt aktiv.

Ein Deploy mit Migration braucht weiterhin den **zusätzlichen Pre-Deploy-Dump von `deploy/migrate.sh`** (Abschnitt „Datenbank-Migrationen“). Die tägliche Sicherung ersetzt diesen Schritt nicht; das Migrationsskript und sein gzip-Format bleiben unverändert.

### Dump zur Probe wiederherstellen

Auf einem kontrollierten Wiederherstellungsrechner einen ausgewählten `.dump.age` mit dem dort verwahrten age-Schlüssel entschlüsseln. Die unverschlüsselte Datei und Scratch-Datenbank enthalten Kontodaten: Zugriff beschränken, nach der Probe löschen. Die folgenden Befehle in einem privaten Arbeitsverzeichnis außerhalb des Checkouts ausführen. Beispiel ausschließlich mit Wegwerfwerten und einem eigenen Container, ohne Produktionsvolumes und ohne veröffentlichten Port:

```sh
umask 077
age --decrypt -i /secure/backup-identity.txt -o rehearsal.dump 'backup-<UTC>-<Prozess-ID>.dump.age'
docker run -d --name wobble-backup-scratch --network none \
  -e POSTGRES_USER=wobble -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=scratch postgres:16-alpine
# Vor dem Restore: pg_isready muss Exit 0 liefern.
docker exec wobble-backup-scratch pg_isready -U wobble -d scratch
docker exec -i wobble-backup-scratch pg_restore --exit-on-error --no-owner --no-privileges \
  -U wobble -d scratch < rehearsal.dump
docker exec wobble-backup-scratch psql -U wobble -d scratch -c 'SELECT count(*) FROM schema_migrations'
docker rm -f -v wobble-backup-scratch
rm rehearsal.dump
```

Danach für eine vollständige Startprobe Migrationen und Journal-Replay mit einer isolierten API und einer **Kopie des aktuellen Journals** prüfen, bevor irgendein Verkehr freigegeben wird; Ablauf und Sperrregeln stehen in [Kontobetrieb und Wiederherstellung](account-operations.md#separates-löschjournal-und-wiederherstellung). Eine alte Journal-Kopie neben dem Dump ist kein Ersatz für den aktuellen Widerrufsstand.

Restore-Nachweis: Am **2026-11-26 auf Eve** wurde die Probe aus dem Cutover-Runbook mit Kopien eines echten Dumps und des Journals in Wegwerf-Containern ausgeführt. Restore **Exit 0**, anschließend „no pending migrations“, Öffnen und Schließen der Wirtschaft geprüft und Scratch-Ressourcen entfernt; [Protokoll auf #1347](https://github.com/l4ci/wobble-beach/issues/1347#issuecomment-7186203294). Dauer des Restores: **not timed**. Diese Probe verwendete den damaligen gzip/SQL-Dump, nicht das neue age/Custom-Format. Den ersten verschlüsselten Backup-Lauf bei Installation wie oben separat prüfen; hier wird kein neuer Hostlauf behauptet.

Installations- und Restore-Nachweis des verschlüsselten Formats (#1581): Am **2026-11-26** wurden die Units auf Eve installiert; der erste Lauf von Hand (`systemctl start wobble-backup.service`) endete nach **7 s** mit Exit 0 und legte Dump (155 kB) und Journal-Kopie verschlüsselt auf dem Ziel ab, ohne `.partial`-Rest. Die Prüfsumme der Zieldatei stimmte mit der lokalen `.dump.age` überein. Der Dump wurde vom Ziel auf den Wiederherstellungsrechner geholt, dort vom Maintainer mit dem age-Schlüssel entschlüsselt (Prüfsumme gleich dem Klartext-Dump auf dem Host) und mit den Befehlen oben in `postgres:16-alpine` ohne Netzwerk eingespielt: `pg_restore` **Exit 0**, 36 Zeilen in `schema_migrations` und 35 Tabellen wie in der Produktion, **6 s** vom Containerstart bis zur Zählung. Scratch-Container, Klartext und Kopie wurden danach gelöscht. Das Löschjournal auf dem Host blieb unverändert (Änderungszeit und Prüfsumme wie vor dem Lauf); das Protokoll der Unit enthält keine Zugangsdaten. Der Dead-Man-Check meldete nach dem Lauf „up“; der Timer ist seit diesem Tag aktiv (täglich 03:00 UTC). Nicht geprüft: die vollständige Startprobe mit Journal-Replay für dieses Format, eine Remote-Löschung (noch keine Datei alt genug) und die Meldung eines ausgebliebenen Laufs.

## Datenbank-Migrationen

Migrationen sind SQL-Dateien in `packages/server/migrations/`, nur vorwärts, ohne Down-Pfad. `migrate()` wendet neue Dateien in Namensreihenfolge an, jede in einer eigenen Transaktion und unter einem Advisory-Lock. Zu jeder angewendeten Datei speichert `schema_migrations` eine SHA-256-Prüfsumme. Wurde eine angewendete Datei danach geändert, bricht `migrate()` vor jeder weiteren Änderung mit einem Fehler ab, der die Datei nennt. Zeilen aus der Zeit vor der Prüfsummenspalte (nach dem ersten Lauf dieser Version) erhalten ihre Prüfsumme aus der aktuellen Datei.

Regeln:

- Eine angewendete Migration nie ändern, auch nicht für Kommentare. Korrekturen kommen als neue Datei mit der nächsten Nummer.
- Expand und Contract in getrennten Releases. Release N darf nur erweitern: neue Tabellen, neue Spalten mit Default oder NULL, neue Indizes. Altes und neues API-Image müssen mit dem Schema nach Release N laufen, denn beim Update läuft kurz noch das alte Image. Löschen, Umbenennen und `SET NOT NULL` ohne Default folgen frühestens in Release N+1, wenn kein Image mehr die alte Form liest.
- Daten in der Migration nur ändern, wenn es sein muss, und dann so, dass ein Wiederholen nach Rollback derselben Transaktion dasselbe Ergebnis liefert.
- Migrationen dürfen das Löschjournal nie anlegen, ersetzen oder neu initialisieren. Das Journal liegt in einem eigenen Volume, nicht in der Datenbank.

Ablauf bei einem Update mit neuer Migration: `deploy/deploy.sh`, wie bei jedem Update (siehe „Skriptgesteuertes Deployment“). Das Skript arbeitet in dieser Reihenfolge: laufende Images als Rollback-Ziel taggen, `api` und `web` bauen, `deploy/migrate.sh` ausführen, dann neu erstellen und die Gesundheit prüfen. `--no-migrate` überspringt nur den Migrationsschritt.

Nicht vorher von Hand bauen. Mit dem containerd-Image-Store (Standard bei neuen Docker-29-Installationen) löscht ein Build, der `:latest` verschiebt, das Image des laufenden Containers, wenn es kein weiteres Tag trägt; der Container läuft weiter, aber `docker image inspect` und `docker tag` auf seine Image-ID scheitern („No such image“). Mit dem klassischen overlay2-Store bleibt das alte Image dagegen als ungetaggtes Image erhalten. Deshalb setzt `deploy.sh` die Rollback-Tags vor dem Build. Der frühere Ablauf hier (erst `docker compose build`, dann `deploy/migrate.sh`, dann `deploy.sh`) verlor auf Eve am 2026-11-13 und am 2026-11-22 so die Rollback-Images (#1392).

`deploy/migrate.sh` schreibt zuerst einen gzip-Dump (`pg_dump`, nur die Datenbank) nach `${BACKUP_DIR:-/srv/wobble-beach/backups}` und prüft ihn: `gzip -t` und die Schlusszeile `-- PostgreSQL database dump complete`, die `pg_dump` nur bei einem vollständigen Dump schreibt. Einem leeren oder abgebrochenen Dump fehlt diese Zeile; das Skript löscht die Datei dann und endet mit Code 3, bevor eine Migration läuft. Eine Größenprüfung reicht nicht, weil gzip auch aus leerer Eingabe etwa 20 Byte macht. Danach führt es `node dist/migrate.mjs` im neuen `api`-Image aus (das Laufzeit-Image hat weder `tsx` noch Quelldateien; `pnpm migrate` gilt nur im Entwicklungs-Checkout). Das Skript verlangt eine laufende, gesunde `db` und bricht sonst mit einer klaren Meldung ab. Es legt `db` nie an und erstellt sie nie neu. Schlägt eine Migration fehl, endet das Skript mit Fehlercode und einer Zeile, die die Datei nennt; die Datenbank bleibt unverändert, und der laufende `api`-Container bleibt auf dem alten Image. Scheitert schon die Prüfung von `db` oder der Dump, endet das Skript mit Code 3 und migriert nichts. `deploy.sh` meldet dann „Dump fehlgeschlagen“ oder „Migration fehlgeschlagen“ und bricht ab, bevor es `deploy/.env` ändert oder einen Container neu erstellt. Es setzt `:latest` wieder auf das laufende Image und entfernt die Rollback-Tags dieses Laufs, damit `deploy.sh rollback` weiter das Release davor erreicht. Danach die Ursache beheben und `deploy.sh` erneut ausführen.

Aufbewahrung: Da `deploy.sh` bei jedem Lauf `migrate.sh` ausführt, schreibt jedes Deployment einen Dump. Nach einem geprüften Dump dieses Laufs (noch vor der Migration) löscht `migrate.sh` jeden anderen Dump, der älter als 14 Tage ist (`KEEP_DUMP_DAYS`, nach Änderungszeit). Der Dump des aktuellen Laufs bleibt immer liegen. Gelöscht wird nur beim Deployment: Dumps, die älter als 14 Tage sind, verschwinden beim nächsten Deployment; zwischen zwei Deployments wird nichts gelöscht. `KEEP_DUMPS` (Standard 1) ist die Zahl der neuesten Dumps (nach dem Zeitstempel im Namen), die unabhängig vom Alter bleiben; ein höherer Wert hält Daten gelöschter Konten länger als 14 Tage. Kandidaten sind nur Dateien mit genau dem Namen `pre-deploy-JJJJMMTTTHHMMSSZ.sql.gz`; andere Dateien im Verzeichnis (etwa die `env-*`-Sicherungen von `deploy/.env`) bleiben unberührt. Ohne neuen Dump (Code 3) wird nichts gelöscht. Scheitert das Löschen, meldet das Skript eine Warnung und läuft weiter. Wohin Dumps sonst kopiert werden, regelt dieses Skript nicht.

Als eigener Schritt ist die Migration damit umgesetzt. Beim Start führt `api` `migrate()` weiter aus; nach dem Skript findet es nichts mehr zu tun. Wer das Skript überspringt und eine Migration schlägt fehl, sieht im Log `migration <datei>: failed, rolled back: …. The API does not start until this is fixed.`. Die Restart-Policy `unless-stopped` startet den Container dann weiter neu. Das ist bewusst nicht geändert: `on-failure` würde `api` nach einem Host-Neustart nicht zurückbringen.

Migration 015 (`015_drop_account_snapshots.sql`, #936) ist destruktiv und nur vorwärts: Sie löscht die Tabelle `account_snapshots` mit allen Zeilen. Ein älteres API-Image erwartet diese Tabelle und läuft danach nicht mehr; ein Rollback auf ein altes Image ist nach dem Lauf nicht möglich. Per Entscheidung des Maintainers ist vor diesem Deployment kein zusätzlicher Dump nötig; `deploy/migrate.sh` schreibt seinen Dump trotzdem wie gewohnt. Die Variablen `ACCOUNT_MAX_SNAPSHOTS` und `ACCOUNT_MAX_SNAPSHOT_BYTES` entfallen aus `deploy/docker-compose.yml`.

Rollback: Ein altes Image läuft mit dem neuen Schema, solange die Release-Regel eingehalten wurde (Ausnahme: Migration 015, siehe oben). Ein Datenrollback per Dump verliert alle Schreibvorgänge seit dem Dump. Vor einem Restore gelten die Schritte aus `docs/account-operations.md` (Anwendung stoppen, aktuelles Journal erhalten, nur die Datenbank zurückspielen).

Migration 019 (`019_match_verification.sql`, #1078 Slice 2) ist rein additiv: zwei neue Tabellen (`match_tickets`, `match_results`) mit Indizes, keine Änderung an bestehenden Tabellen. Sie läuft beim Start des `api`-Containers (oder vorher über `deploy/migrate.sh`). Ein altes Image läuft mit dem neuen Schema weiter.

Migration 020 (`020_match_endings.sql`, #1078 Slice 3) ist ebenfalls rein additiv: zehn leere Spalten (`checkpoints`, `ends`, `mutual`, `due_at`, `joined_at`, `seen`, `received`, `diverged`, `closing`, `evidence_at`) und ein Teilindex auf `match_tickets`; 019 bleibt unverändert. Ein altes Image ignoriert die Spalten.

Migration 038 (`038_devices_account_index.sql`, #1631) ist rein additiv: ein neuer Index `devices_account_id_idx` auf `devices(account_id)` für die Gerätezahl je Seite der Admin-Kontoliste, keine Änderung an Tabellen, Zeilen oder Constraints. Das Löschjournal bleibt unberührt. `CREATE INDEX` sperrt Schreibzugriffe auf `devices` nur für die Dauer des Aufbaus (gemessen: 14 ms bei 30 000 Geräten). Ein altes Image läuft mit dem Index weiter.

Migration 039 (`039_match_ticket_event.sql`, #1586) fügt die leere Spalte `event` und den Check `match_tickets_event_mode` hinzu. `ADD CONSTRAINT … CHECK` hält eine exklusive Sperre auf `match_tickets`, solange es alle Zeilen prüft. Das ist für diese Tabellengröße akzeptiert (#1662): Auf Eve lief 039 am 2026-11-28 bei 38 Tickets in höchstens 13 ms, und jede vorhandene Zeile hat `event IS NULL` und erfüllt den Check. Die Datei ist angewendet und bleibt unverändert, weil die Prüfsumme sonst das Deployment stoppt. Ein späterer Check auf einer großen Tabelle wird `NOT VALID` angelegt und mit `VALIDATE CONSTRAINT` in einer eigenen Datei geprüft.

Migration 040 (`040_devices_created_at_index.sql`, #1658) ist rein additiv: ein neuer Index `devices_created_at_idx` auf `devices(created_at)` für die Gerätezahl je Tag des Admin-Dashboards (`devicesPerDay`, letzte 30 Tage), keine Änderung an Tabellen, Zeilen oder Constraints. Das Löschjournal bleibt unberührt. Ohne Index liest die Abfrage die ganze Tabelle; mit Index nur die Geräte des Zeitfensters (gemessen bei 1 000 000 Geräten über drei Jahre: 16 ms ohne, 9 ms mit Index). `CREATE INDEX` sperrt Schreibzugriffe auf `devices` nur für die Dauer des Aufbaus (gemessen: 133 ms bei 1 000 000 Geräten; Eve hatte am 2026-11-29 110 Geräte). Ein altes Image läuft mit dem Index weiter.

Migration 043 (`043_referrals.sql`, #1703, „Freunde einladen“) ist additiv: zwei neue Tabellen (`referral_codes`, `referrals`), zwei leere Spalten `referral_code` und `referral_at` auf `devices` mit dem Check `devices_referral_together`, die neu angelegte Quellenprüfung von `ledger_entries` (die Liste aus 042 plus `referral`) und die Formprüfung `ledger_entries_referral`. Keine Zeile ändert sich; jede vorhandene Zeile erfüllt die Checks. Die Checks auf `ledger_entries` prüfen beim Anlegen alle Zeilen unter exklusiver Sperre, wie bei 042. Das Löschjournal bleibt unberührt. Ein altes Image läuft mit dem neuen Schema weiter, kennt aber die Quelle `referral` nicht.

Umgebung des `api`-Containers für die Einladungen (#1703), je leer = Standard: `REFERRAL_GOLD` (Gold je Seite, 200), `REFERRAL_GAMES` (geprüfte Spiele des eingeladenen Kontos bis zur Auszahlung, 3), `REFERRAL_TTL_DAYS` (Tage, die ein Gastgerät den ersten Code hält, 30). Ein Wert, der keine positive ganze Zahl ist, stoppt den Start der API. `deploy/docker-compose.yml` reicht die drei aus `deploy/.env` durch; eine Änderung greift erst, wenn der Container neu erstellt wird. Die Datenschutzseiten nennen 30 Tage: Bei einem anderen `REFERRAL_TTL_DAYS` den Text mit ändern. Routen und Regeln: `docs/accounts.md`, Abschnitt „Freunde einladen“.

### Match-Prüfung (`MATCH_VERIFY`, #1078 Slice 2 und 3)

Die Umgebungsvariable `MATCH_VERIFY` des `api`-Containers steuert die Routen `/account/matches/…` (Tickets, Beitritt, Ergebnisprüfung, Zwischenstände, Ticketstand, Ranked-Pass) und die Schattenbuch-Routen: nur der Wert `1` registriert sie, jeder andere Wert und die fehlende Variable lassen sie aus und die Routen antworten `404`. Nur mit `MATCH_VERIFY=1` läuft außerdem alle 30 s ein Durchlauf, der fällige Online-Tickets entscheidet. Standard im Code: aus. **Produktion: `MATCH_VERIFY=1`, auf Eve seit 2026-11-24 gesetzt.** Fehlt die Variable dort, scheitert die Ranked-Suche, und es entstehen keine neuen Ranked-Ergebnisse: Wertungen und Bestenliste bleiben stehen, ein Konto ohne Ranked-Ergebnis liest `{ "rating": null }` (`GET /account/rating` bleibt registriert). Der Client (#1329) nutzt sie für Online-Matches zweier angemeldeter Spieler: Ticket vor dem Handshake, Zwischenstände, Log und Ticketstand. Antwortet die Ticket-Route mit `404`, fragt er zehn Minuten lang nicht mehr nach und das Online-Match läuft wie ohne Prüfung. Die Ranked-Warteschlange (#1330) braucht die Routen: Ohne `MATCH_VERIFY=1` zeigt die Ranked-Karte einen Fehler, ein Ranked-Match ohne Prüfung gibt es nicht. `deploy/docker-compose.yml` reicht sie aus `deploy/.env` durch; ohne Eintrag dort bleibt sie leer und damit aus. Eine Änderung der Variable greift erst, wenn der Container neu erstellt wird. Beschreibung der Routen und Grenzen: `docs/accounts.md`, Abschnitt "Match-Tickets und Ergebnisprüfung".

`ECONOMY_LIVE` (#1346) gehört dazu: Nur der Wert `1` öffnet beim Start die Serverwirtschaft (#1347 T1) und lässt `GET /account/economy/:profileId` Zahlen ausliefern, und nur solange eine Epoche offen ist; sonst antwortet die Route `{ "live": false }`. Scheitert die Eröffnung, startet die API geschlossen und loggt den Grund. Prüfung nach der Umstellung, ein Befehl: `curl -s https://wobble-beach.gg/api/healthz` zeigt bei gesetztem Schalter `"economy":"live"` (offene Epoche) oder `"economy":"closed"` (Eröffnung gescheitert oder verschoben; Grund im Log der API). Standard: aus. Gesetzt wird er erst bei der Umstellung (#1347), auf Entscheidung des Betreibers, in `deploy/.env` mit anschließendem Neuerstellen des `api`-Containers. Beschreibung: `docs/accounts.md`, Abschnitt "Wirtschaft lesen". Mit offener Epoche zäunt er außerdem die Spielstände ein und schickt `/v3`-Clients `426` (Abschnitt "Spielstand-Zaun").

## Content-Security-Policy (report-only)

`deploy/deploy.sh` läuft auf Eve im Repository (`/srv/wobble-beach/repo`), nie in CI. Der Maintainer startet es von Hand; ein automatisches Deployment beim Merge gibt es bewusst nicht. Es gibt weder Umgebungswerte noch eine expandierte Compose-Konfiguration aus und fasst `db`, das Löschjournal-Volume und Caddy nicht an.

```sh
cd /srv/wobble-beach/repo
deploy/deploy.sh             # Standardablauf
deploy/deploy.sh --no-pull   # den ausgecheckten Stand deployen
deploy/deploy.sh --no-rollback  # bei Fehlschlag nichts zurücksetzen
deploy/deploy.sh --no-migrate   # ohne Dump und Migrationsschritt (deploy/migrate.sh)
deploy/deploy.sh rollback    # letztes Rollback-Image wieder starten (und Quick-Match-Liste dazu setzen)
deploy/deploy.sh edge-diff   # Edge-Snippet gegen das Repository vergleichen
```

Ablauf von `deploy`:

1. Bricht ab, wenn `db` nicht läuft, ein anderes Deployment läuft (Sperre `/tmp/wobble-beach-deploy.lock`) oder das Repository nicht auf `main` steht. Prüft vor Git- und Image-Änderungen, ob die Image-IDs aller laufenden `api`- und `web`-Container noch lokal auflösbar sind. Fehlt ein Image, bricht der Standardaufruf mit dem Dienstnamen ab, bevor er Tags setzt, baut, `deploy/.env` ändert oder Container neu erstellt. Mit `--no-rollback` meldet er stattdessen einmal je betroffenem Dienst `kein Rollback-Image` und fährt mit Build, Build-ID-Schreiben und Neuerstellen fort. Noch verfügbare Images erhalten weiterhin Rollback-Tags; Dienste ohne laufenden Container werden wie bisher ohne Rollback-Image angelegt.
2. Setzt `git tag deploy-<UTC-Zeitstempel>` auf den laufenden Stand, dann `git fetch` und `git merge --ff-only origin/main`. Kein Checkout, kein losgelöster HEAD.
3. Gibt den Images der laufenden `api`- und `web`-Container das zusätzliche Tag `rollback-<Zeitstempel>`. Die letzten 5 Tags je Image bleiben (`KEEP_ROLLBACK`).
4. Baut `api` und `web`. Scheitert der Build, läuft noch alles unverändert.
   Dann führt es `deploy/migrate.sh` aus (Dump, Migrationen im neuen `api`-Image; siehe „Datenbank-Migrationen“), außer mit `--no-migrate`. Scheitern Dump oder Migration, bricht es ab; die alten Container laufen weiter, `deploy/.env` bleibt unverändert, und die Rollback-Tags dieses Laufs fallen weg (siehe „Datenbank-Migrationen“).
   Danach liest das Skript die Build-ID des neuen Clients aus dem Web-Image (Datei `/etc/wobble-build-id`, gelesen mit `docker run --rm --entrypoint cat`; sie wird beim Build aus derselben `buildId()` in `vite.config.ts` erzeugt, kein zweiter Hash in der Shell) und schreibt sie als `SIGNAL_BUILD_IDS` in `deploy/.env`. Siehe „Quick-Match-Schutz bei Deployment und Rollback“ unten.
5. Erstellt erst `api`, dann `web` mit `up -d --no-deps --no-build` neu und wartet je bis zu 120 s (`HEALTH_TIMEOUT`) auf Docker-Status `healthy` plus HTTP-Prüfung: API `GET /healthz` antwortet 200, also antwortet die Datenbank (derselbe Pfad wie der Compose-Healthcheck), Web `GET /` antwortet 200.
6. Bei Fehlschlag setzt es die neu erstellten Dienste in umgekehrter Reihenfolge auf ihr `rollback-<Zeitstempel>`-Image zurück (`docker tag … :latest`, dann `up -d --no-deps --no-build --force-recreate`) und beendet sich mit Fehler. Angewendete Migrationen bleiben in der Datenbank; die Meldung sagt das. Vorher stellt es `SIGNAL_BUILD_IDS` auf die Build-ID des alten Web-Images zurück.
7. Nur nach einem erfolgreichen Deployment begrenzt es die `rollback-*`-Tags wie bisher auf `KEEP_ROLLBACK` (Standard: 5). Danach entfernt `docker builder prune -f --filter until=168h` ungenutzten Build-Cache, der älter als 7 Tage ist. Dieser Cache-Prune gilt hostweit: Auf Eve baut nur Wobble Images.

   `docker image prune -f --filter label=com.docker.compose.project=wobble-beach` entfernt anschließend nur ungetaggte, ungenutzte Images des Compose-Projekts `wobble-beach`; Images anderer Projekte wie woolf bleiben unangetastet.

   Scheitert ein Cleanup-Befehl, erscheint eine Warnung; das gesunde Deployment bleibt bestehen und der andere Cleanup-Befehl wird trotzdem versucht. Fehlgeschlagene Deployments und beide Rollback-Pfade führen keine Bereinigung aus. Es gibt keinen Cronjob oder systemd-Timer dafür.

Grenzen:

- Einstellungen in `deploy/.env` erreichen die API nur, wenn `deploy/docker-compose.yml` sie im Block `environment:` des Dienstes `api` durchreicht (`NAME: ${NAME:-}`). Eine Variable, die dort fehlt, wirkt nicht und meldet auch keinen Fehler. `tests/unit/deploy/env-wiring.test.ts` schlägt fehl, wenn die API-Konfiguration eine Variable liest, die Compose nicht durchreicht (außer `PORT` und `HOST`, mit Begründung im Test), oder wenn diese Datei eine `deploy/.env`-Variable nennt, die Compose nicht kennt. Eine neue Server-Variable gehört deshalb in Compose und in `deploy/.env.example`.
- Jedes Neuerstellen von `api` trennt alle Signaling-WebSockets. Kein Zero-Downtime, keine zweite Replik. Zu Zeiten mit wenigen offenen Räumen deployen.
- Der Rollback tauscht nur Images. Er macht Datenbank-Migrationen und gespeicherte Spielstände nicht rückgängig. Nach einem Datenformatwechsel (siehe oben, Ball-Ausrüstung, `/v3`) nicht auf ein altes API-Image zurück; stattdessen `--no-rollback` nutzen und vorwärts reparieren. Das Löschjournal wird nie angefasst; siehe [Kontobetrieb](account-operations.md).
- `deploy.sh` läuft als die Fassung von vor seinem eigenen `git pull` (Schritt 2). Ein Deployment, das einen neuen Schritt in `deploy.sh` mitbringt, führt diesen Schritt also noch nicht aus; erst der nächste Lauf tut es. Am 2026-11-24 lief so der Migrationsschritt samt Dump nicht; die Migrationen liefen beim Start des `api`-Containers.
- Die Gesundheitsprüfung nutzt die Route, die es heute gibt. Sobald die Health-Route aus #773 auf `main` liegt, die Funktion `service_healthy` in `deploy/deploy.sh` darauf umstellen.
- Der Rollback hängt von den lokalen Docker-Images ab. `docker image prune -a` löscht auch getaggte Images, die kein Container nutzt; danach gibt es kein Rollback-Image mehr.
- Die automatische Bereinigung verwendet kein `-a` und behält die aktuellen sowie die aufbewahrten Rollback-Images. Von Hand gesetzte Tags außerhalb von `rollback-*` werden nie automatisch entfernt; sie müssen bei Bedarf von Hand gelöscht werden. Der Projektname im Image-Filter entspricht `name: wobble-beach` in der Compose-Datei.

Beim Deployment von v0.14.0 auf Eve am 2026-11-13 lieferten die laufenden Container Image-IDs, die Docker nach vorherigen Rebuilds nicht mehr als Images auflösen konnte. Das damalige Skript brach beim Rollback-Tagging ab, auch mit `--no-rollback`. Der manuelle Fallback schrieb die Build-ID des neu gebauten Web-Images als `SIGNAL_BUILD_IDS` in `deploy/.env` und erstellte danach zuerst `api`, dann `web` neu (`docker compose -f deploy/docker-compose.yml up -d --no-deps --no-build --force-recreate api`, anschließend derselbe Befehl für `web`). Vor dem jeweils nächsten Schritt die Gesundheit des Dienstes prüfen. Mit dem korrigierten Skript deckt `deploy/deploy.sh --no-pull --no-rollback` diesen Fall ab. Am 2026-11-22 trat derselbe Fall nach dem damals dokumentierten Migrationsablauf auf, der vor `deploy.sh` baute; Ursache ist der containerd-Image-Store (siehe „Datenbank-Migrationen“). Seitdem führt `deploy.sh` die Migration selbst aus, nach dem Tagging. Ein Image-Rollback nach destruktiven Migrationen bleibt ausgeschlossen; es gelten die Grenzen oben.

### Quick-Match-Schutz bei Deployment und Rollback

Die Build-ID-Liste (`SIGNAL_BUILD_IDS`, siehe „Signaling sockets“) enthält nach jedem Deployment genau die ID des neu gebauten Clients. Das Skript schreibt sie mit einem Schreiber in `deploy/.env`. Gründe für diese Datei statt einer Umgebungsvariable nur für den Aufruf: Auch ein späteres manuelles `docker compose up -d api` behält den Wert, und der Wert bleibt nach einem Host-Neustart. Der Schreiber gibt keinen Wert aus, ersetzt nur diese eine Zeile, hält Modus 600 und legt vor jeder Änderung eine Sicherung unter `/srv/wobble-beach/backups` ab (Modus 600, die letzten 10 bleiben; Pfad per `ENV_BACKUP_DIR`). Ändert sich der Wert nicht, schreibt das Skript nichts.

- Folge: Ein Browser-Tab mit dem vorigen Build kann nach einem Deployment nicht mehr per Quick-Match suchen, bis er neu geladen ist (`bad-request`). Laufende Räume und Räume per Code sind nicht betroffen.
- `deploy/deploy.sh rollback` setzt die Liste auf die Build-ID des Web-Images, auf das es zurückrollt, bevor es `api` neu erstellt. So findet ein zurückgerollter Client weiter Quick-Match-Gegner. Trägt das Rollback-Image keine Build-ID (Images aus der Zeit vor dieser Änderung), leert das Skript die Liste und schreibt das in die Logzeile (`altes Image … SIGNAL_BUILD_IDS wird geleert`). Leer heißt: jede wohlgeformte ID ist erlaubt.
- Abschalten: `SIGNAL_BUILD_GUARD=off` in `deploy/.env`. Nur das Skript liest diese Variable (Compose reicht sie nicht durch). Bei jedem Deployment und Rollback leert es dann `SIGNAL_BUILD_IDS`. Standard ist an. Wieder einschalten: die Zeile entfernen oder auf `on` setzen; das nächste Deployment setzt die ID.
- **Unsicher im Produktionsbetrieb:** Mit `SIGNAL_BUILD_GUARD=off` oder leerem `SIGNAL_BUILD_IDS` dürfen Clients erfundene Build-IDs verwenden und damit die Quick-Match-Queue füllen (64 Schlüssel insgesamt, 2 je Adresse). Der API-Start verweigert diese Einstellung nicht. Den Schutz in Produktion eingeschaltet lassen; auch beim Rollback auf ein altes Image ohne Build-ID gilt dieses Risiko.
- Einen Wert von Hand in `SIGNAL_BUILD_IDS` zu setzen ist nicht vorgesehen; das nächste Deployment überschreibt ihn.
- Die Build-ID des laufenden Web-Images prüfen: `docker run --rm --entrypoint cat wobble-beach-web:latest /etc/wobble-build-id`. Sie steht auch im Client-Bundle (`grep -l <id> dist/assets/*.js` im Image unter `/srv/assets`).

### Edge-Snippet mit dem Repository vergleichen

Das Repository-Snippet `deploy/caddy/wobble-beach.fun.caddy` ist nur eine Vorlage; das laufende ist `/etc/caddy/wobble-beach.fun.caddy` auf Eve. Auf Eve vergleichen, ohne etwas zu ändern:

```sh
deploy/deploy.sh edge-diff
# oder von außen:
ssh eve 'cat /etc/caddy/wobble-beach.fun.caddy' | diff -u - deploy/caddy/wobble-beach.fun.caddy
```

Eine Abweichung ist kein Fehler des Repositorys, solange der Maintainer sie nicht klärt. Das Skript ändert Caddy nie. Änderungen am Snippet bleiben eine Handarbeit: Datei kopieren, die vollständige Caddy-Konfiguration validieren, `edge-caddy` neu laden (nur das Wobble-Snippet anfassen, das Caddyfile gehört auch einem anderen Projekt).

### Edge-Logging und Ausnahmen außerhalb des Snippets (#1401)

- Das Snippet hat einen Site-Block für die zwei alten Namen. Ein Site-Block ohne `log` hält seine Hosts aus dem Standard-Zugriffslog des Edge heraus, auch beim automatischen Port-80-Redirect.
- Am 2026-11-23 wurden zwei Änderungen außerhalb des Snippets gemacht: Im globalen Block des gemeinsamen `/etc/caddy/Caddyfile` steht `log default { exclude http.log.access }`, damit Anfragen für Hosts ohne Site-Block (nackte IP, Scanner-Subdomains) nicht geloggt werden. `/srv/woolf/edge/compose.yaml` begrenzt das Log des Edge-Containers auf json-file, 10 MiB × 3 Dateien.
- Beide Dateien gehören zum Repository des anderen Projekts; dessen nächster Push oder Sync kann sie überschreiben. Die Änderungen müssen dort übernommen werden.
- Prüfen:

```sh
docker inspect edge-caddy --format '{{json .HostConfig.LogConfig}}'
docker exec edge-caddy caddy adapt --config /etc/caddy/Caddyfile | grep -c '"http.log.access"'
```

### Client-Adresse: `trusted_proxies` am Edge prüfen (#1867)

Die Limits pro Adresse (Quick-Match, Preview, Kontingente) lesen die Client-Adresse aus `X-Forwarded-For`. Die Kette hält nur, wenn jede Stufe nur ihrem Vorgänger glaubt: Der Edge-Caddy setzt `X-Forwarded-For` aus der TCP-Gegenstelle, der `web`-Caddy glaubt privaten Adressen (`trusted_proxies static private_ranges` in `deploy/Caddyfile`), die API glaubt `TRUST_PROXY=loopback,uniquelocal`. Zwei Bedingungen liegen außerhalb dieses Repositorys und prüft nichts automatisch:

- Das gemeinsame `/etc/caddy/Caddyfile` (anderes Projekt) darf kein globales `trusted_proxies` setzen, das öffentliche Adressen einschließt. Sonst übernimmt der Edge ein gefälschtes `X-Forwarded-For` vom Client.
- `web` und `api` dürfen nur auf Loopback lauschen. Sonst erreicht ein Client `web` direkt aus dem Netz und setzt die Adresse selbst.

Nach jeder Änderung am gemeinsamen Caddyfile oder an `WEB_PORT`/`API_PORT` und vor jedem Release auf Eve prüfen:

```sh
# 1. Edge: Gut: keine Ausgabe. Gibt es eine Zeile, darf sie nur private Bereiche nennen (10.0.0.0/8, 172.16.0.0/12,
#    192.168.0.0/16, 127.0.0.0/8, fc00::/7, ::1/128). Stopp bei 0.0.0.0/0, ::/0 oder einem öffentlichen Bereich.
docker exec edge-caddy caddy adapt --config /etc/caddy/Caddyfile | grep -o '"trusted_proxies":{[^}]*}'
# 2. Ports: Gut: genau die Zeilen 127.0.0.1:8092 und 127.0.0.1:8093 (bzw. WEB_PORT/API_PORT), keine mit 0.0.0.0, [::] oder *.
ss -ltn | grep -E ':(8092|8093)\b'
```

Ein Stopp in Schritt 1 wird im Repository des anderen Projekts behoben, nicht hier; das gemeinsame Caddyfile ändert dieses Repository nie. Ein Stopp in Schritt 2 heißt: die Port-Bindung in `deploy/docker-compose.yml` und `deploy/.env` prüfen und `api`/`web` neu erstellen.

## CI

`.github/workflows/ci.yml` läuft bei jedem Pull Request und bei Pushes auf `main`, ohne Secrets (läuft deshalb auch für Forks, Berechtigung nur `contents: read`):

- `check`: `pnpm check` (Typecheck, `gen:docs --check`, `gen:not-found --check`, `gen:legal --check`, Unit-Tests, Build, Server-Typecheck und -Tests).
- `audit`: `pnpm audit --audit-level=high`.
- `images`: `docker compose build api web` mit Platzhalter-`POSTGRES_PASSWORD` (nur für den Build nötig).
- `scripts`: `bash -n` und `shellcheck` für `deploy/deploy.sh`.

Nicht in CI: das ganze Gate (`pnpm gate`: Playwright visual und engines, UI-Bibliothek, Accounts, Assets, Integrationstests mit Postgres). Es läuft lokal. Die Referenzbilder entstehen auf macOS; auf den Ubuntu-Runnern weichen die Pixel ab (Lauf 43084324548: 366 Vergleiche außerhalb der Toleranz 0.1 %), und der Runner ist zu langsam. CI führt `check`, shellcheck, `audit` und die Image-Builds aus.

## Content-Security-Policy and security headers

`deploy/Caddyfile` (web) and the edge snippet send the same enforced `Content-Security-Policy`. There is no report-only policy any more. `tests/unit/deploy/csp.test.ts` fails if the two values differ, if the script hashes do not match the inline scripts, or if a header goes missing. Both files also send `X-Frame-Options: DENY`, `Permissions-Policy` (camera, microphone, geolocation, payment, usb, serial, bluetooth, hid, midi, display-capture off; tilt, gamepad and fullscreen stay on) and `Cross-Origin-Opener-Policy: same-origin`.

What the page needs:

- Scripts: the bundled module `/assets/*.js` (`'self'`) plus two inline scripts, allowed by hash: the boot loading screen in `index.html` (also copied into `de/` and `en/`) and the language switch in `public/404.html`. No `eval`. If you edit either inline script, the hash changes: the unit test then fails; compute the new `sha256-` value (base64 of the SHA-256 of the script text between the tags) and put it into both Caddy files.
- Releasing a changed inline script: visitors get one `Content-Security-Policy` header (checked with `curl -sI https://wobble-beach.gg/` on 2026-11-22), and the edge snippet's `header` block sets it on every response, so the value in the snippet on Eve is the one that counts. `deploy/deploy.sh` never touches the edge. After `deploy.sh` has recreated `web`, put the new `sha256-` value into the Wobble snippet on the host (`/etc/caddy/wobble-beach.fun.caddy`), validate the full Caddy configuration and reload `edge-caddy`. Until then the page still loads and the game works, but the boot screen shows an empty loading line and the browser console reports a CSP error. For the switch only, the host snippet may list the old and the new hash side by side; the repository files carry just the current one, because `tests/unit/deploy/csp.test.ts` expects exactly one hash per inline script. Afterwards `deploy/deploy.sh edge-diff` shows no difference.
- Styles: `style="..."` attributes in screen templates (about 34 in `src/ui/screens/*.ts`, plus inline SVG fills in `main-menu.ts`). This needs `style-src 'unsafe-inline'`. To drop it, move the attributes into CSS classes or custom properties set through CSSOM.
- Fonts are self-hosted (`src/styles/fonts/`, licences next to the files); no Google origin is needed. The CSP names no Google origin: `style-src 'self' 'unsafe-inline'` and `font-src 'self'`. `tests/visual/csp-fonts.spec.ts` loads the built game (`dist` and `dist-cloud`) under the snippet's policy and fails on any violation or missing font.
- Images: ball thumbnails are `canvas.toDataURL()` in `<img src>` (`render/ball-styles.ts`), so `img-src data:`.
- Network: `connect-src 'self' wss://wobble-beach.gg` covers `/api/*` and the signaling WebSocket. WebRTC STUN/TURN is not governed by CSP.
- Not governed: the JSON export is a `blob:` download link; credit links are plain navigation.

Not set: `includeSubDomains` on HSTS. Add it only after the operator confirms that every subdomain of `wobble-beach.gg` serves HTTPS.

## Request limits and timeouts

- Body size: both Caddy layers cap request bodies on `/api/*` at 4 MB (`request_body { max_size 4MB }`). The largest API body is the account save at 3 MiB (`ACCOUNT_BODY_BYTES`), so the cap sits above it. The API keeps its own, tighter per-route limits.
- Web container (`deploy/Caddyfile`): global `servers { timeouts { read_header 10s  read_body 60s  idle 2m } }`. There is no `write` timeout, so the signaling WebSocket stays open (the API pings every 10 s).
- Edge snippet: `reverse_proxy` to the API uses `dial_timeout 5s` and `response_header_timeout 30s`. The WebSocket upgrade answers at once, so this does not touch signaling. Header, read and idle timeouts are global Caddy server options. They belong to the host's shared Caddyfile, which another project owns, so the snippet does not set them. Decision (2026-11-11, #781): leave the host's global timeouts as they are; only the Wobble snippet changes.

## Link previews for room links

Social networks that scrape `https://wobble-beach.gg/de/?room=CODE` or `/en/?room=CODE` get a playful challenge that names the host (the same for `/es/`, `/it/`, `/fr/`, `/pl/`, `/tr/` and `/da/`; the text is German for German hosts and English for everyone else). Old `/?room=CODE` links still work. The web container's Caddy (`deploy/Caddyfile`, matcher `@preview`) sends requests to `/` and the eight language paths (`/de/ /en/ /es/ /it/ /fr/ /pl/ /tr/ /da/`) with a `room` query and a known crawler User-Agent to `GET /preview?room=CODE&path=/de/` (with the requested path). The API accepts only `/` or one of the public language paths for `og:url`; other values fall back to `/`. Everyone else gets the normal SPA. The edge Caddy needs no change. Client IP on this hop: edge Caddy -> web Caddy -> API. The web Caddy's global `servers { trusted_proxies static private_ranges }` makes it keep the edge's `X-Forwarded-For` (and append the edge address) instead of replacing it with the edge address, so the API's per-IP `/preview` budget (`previewPerMinutePerIp`) sees the real crawler IP. Without it every crawler shares one bucket and anyone can exhaust it. The API must trust both private hops: `TRUST_PROXY=loopback,uniquelocal` (the list form from #718). With the old `TRUST_PROXY=1` the API would read the edge address as the client, so switch to the list before or together with this change. `tests/deploy/language-entries.mjs` asserts the header reaches the upstream.

- The host's name and UI language travel in the signaling `create` message and live only as long as the room. Unknown, expired, quick-match and nameless rooms get the generic challenge in English.
- Add a crawler to the User-Agent list in `@preview` when a network does not show the preview.
- Check locally: `curl -A facebookexternalhit/1.1 'http://127.0.0.1:8092/de/?room=CODE'` returns the preview HTML. The same URL with a browser User-Agent returns `index.html`.
- Roll out by recreating the `web` and `api` containers. Chat apps cache previews, so test with a fresh code or a debugger such as opengraph.xyz.


## Quick-match limits

Weekly events require the event-capable signaling server before the client is published. Deploy the API first: it must answer `event-info` with the canonical versioned descriptor and server time, separate event quick-match buckets, and preserve event descriptors in code rooms and reconnects. Then deploy the client. An old server leaves event online actions unavailable with a visible update-required message; bot play still works. The normal playlist remains compatible. Catalogue v1 is a frozen schedule: change catalogue identity/version for future rule or schedule changes, never silently reinterpret existing weeks.

The API bounds the quick-match queue (`packages/server/src/config.ts`, env overrides in `deploy/.env`):

- `SIGNAL_QUICK_KEYS` (default 64): distinct build ids that may wait at once. Beyond it a new listing gets `queue-full`.
- `SIGNAL_QUICK_PER_IP` (default 2): listings one client address may hold at once. A third gets `queue-full`. Joining a listing does not count. The address is the one the API sees (`X-Forwarded-For` from the edge Caddy).
- The `quick` message accepts only a build id of 12 lowercase hex characters (the client's `buildId`). Anything else gets `bad-request`.

Trade-off: players behind one shared address (CGNAT, office, school) share the cap of 2 listings. The client does not retry on `queue-full`. Raise `SIGNAL_QUICK_PER_IP` if such networks report failed quick matches. Recreate the `api` container to apply it.

## Anonymous quotas

Anyone can register a device (`POST /devices`, 10 per hour per IPv4 address or IPv6 /64), so the API bounds what unauthenticated clients can hold. Overrides go in `deploy/.env`; recreate the `api` container to apply them.

### Inactive anonymous devices

- `MAX_DEVICES` (default 50000): devices in total. Beyond it registration answers 507.
- `UNUSED_DEVICE_DAYS` (default 30): an anonymous device is deleted after this many days without an authenticated request, including its documents and tombstones. The API checks at start and then every hour. Devices linked to an account never expire. Existing devices receive a full grace period when migration 047 adds the activity timestamp.
- An additional fixed budget of 1000 registrations per day is shared by an IPv4 /24 or IPv6 /48, including IPv4-mapped addresses. The first request starts a 24-hour window. Exceeding it returns 429 with `Retry-After`; the per-address hourly budget still applies. Budgets live in bounded process memory and reset on restart; replicas have independent budgets. At 10000 tracked networks, new networks skip only this extra budget until a tracked window expires; existing network budgets, the hourly address limit and `MAX_DEVICES` still apply.
- Registration emits a `device-capacity-warning` at 80% of `MAX_DEVICES`, once per process until a later registration observes occupancy below the mark. The warning contains only the count and limit.

Trade-off: after 30 inactive days, a guest gets 401 on the next sync and a fresh device on the next page load. The guest’s local browser save remains playable; the old cloud copy is removed. Raise `UNUSED_DEVICE_DAYS` to be more lenient. A broad network budget can also delay unrelated new guests on the same prefix; it reduces address rotation abuse without identifying a party across unrelated networks.

### Shared replays

A share (`POST /replays/share`) is at most 512 KiB, lives 30 days and costs a device 10 per hour. Devices are free, so two more ceilings apply:

- `MAX_SHARED_BYTES` (default 268435456, 256 MiB): bytes of all stored shares together. Expired rows not yet purged count, since they still use disk. Beyond it a share answers 507 `quota`; the hourly purge frees space.
- `SHARE_BYTES_PER_DAY_PER_IP` (default 16777216, 16 MiB): bytes one client address may share per 24 hours (a fixed window, kept in memory, cleared by an API restart). Beyond it a share answers 429 `share-quota`. IPv6 addresses count per /64, like the other per-address limits.

Trade-off: players behind one shared address share the 16 MiB. That is 32 shares of the maximum size, or hundreds of typical ones. Migration `010_shared_replay_bytes.sql` adds a `bytes` column to `shared_replays` and fills it for existing rows.

### Signaling sockets

- `SIGNAL_SOCKETS_PER_IP` (default 50): open `/signal` sockets one client address may hold. The next upgrade gets 429 until one closes. A normal player holds one socket. IPv6 socket ownership counts per /56, aggregating all 256 /64 networks in that prefix. IPv4-mapped IPv6 counts with its IPv4 address. Connect, message, join and TURN budgets still count per /64.
- `SIGNAL_SOCKETS_TOTAL` (default 2000): open `/signal` sockets in all. The next upgrade gets 429 until one closes.
- At 80% of `SIGNAL_SOCKETS_TOTAL` (1600 sockets with the default), new upgrades are admitted only while the address holds fewer than 2 sockets, or fewer than `SIGNAL_SOCKETS_PER_IP` if that is lower. The same IPv6 /56 grouping applies. Existing sockets stay open. Below the mark the ordinary per-address cap applies again. This leaves capacity for more addresses as the pool fills; it does not guarantee admission when the global cap is reached. The ratio and pressure cap are constants (`SIGNAL_SOCKET_HIGH_WATER_RATIO`, `SIGNAL_SOCKET_PRESSURE_PER_IP`). Shared networks (CGNAT, office, school) and clients sharing an IPv6 /56 can open only two sockets under pressure.
- Open files: every socket uses one file descriptor. The compose file sets `ulimits: nofile` of 8192 (soft and hard) on `api`. Node 22 raises its soft limit to the hard limit at start, so the hard limit is the one that counts. Keep it well above `SIGNAL_SOCKETS_TOTAL` plus the database pool (`PG_POOL_MAX`) and headroom; a unit test checks the default cap against the file.
- `SIGNAL_BUILD_IDS` (unset by default; `deploy/deploy.sh` sets it, do not edit it by hand): the build id of the deployed client (12 lowercase hex), only the current one. When set, `quick` with any other build id is refused with `bad-request` and takes no queue slot. When empty, any well-formed id is accepted. Every deploy and every rollback sets it (see "Quick-Match-Schutz bei Deployment und Rollback" above). A browser tab on the previous build cannot quick-match until it reloads. Switch the guard off with `SIGNAL_BUILD_GUARD=off` in `deploy/.env`.
- Seats: `room` and `joined` carry a secret `seat` token. A seat freed because its socket closed is held for 60 seconds for the player who held it; a `join` without the token gets `full`. A `leave` message frees the seat at once. The hold applies only while the host has said a match runs (`{"t":"match","running":true}`, sent when the match starts). In a lobby (`running:false`, sent when the room opens) a freed seat can be taken at once. A host that never sends the message (previous build) keeps the hold always.
- Liveness: the API pings every `/signal` socket every 10 seconds. A socket that sends nothing and does not answer the next ping is terminated, and its room partner hears `peer-left`. Browsers answer pings on their own. A paired running match (`match.running:true` from the host) is exempt from idle expiry while both ends answer. The ping interval is a constant (`SIGNAL_PING_MS`).
- A socket in no room that sends nothing for 5 minutes (`SIGNAL_IDLE_MS`, the same time a one-member room lives) is closed with code 1000 `idle`.
- A silent pair that starts no match and never relays a signal expires after `SIGNAL_IDLE_MS` (5 minutes): both sockets receive `expired` and close with code 1000 `room expired`. The timer sweeps every 10 seconds; create/join/quick and other room reads can sweep earlier. Pairing refreshes room activity; ping/pong and unrelated messages do not. After the first successful signal relay, a pair stays exempt even with `running:false`: its WebRTC link can still be active while waiting for a code-room start or a rematch. Keeping the room lets a later match reconnect under the same code and seat token. A finished match that never relayed gets a fresh idle window. One-member rooms still expire after the idle time.

Boundary: match state is declared by the host, and a signal relay is not proof of a working WebRTC link. A client claiming a running match, or any pair that relayed a signal, can still retain sockets. Their count is bounded by the same admission cap: at most 50 sockets (25 pairs) per IPv4 address or IPv6 /56 with default limits, including pending upgrades. New upgrades under pressure use the two-socket cap; existing sockets are retained. This bounds quiet pairs by count rather than lifetime, preserving live WebRTC links through long quiet periods. Multiple /56 prefixes still have independent allowances. Expiry targets silent pairs without cutting linked peers. Global concurrent-upgrade count overshoot and quick-match queue hardening are separate concerns.

## Language entry documents

`pnpm build` and `pnpm build:cloud` generate a root entry plus a real `<lang>/index.html` document for each public language (`de en es it pl fr tr da`). Each localized response contains its translated head before JavaScript runs, its own canonical URL and reciprocal alternatives for all eight languages (`x-default` points to `/`). Room queries and screen fragments never enter the canonical URL. Translation metadata comes from the existing language tables through `src/config/language-meta.ts`.

The browser-free registry in `packages/shared/src/languages.ts` (re-exported by `src/i18n/registry.ts`) is the source for public language codes, their own names and entry paths. It registers `de`, `en`, `es`, `it`, `pl`, `fr`, `tr` and `da`; only entries with `public: true` are selectable, detected from browser preferences or emitted by Vite. `complete` means the catalogue has the full German key set; it does not publish it. All eight entries are public since 2026-11-19 (#1109), published without the screen-fit pass by the maintainer's decision. A unit test checks every complete catalogue against the German key set. No entry is emitted while its `public` flag is false. Browser detection reads the whole `navigator.languages` preference list in order (since slice 2), falling back to `navigator.language` when the list is empty. For example, `["fr", "de"]` selects German while French is unpublished. Startup preloading uses the same list.

Login and deletion-link requests carry the effective UI language as optional `lang` metadata. The API selects only public registry entries and forwards that choice to the SMTP copy map (`packages/server/src/mail-copy.ts`). Every account mail is in exactly one language: subject, branded HTML and plain text. Requests without the field (older clients) get the fallback language, English; accounts store no language on the server.

To publish a further catalogue, add its loader, metadata and login email copy mapping, set `complete: true`, check it through the UI library’s locale preview, and after the fit check and maintainer approval set `public: true`, and rebuild the API and both web bundles. Before publishing those new entries, extend `deploy/Caddyfile`'s `@index path` matcher with each enabled `/<code>/` and `/<code>/index.html` so HTML keeps `no-cache`. Extend `@preview path` for the same codes when enabling crawler previews; API preview path validation and client `roomLink` derive their language directories from the public registry, so they need no separate allow-list update; the signaling preview copy must support them too. Caddy's `file_server` supplies the trailing-slash redirect once the directory exists. Rebuild/recreate the `web` container with the updated Caddyfile and bundles through the normal deploy process; the edge Caddy needs no change. The `@index` matcher that keeps HTML `no-cache` is part of the web container's `deploy/Caddyfile` (not the edge snippet), so it ships with the rebuild. The eight paths are enabled in `deploy/Caddyfile`; see the release step at the end of this document.

Vite keeps `base: './'`: the root document also works under a hosting subpath such as `/dist/index.html`. Nested language entries refer to `../assets/` and parent icons. Caddy redirects `/de`, `/en` and the six other language paths to their trailing-slash directories, preserving the query, and serves all entry documents with `Cache-Control: no-cache`. Hashed `/assets/*` retain immutable caching. The unhashed public files `/og-image.png`, `/favicon.svg`, `/favicon-32.png` and `/apple-touch-icon.png` get `Cache-Control: public, max-age=86400, must-revalidate` (one day, then revalidate via ETag). Changes to the Caddyfile need a rebuild of the `web` container. Unknown server paths return 404 with the static `404.html` (copied from `public/`, generated by `scripts/gen-not-found.mjs`; the web container's `handle_errors` block, the 404 page itself exists in German and English only: it follows the `/de/` or `/en/` prefix, else the browser language, so a visitor under `/es/…` sees German or English, never an empty page). Responses from `/api/*` come from the API and are unchanged. An unknown screen route (`#/foo`) shows the in-game 404 screen (`m-notfound`) instead. Screen routes live in the fragment.

Imprint and privacy (#1378) are static pages too: `/impressum/` and `/datenschutz/` (German, the binding text), `/imprint/` and `/privacy/` (English translation, with a line that the German text governs). `scripts/gen-legal.mjs` (`pnpm gen:legal`, checked by `pnpm check`) writes them into `public/` from the text modules `src/i18n/legal/de.ts` and `en.ts`, with `src/styles/legal.css` inlined and no script, so they open without JavaScript under the CSP above. Caddy redirects the paths without the trailing slash and serves them with `Cache-Control: no-cache` (`@legal`). Onboarding (every step, before a profile exists), Settings › About and the account tab link to them; German links to the German pages, every other language to the English ones. Open points of the draft are marked `[PRÜFEN: …]`; `tests/unit/ui/legal/open-points.test.ts` fails while one is left.

Run the production configuration smoke locally (use a port allocated to your worker). `pnpm test:deploy:build` builds into its own folder and runs it; the gate runs it as step `deploy` (`pnpm test:suites` includes it) for changes under `deploy/`, the language registry, the build's language entries and `src/i18n`:

```sh
PORT=20200 pnpm test:deploy:build
# or, with an existing build in dist/:
pnpm build && PORT=20200 pnpm test:deploy
```

`pnpm test:deploy` also runs `tests/deploy/caddyfile-mutation.mjs`: it removes the last registry language from the `@index` and then from the `@preview` path list of a copy of the Caddyfile and expects the smoke to fail each time. The checkout path may hold a space (`root * "{$WEB_ROOT:/srv}"`). The languages come from `packages/shared/src/languages.ts`, so a new public language is covered without editing the test. The preview upstream takes any free port, so no `SIGNAL_PORT` is needed. The smoke starts an isolated native Caddy, or a disposable `caddy:2-alpine` Docker container, against the actual `deploy/Caddyfile` and `dist/`. It checks redirects, delivered localized HTML in a JavaScript-disabled browser, asset status/MIME, caching and language-aware crawler rewrites. Its local preview upstream is a routing probe; `pnpm -F @wobble/server test test/preview.test.ts` separately checks the API's real preview HTML and requested-path validation. The smoke removes its own container/process on exit. `LANGUAGE_DIST=dist-cloud` selects the cloud build. Optional `WEB_ROOT` and `API_UPSTREAM` Caddy environment variables support this local smoke; production defaults remain `/srv` and `api:3000`.

## TURN relay

Der optionale coturn-Service auf Eve ergänzt die direkten ICE-Pfade. Host- und srflx-Kandidaten behalten ihre normale Priorität; TURN ist der Fallback, wenn mDNS oder NAT-Hairpinning den direkten Weg verhindern. Signaling und Spielprotokoll bleiben gleich. Die folgenden Schritte führt der Maintainer nach dem Merge auf Eve aus.

1. In `deploy/.env` `TURN_EXTERNAL_IP` auf Eves öffentliche IPv4 setzen. Ein privates Shared Secret erzeugen und direkt in die Datei schreiben, ohne es auszugeben:

   ```sh
   umask 077
   printf '\nTURN_SECRET=%s\n' "$(openssl rand -hex 32)" >> deploy/.env
   chmod 600 deploy/.env
   ```

   Einen bestehenden `TURN_SECRET`-Eintrag vorher entfernen. Die API startet nicht, wenn `TURN_SECRET` gesetzt ist, aber kürzer als 32 Hex-Zeichen oder nicht hexadezimal (`openssl rand -hex 32` erfüllt das). API und coturn beziehen dasselbe Secret aus dieser Datei. Es gehört weder ins Repository noch in `VITE_`-Variablen oder einen Client-Build. `docker compose config` nie ohne `--quiet` oder `--services` weitergeben: die expandierte Konfiguration enthält Secrets.

2. In der Firewall **3478/UDP**, **3478/TCP** und **49160–49999/UDP** (840 Ports) öffnen, und zwar vor dem Neuerstellen von coturn (Reihenfolge: erst Firewall, dann `up -d --force-recreate coturn`); coturn läuft im Host-Netz (`network_mode: host`) und bindet diese Ports direkt auf der in `TURN_EXTERNAL_IP` genannten öffentlichen IPv4; Docker veröffentlicht keine Ports. So bleibt die Peer-Adresse eines zweiten Relay-Teilnehmers auf demselben Server öffentlich und fällt nicht in die gesperrten privaten Bereiche. Damit kann ein Relay-Peer auch andere UDP-Dienste auf Eves öffentlicher IPv4 erreichen; dort lauscht außer coturn kein UDP-Dienst, und das muss so bleiben (`ss -lun` auf Eve prüfen). `--denied-peer-ip=$TURN_EXTERNAL_IP` ist keine Lösung: auf einer lokalen coturn-4.18-Instanz sperrt es auch den Datenaustausch zwischen zwei Allokationen desselben Servers (`error 403` bei `CreatePermission`), also das normale Relaying (#708). Caddy verarbeitet weiterhin nur HTTP/WebSocket auf 80/443. Das bestehende Repository-Snippet `deploy/caddy/wobble-beach.fun.caddy` leitet `/api/ice` bereits als `/ice` zur API; keine zusätzliche Caddy-Route und kein TURN-Proxy sind nötig. TURN über TLS/443 ist hier nicht eingerichtet.

3. Relay starten und die Konfiguration prüfen:

   ```sh
   docker compose -f deploy/docker-compose.yml --profile turn config --quiet
   docker compose -f deploy/docker-compose.yml --profile turn up -d coturn
   ```

   Das Secret steht nicht in der coturn-Kommandozeile (`ps`, `docker inspect` Config.Cmd). Der Entrypoint liest `TURN_SECRET` aus `deploy/.env`, schreibt `static-auth-secret=…` nach `/run/coturn/secret.conf` (tmpfs, umask 077) und startet `turnserver -c /run/coturn/secret.conf` (ohne `-n`, das jede Konfigurationsdatei ignoriert; `--config-file` kennt coturn 4.18 nicht). Nach einem Secret-Wechsel `api` und `coturn` neu erstellen (`up -d --force-recreate`). Prüfen: `docker inspect` zeigt in `Config.Cmd` kein Secret. Nach einer Änderung am coturn-Befehl den Container bewusst neu erstellen (`up -d --force-recreate coturn`), den Befehl vorher mit „coturn-Start lokal prüfen“ unten testen und danach Schritt 5 wiederholen.

   Der Service startet ohne `TURN_SECRET` oder `TURN_EXTERNAL_IP` nicht. Er erlaubt UDP-Relay-Endpunkte, auch wenn der Client über TCP/3478 ankommt. Private, lokale und Multicast-Peer-Adressen sind gesperrt, damit der öffentliche Relay keinen Zugang zum internen Netz eröffnet; dazu kommen die reservierten IPv4-Bereiche 192.0.0.0/24, 198.18.0.0/15 und 240.0.0.0/4 (#1867). Ein Eintrag `--denied-peer-ip=::` darf nicht dazukommen: coturn 4.18 sperrt damit jeden IPv4-Peer (#437). Pro Quoten-Identität (dem stabilen Suffix des Usernames) sind 2 Allokationen erlaubt, etwa für UDP- und TCP-TURN eines Browsers, insgesamt 200 (100 Adress-Identitäten). Der Portbereich 49160 bis 49999 hat 840 Ports, eine Allokation belegt einen Port; der Gesamtwert liegt weit darunter, damit der Pool nicht leerläuft. Das Limit der API von 2000 Signalling-Sockets und die heutige Nutzung (wenige Spieler) liegen weit darunter. Der Signaling-Server stellt Credentials nur für beide belegten Sitze aus: nach mindestens zehn Sekunden Paarung oder nach dem ersten vom Server weitergeleiteten Signal (`ready`, Angebot oder Antwort) des P2P-Handshakes; eine bloße `turn`-Anfrage ist kein Nachweis. Der Client fragt beim Paaren einmal an, bevor das erste Angebot fließt; es sendet davor ein inertes `ready`, das der Server als Nachweis zählt; sonst gilt die Mindestdauer von zehn Sekunden. Das gilt auch für Event-Räume; ein noch nicht gestartetes Event erlaubt diesen ersten Handshake nur bis `EVENT_ADMISSION_GRACE_MS` (45 Sekunden nach Event-Ende), laufende Event-Matches behalten ihren Reconnect-Pfad.

   Sein Credential-Ledger begrenzt die Adressen mit gültigem Username auf **100 insgesamt** (`TURN_ADDRESSES_TOTAL`); das separate Ausgabe-Ledger erlaubt höchstens **4 neue Usernames je Adresse pro rollender Stunde** (`TURN_USERS_PER_ADDRESS`, `TURN_ADDRESS_WINDOW_MS`, Höchstwert aus #1014). Eine Adresse erneuert ihr Credential also für Revanche oder späte Wiederverbindung; die Allokationen bleiben durch die stabile Quota-Identität begrenzt. Weniger als **100 Adressen** können die 200 Relay-Allokationen nicht füllen, egal wie oft sie erneuern. Der Username hat die Form `Ablaufzeit:HMAC-Adresse`; der HMAC-SHA256-Suffix enthält keine Klartext-Adresse und bleibt bei derselben Adresse und demselben Server-Secret über Erneuerungen und API-Neustarts stabil. coturn 4.18 entfernt für `--user-quota=2` die Ablaufzeit und begrenzt damit auch alte, weiter erneuerte Allokationen derselben Adresse zusammen auf zwei. Viele Spieler hinter einer gemeinsamen NAT-Adresse teilen diese beiden Allokationen und die vier Ausgaben je Stunde; erneute Verbindungen können deshalb STUN-only bleiben.

   Ablauf, Verlassen und Neuerstellen eines Raums setzen das Stundenbudget nicht zurück. Credentials laufen nach **300 Sekunden** ab (`TURN_TTL_SECONDS`); ein früh verlassener Sitz kann sofort keine neuen Credentials mehr beziehen und sein bereits ausgestellter REST-Username erlaubt spätestens nach fünf Minuten keine neue Allokation mehr. coturn-Refresh auf einer bereits offenen Allokation nutzt weiter den gespeicherten Schlüssel; der kurze Username-Ablauf beendet keine laufenden Relay-Matches. Ein bekanntes Credential derselben Adresse kann per `turnUser` wiederverwendet werden, solange mindestens die halbe TTL bleibt; der Hinweis ersetzt keine Live-Mitgliedschaft.

   Jeder durch eine Quote abgelehnte Versuch schreibt einen Zähler ins Serverlog, ohne Adresse oder Credential. Bei leerem Pool antwortet `turn` mit `turnUnavailable: 'global'`; das Adressbudget wird als `address` gemeldet. Der Client zeigt bei beiden Quoten einen Hinweis und versucht STUN. Meldet der Browser ein TURN-ICE-Ereignis mit Code 486 (Allokationsquote), zeigt er denselben Hinweis und verwirft das gecachte Credential; die direkten STUN-Kandidaten bleiben aktiv. Ein API-Neustart leert beide Ledger; zuvor ausgestellte REST-Credentials bleiben bei coturn bis zum Ablauf gültig.

   **Echte Relay-Belegung (#1066).** coturn lässt Allokationen über den Ablauf des Credentials hinaus erneuern, das Ledger unterschätzt also die Belegung. Darum startet coturn mit `--prometheus` (Port 9641, Metrik `turn_total_allocations`), und der API-Container liest sie über `TURN_METRICS_URL=http://host.docker.internal:9641/metrics` (alle 5 s). Ab `--total-quota` (200, `TURN_RELAY_ALLOCATIONS_MAX`) stellt die API für neue Adressen keine Credentials mehr aus (`turnUnavailable: 'global'`, der Client nimmt den Relay-voll-Pfad); bereits gültige Credentials werden weiter wiederverwendet. Ist die Metrik leer, nicht erreichbar oder älter als 20 s, entscheidet allein das Ledger. Das Adresslimit (#1014) bleibt unverändert. coturn bindet die Metrik mit `--prometheus-address=${TURN_METRICS_ADDRESS:-172.17.0.1}` (unterstützt vom gepinnten Image 4.18.0-r0, geprüft mit `turnserver --help`) nur auf das Gateway der Docker-Bridge, nicht auf alle Schnittstellen; nur Container erreichen sie über `host.docker.internal`. Weicht das Bridge-Gateway auf Eve ab (`docker network inspect bridge`), `TURN_METRICS_ADDRESS` setzen. Nach dem Deploy prüfen: `curl -s http://172.17.0.1:9641/metrics | grep turn_total_allocations` auf Eve, und von außen (anderer Rechner) `nc -zv <Eve-IP> 9641` muss scheitern, und im API-Log darf bei Betrieb keine Dauerablehnung `turn-refused` mit `reason: global` stehen. Ohne aktive Allokation gibt coturn `turn_total_allocations` gar nicht aus; dann entscheidet das Ledger, das ist erwartet.

   **Host-Firewall.** Auf Eve blockt ufw (`INPUT`-Policy `DROP`) auch Verkehr aus dem Compose-Netz zum Bridge-Gateway. Ohne Freigabe erreicht der API-Container die Metrik nicht (Timeout) und fällt still auf das Ledger zurück. Das Subnetz des Compose-Netzes zeigt `docker network inspect wobble-beach_default -f '{{range .IPAM.Config}}{{.Subnet}}{{end}}'` (auf Eve `172.20.0.0/16`). Freigabe, nur für diesen Port und dieses Ziel:

   ```sh
   sudo ufw allow from 172.20.0.0/16 to 172.17.0.1 port 9641 proto tcp comment "wobble api to coturn metrics"
   ```

   Prüfen aus dem API-Container (nicht nur vom Host): `docker exec wobble-beach-api-1 node -e "fetch('http://host.docker.internal:9641/metrics',{signal:AbortSignal.timeout(4000)}).then(r=>console.log(r.status)).catch(e=>console.log(e.name))"` muss `200` ausgeben. Ändert sich das Subnetz (Netz neu angelegt), die Regel anpassen.

   **Credential-Budget und tatsächliche Belegung bleiben getrennt:** coturn behält 200 gleichzeitige Allokationen und seine bisherigen Bandbreitenlimits. Das API-Limit von 100 Adressen mit gültigen Credentials passt dazu (200 / 2 Allokationen je Adressidentität), misst aber keine weiter erneuerten Allokationen nach Credential-Ablauf. Bei bereits durch mindestens 100 Adressen belegtem Relay kann die API daher neue Credentials ausstellen, bevor der Browser die tatsächliche Quote erkennt. Browser melden Code 486 nicht überall zuverlässig. Eine genaue Belegungserkennung vor der Ausgabe braucht zusätzliche coturn-Telemetrie; sie gehört in ein Folge-Issue. Es gibt hier weder automatische Relay-Neustarts noch permanente Kapazitätsreservierungen.

   Der Bereich liegt im Linux-Standardbereich für ephemere Ports (32768 bis 60999); mit `network_mode: host` kann ein anderer Prozess einen Port darin halten, coturn überspringt ihn dann, und die nutzbare Zahl sinkt leicht (Host-sysctl bleibt unverändert).

   `--max-bps=80000` bedeutet **80000 Bytes/s je Richtung** (640 kbit/s), nicht 80 kbit/s. Es gilt je Allokation (coturn-Session) und zählt Eingang und Ausgang getrennt (`turnserver --help`, 4.18). `--bps-capacity=16000000` (alle Sessions zusammen, 16 MB/s oder 128 Mbit/s) hält die Obergrenze von vor der Erweiterung (80 × 200000). Ohne diesen Wert könnten 840 Allokationen bei 200000 Bytes/s je Session über 160 MB/s ziehen. coturn 4.18 reserviert `--max-bps` je Allokation aus der Kapazität, unabhängig vom tatsächlichen Verkehr: mit `--max-bps=200000` lehnte der lokale Test ab der 81. Allokation alles mit `error 486` ab. Darum gilt `--total-quota` ≤ Kapazität ÷ `--max-bps` (16000000 ÷ 80000 = 200). Gemessen am 2026-11-11 lokal (Chromium, zwei Kontexte, direkte Verbindung, `getStats()` des Transports in 1-s-Fenstern, plus 4 Byte ChannelData-Kopf je Paket): ein laufendes Online-Match sendet und empfängt stabil rund 15,3 kB/s je Richtung (Spitze 15,7 kB/s, rund 99 Pakete/s); ein Verbindungsabbruch mit neuem Link zeigte keine höhere Spitze. Mit 36 Byte je Paket (Send/Data-Indication) wären es 19,3 kB/s. `--max-bps=80000` liegt über dem Vierfachen der Spitze. Die Messung kam nicht über einen echten TURN-Relay; nach dem Deploy mit einem Relay-Match prüfen, dass nichts gedrosselt wird. Siehe [coturn-Optionen](https://github.com/coturn/coturn/blob/master/README.turnserver).

4. In `deploy/.env` den Relay bewerben:

   ```dotenv
   TURN_URLS=turn:wobble-beach.gg:3478?transport=udp,turn:wobble-beach.gg:3478?transport=tcp
   ```

   Danach `api` mit `docker compose -f deploy/docker-compose.yml up -d --build --no-deps api` neu erstellen und den Client wie oben aktualisieren. `GET /api/ice` liefert ausschließlich STUN, mit `Cache-Control: no-store` und weiterhin **6 Abrufen je Minute und IP**. `joined` und `peer-joined` melden die Paarung ohne Credentials. Anschließend liefert die `turn`-Antwort zum Handshake-Start pro Sitz eine TURN-Konfiguration mit zeitlich begrenztem Username mit stabilem, schlüsselgebundenem Adress-Suffix und abgeleitetem HMAC-SHA1-Passwort, gültig für **300 Sekunden**. Solange mindestens 150 Sekunden bleiben, wird das Sitz-Credential wiederverwendet. Ein `turnUser`-Hinweis kann nur einen bekannten, ausreichend lang gültigen Username derselben Adresse wiederverwenden; er ersetzt keine Raum-Mitgliedschaft. Bei ausgeschöpftem Budget fehlt das `ice`-Feld und der Client verwendet STUN; `turnUnavailable: 'global'` meldet einen leeren globalen Credential-Pool. Bereits offene alte Tabs erhalten bei neuen Verbindungsversuchen ab dem Deploy ebenfalls nur STUN; laufende Relay-Verbindungen bleiben bestehen. Es gibt keine Übergangsphase für `/ice`.

   Beim Reconnect über einen bestehenden Mitglieds-Socket verwendet der Client sein Credential weiter. Unter **150 Sekunden** Restlaufzeit fragt er mit `turn` nach und wartet höchstens **2000 ms** innerhalb seiner verbleibenden Verbindungsfrist. Währenddessen puffert er Signale; ohne Antwort fährt er mit STUN fort. Ein neuer Socket fordert sein Credential nach dem erneuten Belegen des reservierten Sitzes mit `turn` zum Handshake-Start an. Die bestehende **15000-ms**-Verbindungsfrist (bei Quick Match ab dem Pairing) bleibt bestehen.

5. **Von einem Rechner außerhalb Eves** zwei Testclients über Signaling in einem gemeinsamen Raum pairen und die kurzlebigen `username`/`credential` aus dessen `joined`- oder `peer-joined`-Nachricht für einen Reichweitentest mit installiertem coturn verwenden:

   ```sh
   turnutils_uclient -v -c -m 1 -n 10 -e '<eigene-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   # Zusätzlich den Client-zu-TURN-TCP-Pfad prüfen, mit frischen Zugangsdaten:
   turnutils_uclient -v -c -m 1 -n 10 -t -e '<eigene-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   # Berechtigung für einen öffentlichen Peer (eigene öffentliche IPv4), wieder mit frischen Zugangsdaten:
   turnutils_uclient -v -c -m 1 -n 3 -e '<eigene-public-IPv4>' -r 3480 -p 3478 -u '<username>' -w '<credential>' '<Eve-public-IPv4>'
   ```

   Für jeden Lauf einen freien Allokationsplatz unter einem Signaling-Credential verwenden und `-c -m 1` beibehalten (höchstens vier gültige Usernames je Adresse; wiederholtes Pairing umgeht das Limit nicht): ein Username darf höchstens 2 Allokationen halten, und ein Lauf von `turnutils_uclient` belegt beide (RTP und RTCP). Ohne `-e` oder `-y` tut das Programm nichts; `-y` (Client-zu-Client) belegt vier Allokationen und endet mit `error 486`. Darum `-e` verwenden. Ein zweiter Lauf mit denselben Daten endet ebenfalls mit `error 486`. Allokationen, `channel bind` und der Datenaustausch zwischen den Testclients müssen erfolgreich sein; `error 403` bei `channel bind` zeigt eine gesperrte Peer-Adresse. Ein `docker compose exec coturn ...` auf Eve allein prüft die externe Firewall nicht. Anschließend das zuvor fehlgeschlagene Quick Match auf dem betroffenen LAN wiederholen: Spielstart vor der Frist und `[net] connected (quick), candidate pair: relay` bestätigen den Fallback. Auf einem funktionierenden direkten Netz weiterhin `host` oder `srflx` erwarten. Bei einer Änderung der TTL zusätzlich eine Relay-Session länger als die TTL laufen lassen und prüfen, dass der Allokations-Refresh weiter klappt. Diese Live-Prüfungen erfolgen nach dem Deploy durch den Maintainer; sie werden vom lokalen Merge-Gate nicht abgedeckt.

Bei einem Fehler nennt die fünfte Konsolenzeile angebotene STUN-/TURN-Einträge, Quelle (`signal` oder `fallback`; ältere Berichte auch `api`) und gesammelte Relay-Kandidaten je Seite. `turn x1` mit `local 0` bedeutet: angeboten, aber lokal kein Relay-Kandidat gesammelt. `turn unavailable` zeigt STUN-only. Der anonyme `/connect-failures`-Bericht enthält eine kompakte, höchstens 64 Zeichen lange Entsprechung; URLs und Zugangsdaten werden nicht berichtet. Die Route nimmt höchstens zwei Berichte je Minute und Client-Adresse (IPv6 je /64) sowie zehn insgesamt an. Abgewiesene Wiederholungen einer Adresse verbrauchen kein weiteres globales Budget; die Adresszähler liegen nur im Arbeitsspeicher.

**TURN-Quotenentscheidung (#1868):** Die bestehende Grenze bleibt bei 100 Adressen mit noch gültigem Credential und vier neuen Usernames je Adresse und Stunde; coturn begrenzt auf zwei Allokationen je Adressidentität und 200 insgesamt. Damit bleibt die in [#1014 getroffene Entscheidung](https://github.com/l4ci/wobble-beach/issues/1014#issuecomment-6864250488) bestehen: Credentials nur für gepaarte Raumsitze, `/ice` nur STUN, Ablehnungen zählen und protokollieren. Erschöpfung über viele Adressen bleibt ein akzeptiertes Restrisiko. Strengere Adressquoten würden auch Spieler hinter gemeinsamem NAT treffen; eine Konto- oder Gerätebindung wäre eine neue Produktentscheidung.

Rollback: `TURN_SECRET` und `TURN_URLS` in `deploy/.env` leeren, `api` neu erstellen und `docker compose -f deploy/docker-compose.yml --profile turn stop coturn` ausführen. Die Metrik-Freigabe entfernt `sudo ufw delete allow from 172.20.0.0/16 to 172.17.0.1 port 9641 proto tcp`; `TURN_METRICS_URL` dann leeren. Das Signaling liefert dann keine TURN-Credentials mehr; der Client behält seine bisherigen direkten Verbindungen. Beim Rotieren des Shared Secrets laufende Relay-Matches auslaufen lassen: ihre alten Credentials können danach keine Allokation mehr erneuern.

### Relay-Kapazität von Eve (#1079)

Gemessen am 2026-11-18 (14:36 bis 14:44 UTC) auf Eve (Hetzner CX23, 2 vCPU, 3,8 GB RAM, kein Swap), coturn 4.18.0-r0, API v0.15.0. Es ist eine Empfehlung; kein Produktionswert wurde geändert.

**Grenzen und Quelle**

| Grenze | Wert | Quelle |
| --- | --- | --- |
| `TURN_ADDRESSES_TOTAL` | 100 Adressen mit gültigem Username | `packages/server/src/config.ts` |
| `TURN_USERS_PER_ADDRESS` | 4 neue Usernames je Adresse und Stunde | `packages/server/src/config.ts` |
| `TURN_RELAY_ALLOCATIONS_MAX` / `--total-quota` | 200 Allokationen | `config.ts`, `deploy/docker-compose.yml` |
| `--user-quota` | 2 Allokationen je Adress-Identität | `deploy/docker-compose.yml` |
| `--max-bps` / `--bps-capacity` | 80000 B/s je Richtung und Allokation / 16000000 B/s gesamt | `deploy/docker-compose.yml` |
| coturn-Container | 256 MB RAM, 128 Prozesse; 840 Relay-Ports | `deploy/docker-compose.yml` |
| Host | 2 vCPU, 3,8 GB RAM, 38-GB-SSD (23 GB belegt, 63 Prozent, 2026-11-15); Uplink im Gast nicht sichtbar (virtio), Wert unbekannt; 20 TB Verkehr im Monat inklusive | `nproc`, `free`, `df` auf Eve; Maintainer in Ticket #1079 |

**Messung eines relayed Matches.** Vor dem Lauf hielt coturn keine Allokation (`turn_total_allocations` fehlte) und hatte seit dem Containerstart vor zwei Tagen nur 4 Pakete verarbeitet: es lief kein echtes Relay-Match. Die Messung nutzt zwei headless Chromium-Clients auf einem Entwicklerrechner. Sie laufen mit dem echten Client-Code (`connectSignaling`, `connectPeer`) gegen `wss://wobble-beach.gg/api/signal` und erzwingen nur in diesen Testclients `iceTransportPolicy: 'relay'` und nur `transport=udp` (so bleibt ein Match bei 2 Allokationen, der Quote einer Adresse). Beide Seiten wählten `relay`. Danach senden beide Clients 180 Sekunden lang je 100 DataChannel-Nachrichten pro Sekunde mit 60 Byte Füllung (synthetischer Spielverkehr; die gemessene Paketrate eines echten Matches liegt bei etwa 99 Paketen/s je Richtung, siehe oben). Eve wurde nur gelesen: eine SSH-Sitzung las alle 4 Sekunden `/proc/stat`, `/proc/<coturn-pid>/stat` und `status`, `MemAvailable`, `/healthz` und die Prometheus-Zähler auf `172.17.0.1:9641`. Die coturn-Verkehrszähler erscheinen erst, wenn die Allokation endet; Bytes je Match sind deshalb die Differenz vor und nach dem Lauf.

| Messwert (ein Match, 2 Allokationen) | Wert |
| --- | --- |
| Verkehr am coturn-Socket | 36,5 kB/s ein und 36,5 kB/s aus (6,94 MB je Richtung in 190 s); rund 340 Pakete/s je Richtung; je Allokation 18,3 kB/s, also unter einem Viertel von `--max-bps` |
| coturn-CPU | 6,5 Prozent eines Kerns (3,3 Prozent des Hosts), Mittel über 173 s |
| coturn-RAM (RSS) | 17036 kB vor, 17044 kB während des Matches: kein messbarer Zuwachs je Allokation |
| Host-CPU | im Mittel 9,6 Prozent, Spitze 18 Prozent (6,3 Prozent im Leerlauf mit demselben Messverfahren) |
| Host-Speicher verfügbar | niedrigster Wert 2825 MB |
| Auslieferung | 18005 gesendet, 18000 empfangen je Seite (Rest in Flug beim Stopp); nichts gedrosselt |
| Ablehnungen | keine (`turnUnavailable` blieb aus, `/healthz` blieb `200`) |

Ein Vorlauf von 25 Sekunden ergab 5 Prozent eines Kerns, also dieselbe Größenordnung. Die Messung ist ein einzelner Lauf. Der synthetische Verkehr liegt bei den Bytes etwa 20 Prozent über der lokalen Messung eines echten Matches (18,3 gegen 15,7 kB/s je Richtung und Allokation); für die CPU zählt die Paketrate, und die ist gleich. Andere Dienste auf Eve: am 2026-11-18 um 14:35 UTC lag jeder Container unter 0,2 Prozent CPU; Caddy 17 MB, Wobble-API 43 MB, Wobble-Web 27 MB, Wobble-DB 27 MB, woolf zusammen etwa 73 MB; der Host nutzte insgesamt 989 MB.

**Nicht gemessen: 2, 4 und 8 gleichzeitige Matches.** Beide Testclients teilen eine öffentliche Adresse und damit eine Quote-Identität: `--user-quota=2` erlaubt dieser Adresse nur 2 Allokationen, `TURN_USERS_PER_ADDRESS` nur 4 Usernames je Stunde. Mehr als ein Match gleichzeitig ginge nur über weitere Adressen oder durch Umgehen der Limits, und beides war ausgeschlossen. Die Kapazität unten ist deshalb eine Schätzung aus den Werten eines Matches, linear hochgerechnet; die Linearität ist nicht belegt.

**Schätzung.** Zielgrenze: Host-CPU höchstens 70 Prozent, also 1,4 von 2 Kernen.

| Ressource | Verbrauch je Match | Grenze | Matches bis zur Grenze |
| --- | --- | --- | --- |
| Host-CPU (coturn) | 0,065 Kerne | 1,4 Kerne | **rund 21 (42 Allokationen)**; bindet zuerst |
| Bandbreite (Uplink unbekannt) | 73 kB/s ein plus aus | `--bps-capacity` 16 MB/s; die Reservierung von `--max-bps` begrenzt auf 100 Matches | 100 |
| coturn-RAM | unter 0,1 MB | 256 MB | über 1000 |
| Verkehr im Monat (ausgehend) | 131 MB je Match-Stunde | 20 TB inklusive (Maintainer) | rund 150000 Match-Stunden; 21 Matches rund um die Uhr wären etwa 2 TB im Monat |

`--total-quota=200` (100 Matches) liegt damit rund fünfmal über dem, was die CPU von Eve trägt: bei 100 Matches wären es 6,5 Kerne bei 2 vorhandenen. Das Limit schützt den Host also nicht; er würde vorher überlastet, und mit ihm Wobble-API und die anderen Projekte auf Eve. Heute ist das folgenlos, weil das Relay praktisch nicht genutzt wird.

**Empfehlung (nicht umgesetzt).**

| Wert | Heute | Empfohlen | Begründung |
| --- | --- | --- | --- |
| `--total-quota` und `TURN_RELAY_ALLOCATIONS_MAX` | 200 | 40 | 20 Matches, rund 65 Prozent Host-CPU |
| `TURN_ADDRESSES_TOTAL` | 100 | 20 | `--total-quota` ÷ `--user-quota`, damit die Adressen die Allokationen nie überfüllen |
| `--bps-capacity` | 16000000 | 3200000 | 40 × `--max-bps` (80000); größer reserviert nur ungenutzte Kapazität |

`--max-bps`, `--user-quota` und `TURN_USERS_PER_ADDRESS` bleiben. Wer die Werte ändert, muss `packages/server/test/turn-credentials.test.ts` anpassen: dort steht `TURN_ADDRESSES_TOTAL >= 100`. Ein Folge-Ticket sollte die Änderung zusammen mit coturn und API deployen (`--total-quota` und `TURN_RELAY_ALLOCATIONS_MAX` müssen gleich bleiben, siehe `turn-occupancy.test.ts`). Bis dahin reicht der heutige Stand, solange die Relay-Nutzung klein bleibt.

**Wann Eve nicht mehr reicht.** Sobald `turn_total_allocations` regelmäßig über 30 steigt (rund 15 gleichzeitige Relay-Matches), oder die Host-CPU in Relay-Spitzen über 50 Prozent liegt, ist ein größerer Servertyp mit mindestens 4 vCPU fällig; erst dann `--total-quota` entsprechend anheben (je 10 Matches rund 0,65 Kerne einplanen). Vor jeder Anhebung mit einem Messlauf wie oben gegenprüfen, am besten mit mehreren Adressen, damit auch 2, 4 und 8 Matches gemessen werden.

### coturn-Start lokal prüfen

Für den vollständigen Pfad vom Raum-Pairing bis zum DataChannel gibt es den [isolierten lokalen TURN-Browsernachweis](../tests/turn-local/README.md). Er übernimmt den Compose-Befehl samt Authentifizierung, Sperrlisten und Quoten; nur die Testports liegen im zugewiesenen lokalen Portblock. Beide Browser müssen einen `relay`-Pfad auswählen und Ping/Pong übertragen.

Diese Folge prüft den coturn-Dienst aus der eingecheckten Compose-Datei auf einem lokalen Docker mit einem Wegwerf-Secret. Sie berührt weder Eve noch `deploy/.env`. Bash, Repository-Wurzel. coturn nutzt das Host-Netz: Auf macOS (OrbStack, Docker Desktop) liegt es in der VM, auf Linux auf dem Rechner selbst. Die Test-IPv4 muss dort existieren und außerhalb der gesperrten Bereiche liegen (`203.0.113.76` ist ein Dokumentationsbereich).

```sh
T=$(mktemp -d); umask 077
IP=203.0.113.76; SECRET=$(openssl rand -hex 32)
printf 'TURN_SECRET=%s\nTURN_EXTERNAL_IP=%s\nPOSTGRES_PASSWORD=x\n' "$SECRET" "$IP" > "$T/env"
docker run --rm --net=host --cap-add NET_ADMIN alpine ip addr add "$IP/32" dev lo   # Linux: ip addr add "$IP/32" dev lo
c() { docker compose -p coturncheck --env-file "$T/env" -f deploy/docker-compose.yml --profile turn "$@"; }
mint() { U="$(( $(date +%s) + 3600 )):$(openssl rand -hex 16)"; P=$(printf %s "$U" | openssl dgst -sha1 -hmac "$1" -binary | base64); }
uc() { docker exec coturncheck-coturn-1 turnutils_uclient -v -c -m 1 -n 1 -p 3478 -u "$U" -w "$P" "$@" "$IP" 2>&1; }

c config -q && c up -d coturn && sleep 4
# 1. Der Container läuft und startet nicht neu: running restarts=0
docker inspect coturncheck-coturn-1 --format '{{.State.Status}} restarts={{.RestartCount}}'
# 2. Gültiges Credential (wie der Signaling-Aussteller in packages/server/src/turn-credentials.ts): zwei "Received relay addr" (ein Lauf belegt RTP und RTCP), kein "error"
mint "$SECRET"; uc -e 198.51.100.5 | grep -E 'Received relay|error'
# 3. Credential mit falschem Secret: "Cannot complete Allocation", im Log "are wrong" (Zahl größer 0)
mint "$(openssl rand -hex 32)"; uc -e 198.51.100.5 | grep -E 'Received relay|Cannot complete'
docker logs coturncheck-coturn-1 2>&1 | grep -c 'are wrong'
# 4. Das Secret steht nicht in Cmd, Entrypoint, Args oder Path (je 0); in Config.Env steht TURN_SECRET absichtlich
for k in Config.Cmd Config.Entrypoint Args Path; do docker inspect coturncheck-coturn-1 --format "{{json .$k}}" | grep -c "$SECRET"; done
# 6. Gesperrter Peer: "channel bind: error 403"
mint "$SECRET"; uc -e 10.0.0.1 | grep 'channel bind'
# 7. Quote: derselbe Username, zweiter Lauf: "error 486" (ein Lauf hält schon 2 Allokationen)
mint "$SECRET"; uc -e 198.51.100.5 | grep -c 'Received relay'; uc -e 198.51.100.5 | grep -c 'error 486'
# 5. Fail closed: leeres Secret bzw. leere IP: ExitCode 1, "turnserver-gestartet=0"
for v in TURN_SECRET TURN_EXTERNAL_IP; do
  ( export "$v="; c up -d --force-recreate coturn >/dev/null ); sleep 4
  docker inspect coturncheck-coturn-1 --format "$v leer: {{.State.Status}} exit={{.State.ExitCode}}"
  echo "turnserver-gestartet=$(docker logs coturncheck-coturn-1 2>&1 | grep -c 'Coturn Version')"
done

c down -v; docker run --rm --net=host --cap-add NET_ADMIN alpine ip addr del "$IP/32" dev lo; rm -rf "$T"
```

Ein Username darf höchstens 2 Allokationen halten (`--user-quota=2`, kleiner als der Gesamtwert 200, damit ein einzelner Username den Port-Pool nicht leert, #708). Ein Lauf von `turnutils_uclient` mit `-m 1` belegt 2 (RTP und RTCP); jede weitere Allokation mit demselben Credential endet mit `error 486`, auch aus früheren Läufen. Das ist die Quote, kein Fehler: für jeden Lauf ein neues Credential mit `mint` erzeugen. `turnutils_uclient` braucht `-e <Peer-IPv4>` oder `-y`, sonst läuft es ohne Ausgabe durch; `-y` belegt vier Allokationen und passt nicht zur Quote. Wer im read-only-Container von Hand einen `turnserver` startet, muss Logs nach `stdout` oder unter `/run/coturn` schreiben lassen (`--log-file=stdout`); der Standardpfad ist nicht beschreibbar. `Config.Env` enthält `TURN_SECRET`, weil Compose es per `environment:` an den Container gibt; nur die Kommandozeile (`ps`, `Config.Cmd`) ist frei davon.

## Health-Route, Anfrage-Log und Monitoring

`GET /healthz` (öffentlich `https://wobble-beach.gg/api/healthz`) antwortet `200` nur, wenn `SELECT 1` an die Datenbank gelingt, sonst `503`. Der Body enthält nur Status, keine Kennungen: `{"status":"ok","database":true,"cloud":true,"version":"0.11.0"}` (`version` ist die Release-Version des Images, siehe Image-Labels; fehlt sie, fehlt das Feld). Nur bei `ECONOMY_LIVE=1` steht zusätzlich `"economy":"live"` oder `"closed"` im Body (#1530). `cloud:false` heißt: Cloud und Konten sind nach einem Löschjournal-Fehler gesperrt (siehe `docs/account-operations.md`); der Status bleibt dann `200`, weil Signaling weiter läuft. Die Route hat kein Anfragelimit und `Cache-Control: no-store`. Der Compose-Healthcheck der API ruft sie auf und wertet nur den Statuscode (`200` = gesund). Der Web-Dienst startet erst, wenn die API gesund meldet (`depends_on` mit `condition: service_healthy`). `deploy/deploy.sh` prüft die API ebenfalls über `/healthz`.

Anfrage-Log: der API-Prozess schreibt je beendeter Anfrage eine JSON-Zeile auf stdout: `{"event":"request","id":"req-1","method":"GET","route":"/v4/account/saves/poll","status":200,"ms":4,"session":"3f9a0c1b7e","build":"0123456789ab"}`. `route` ist das Routenmuster, nie die URL. `session` (#1655) steht nur bei einer angemeldeten Sitzung: ein gekürzter HMAC der Sitzung mit einem Schlüssel, den der Prozess beim Start zufällig erzeugt. `build` ist die Build-ID des Clients aus dem Header `X-Wobble-Build`; nur genau 12 Hexziffern werden geloggt, sonst fehlt das Feld. Lesen: siehe `docs/account-operations.md`, Abschnitt „Anfragen je Sitzung zählen“. Es gibt weder Query, Header, Cookies, Tokens, rohe Sitzungs-IDs, Body, E-Mail-Adressen noch IP-Adressen. `/healthz` wird nicht geloggt. Fehlgeschlagene Datenbankprüfungen schreiben eine Zeile nach stderr (`health check failed: database …`).

Externes Monitoring: healthchecks.io fragt keine URL ab. Es ist ein Totmannschalter: der Host sendet jede Minute einen Ping, und der Dienst alarmiert per E-Mail, wenn Pings ausbleiben oder ein `/fail`-Ping eintrifft. Das Konto liegt beim Betreiber.

`deploy/healthcheck-ping.sh` (nur `curl`) führt zwei unabhängige Prüfungen über den Edge-Proxy aus (deckt Caddy und TLS ab), je mit 10 s Timeout. Jede Prüfung sendet an ihre eigene Ping-URL einen Erfolgs-Ping oder denselben Ping mit angehängtem `/fail`:

- Check "API": `GET https://wobble-beach.gg/api/healthz`, gesund bei `200` und `"cloud":true` im Body. Variable `HEALTHCHECK_API_PING_URL`.
- Check "Spiel": `GET https://wobble-beach.gg/`, gesund bei `200` und dem Marker `id="wrap"` im Body (der Spielcontainer aus `index.html`). Variable `HEALTHCHECK_WEB_PING_URL`.

Eine leere Variable überspringt ihre Prüfung. Sind beide leer, tut das Skript nichts und endet mit `0`; ein Host ohne Monitoring bleibt unverändert. Der Ping nutzt `curl -m 10 --retry 5` wie in der healthchecks.io-Doku für Shell-Skripte. Die URL geht per stdin an `curl`, sie steht nicht in der Prozessliste. Ein Timer startet beide Prüfungen jede Minute.

Einrichtung durch den Betreiber:

1. Bei healthchecks.io zwei Checks anlegen, "API" und "Spiel". Je Period 1 Minute, Grace Time 5 Minuten, E-Mail als Benachrichtigung (die Adresse steht im Dienst, nicht im Repository).
2. Beide Ping-URLs in `deploy/.env` eintragen: `HEALTHCHECK_API_PING_URL=…` und `HEALTHCHECK_WEB_PING_URL=…`. Die Datei hat Modus 600. Die URLs sind geheim und gehören nie in einen Commit, ein Ticket oder ein Log.
3. Die Units installieren und starten:

```sh
sudo cp /srv/wobble-beach/repo/deploy/wobble-healthcheck.service /srv/wobble-beach/repo/deploy/wobble-healthcheck.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wobble-healthcheck.timer
```

4. Erfolg prüfen: `sudo systemctl start wobble-healthcheck.service` und `systemctl status wobble-healthcheck.service`. Im Dienst erscheint ein grüner Ping.
5. Fehlerfall prüfen: `SITE_ORIGIN` auf eine Adresse setzen, die `404` liefert, zum Beispiel `sudo sh -c 'set -a; . /srv/wobble-beach/repo/deploy/.env; set +a; SITE_ORIGIN=https://wobble-beach.gg/x sh /srv/wobble-beach/repo/deploy/healthcheck-ping.sh'`. Beide Checks melden `/fail` und werden rot. Den Host selbst dafür nicht verändern. Das Skript druckt je Prüfung eine Zeile (`api ok`, `web FAIL`; bei einem Fehler des Pings `api ping-error`) und nie eine Ping-URL. Bei diesem Aufruf stehen die Zeilen im Terminal, im Dienst im Journal (`sudo journalctl -u wobble-healthcheck.service -n 20`). Zusätzlich: Der Exit-Code ist `0`, auch wenn eine Prüfung `FAIL` meldet (er wird nur `1`, wenn ein Ping selbst scheitert; `echo $?` direkt danach). Das rote Ergebnis zeigt das healthchecks.io-Dashboard.

Alarmarten:

- Pings bleiben aus (der Check wird nach Period plus Grace Time rot): Host, Timer oder Netzwerk sind down. Prüfen: `systemctl status wobble-healthcheck.timer`, `sudo journalctl -u wobble-healthcheck.service -n 20` (ohne `sudo` zeigt `journalctl` einem Nicht-root-Benutzer keine Dienstmeldungen).
- `/fail` beim Check "Spiel": Der Host läuft, aber `/` liefert nicht `200` mit der Spielseite (Web-Container, Edge-Proxy oder TLS defekt).
- `/fail` beim Check "API": Der Host läuft, aber `/api/healthz` ist nicht gesund: Status ungleich `200` (Datenbank oder API down, Edge-Proxy defekt) oder `"cloud":false` (Cloud und Konten gesperrt nach einem Löschjournal-Fehler; das Löschjournal niemals neu anlegen, siehe `docs/account-operations.md`).

Erste Prüfungen auf dem Host nach einem `/fail` (bei einem Alarm nur des Checks "API" zuerst `ps` und `curl`, bei "Spiel" `ps` und den `edge-caddy`-Container):

```sh
docker compose -f /srv/wobble-beach/repo/deploy/docker-compose.yml ps
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8093/healthz
docker compose -f /srv/wobble-beach/repo/deploy/docker-compose.yml logs --tail=100 api
```

`ps` zeigt `healthy` je Dienst, der `curl` prüft die API ohne Edge-Proxy. Im API-Log steht bei Datenbankfehlern `health check failed: database …`, bei einer Sperre `cloud and accounts locked at start: …`. Antwortet die API, aber die öffentliche Adresse nicht, den `edge-caddy`-Container und das Wobble-Snippet prüfen. Keine expandierte Compose-Konfiguration ausgeben, sie enthält Geheimnisse.

## Images und pnpm pinnen

Alle Basis-Images sind mit dem Digest des Multi-Arch-Index gepinnt (`image:tag@sha256:...`); der Tag bleibt der Lesbarkeit wegen stehen, der Digest entscheidet. Betroffen: `node:22-alpine` (`deploy/Dockerfile.web`, `packages/server/Dockerfile`), `caddy:2-alpine` (`deploy/Dockerfile.web`), `postgres:16-alpine` und `coturn/coturn:4.18.0-r0` (`deploy/docker-compose.yml`). pnpm ist über `packageManager` in `package.json` mit `+sha512.<hex>` gepinnt; Corepack prüft das Tarball in den Dockerfiles (`corepack enable`) und lokal gegen diesen Hash.

Entscheidung: manuelle Aktualisierung, kein Renovate. Ein einzelner Maintainer, vier Images und ein pnpm-Pin ändern sich selten; ein Bot würde zusätzlichen Betrieb und PR-Rauschen bringen. Einmal im Quartal und bei Sicherheitsmeldungen zu einem Image gilt:

1. Digest des Index (nicht einer Plattform) für den Tag holen: `docker buildx imagetools inspect <image:tag>`, Zeile `Digest:`. Bei einer neuen Version zuerst den Tag in der Datei ändern.
2. Den Digest hinter den Tag setzen (`image:tag@sha256:...`) und alle Fundstellen aktualisieren (`grep -rn "FROM\|image:" deploy packages/server/Dockerfile`).
3. pnpm: `npm view pnpm@<version> dist.integrity` liefert `sha512-<base64>`. In Hex umrechnen (`node -e 'console.log(Buffer.from(process.argv[1].replace("sha512-",""),"base64").toString("hex"))' <integrity>`) und `"packageManager": "pnpm@<version>+sha512.<hex>"` setzen.
4. `pnpm install --frozen-lockfile`, `docker compose -f deploy/docker-compose.yml build` und einen Teststart mit eigenem Projektnamen (`-p`) prüfen. Produktion ist linux/amd64; der Index-Digest deckt alle Plattformen ab.
5. GitHub Actions: Jede `uses:`-Zeile in `.github/workflows/ci.yml` ist mit dem Commit-SHA gepinnt, die genaue Version steht als Kommentar dahinter (`actions/checkout@<sha> # v4.4.0`). Entscheidung (#1867): SHA statt Major-Tag, damit ein verschobener Tag keinen fremden Code in CI bringt; das Risiko ist klein (nur `contents: read`, keine Secrets), der Pin kostet aber auch nur diese Pflege. SHA holen: `gh api repos/<owner>/<action>/commits/<tag> -q .sha`, dann Zeile und Kommentar ändern.

## Container hardening

Every service in `deploy/docker-compose.yml` sets `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]` and `read_only: true`. Only the capabilities and writable paths below are added back. The named volumes `pgdata` and `deletions` keep their mounts and paths; nothing else is persisted.

| Service | Capabilities added back | Writable paths |
| --- | --- | --- |
| `web` | `NET_BIND_SERVICE` | tmpfs `/data`, `/config` |
| `api` | none | tmpfs `/tmp`, volume `deletions` at `/var/lib/wobble-deletions` |
| `db` | `CHOWN`, `DAC_OVERRIDE`, `FOWNER`, `SETUID`, `SETGID` | tmpfs `/run/postgresql`, `/tmp`, volume `pgdata` |
| `coturn` | `NET_BIND_SERVICE` | tmpfs `/run/coturn` (existing) |

Why each one is there:

- `web`: runs as user 65532 (`USER` in `deploy/Dockerfile.web`) and listens on 8080 inside the container; a non-root user cannot bind port 80. The host port stays `WEB_PORT` (default 8092). The `tmpfs` mounts `/data` and `/config` are owned by 65532. A `SITE_ADDRESS=:80` left in `deploy/.env` from an older setup now fails with `permission denied`; remove it or set `:8080`. The Caddy binary in `caddy:2-alpine` carries a file capability for `cap_net_bind_service`. With `cap_drop: [ALL]` the kernel refuses to exec it (`exec /usr/bin/caddy: operation not permitted`) unless the capability stays in the bounding set. `/data` and `/config` are Caddy's state directories. In plain-HTTP edge mode they hold only the autosaved config, so a tmpfs is enough.
- `api`: runs as `node` and binds port 3000, so it needs no capability. `/tmp` is for Node scratch files. The journal volume is writable by `node` as before.
- `db`: the entrypoint starts as root, fixes ownership and mode of the data directory, then drops to `postgres`. That needs `CHOWN`, `FOWNER` (the `chmod`), `DAC_OVERRIDE` (reading a data directory it does not own while fixing it) and `SETUID`/`SETGID` (the drop). Without `FOWNER` the entrypoint prints `chmod: ... Operation not permitted`; without `DAC_OVERRIDE` a restart on an existing data directory fails. `/run/postgresql` holds the socket and lock file, `/tmp` holds temporary files.
- `coturn`: `turnserver` also has a file capability, so the same rule as for Caddy applies. It listens on 3478 and uses the existing `/run/coturn` tmpfs for the secret file. It logs `Cannot create pid file: /var/run/turnserver.pid`; that warning is harmless.

After a change to these keys, recreate the service (`docker compose -f deploy/docker-compose.yml up -d --force-recreate <service>`) and read its logs for `Permission denied`, `Operation not permitted` and `Read-only file system`. A new writable path that the process needs is added as a `tmpfs` entry; do not turn `read_only` off.

## Resource and log limits

| Service | `mem_limit` | `pids_limit` |
| --- | --- | --- |
| `web` | 128m | 64 |
| `api` | 512m | 128 |
| `db` | 512m | 128 |
| `coturn` | 256m | 128 |

The limits are generous for the current load (the database holds about 9 MB). A container that hits its memory limit is killed by the kernel and restarted by `restart: unless-stopped`. Raise a value in `deploy/docker-compose.yml` if `docker stats` shows a service close to it. Every service uses the `json-file` log driver with `max-size: 10m` and `max-file: "3"`, so each keeps at most 30 MB of logs. This is set in Compose and does not depend on `/etc/docker/daemon.json`.

## API shutdown

On `SIGTERM` or `SIGINT` the API closes the HTTP server (signaling sockets get a close frame), flushes the room metrics and ends the database pool. If this takes longer than 20 seconds (`SHUTDOWN_DEADLINE_MS`), the process logs `shutdown exceeded 20000 ms, forcing exit` and exits with code 1. Compose gives the container 30 seconds (`stop_grace_period`) before `SIGKILL` and runs `init: true` so that no zombie processes stay behind. Clients reconnect by themselves after the close frame.

## Image-Labels

Both images carry `org.opencontainers.image.version` and `org.opencontainers.image.revision`. Compose passes them as build arguments from `APP_VERSION` and `GIT_SHA`; without them both labels read `unknown`. `deploy/deploy.sh` sets both from `VERSION` and `git rev-parse HEAD` before it builds. The `api` image also sets `APP_VERSION` in its environment, and `/healthz` reports it as `version`. Manual build:

```
APP_VERSION=$(cat VERSION) GIT_SHA=$(git rev-parse HEAD) docker compose -f deploy/docker-compose.yml build
docker inspect --format '{{json .Config.Labels}}' <container-or-image>
```

## API-Image

The `api` image is built in two stages. The build stage installs all dependencies and bundles `packages/server/src` (with `@wobble/shared` and the client codecs it needs) into `packages/server/dist/*.mjs` with esbuild (`pnpm --filter @wobble/server build`). The runtime stage installs production dependencies only and copies `dist/` and `migrations/`; it holds no client source, no `tsx` and no test tooling. The server starts with `node dist/main.mjs`. A new runtime dependency of `packages/server` must be added to the `--external:` list of the `build` script, or esbuild bundles it. The operations scripts run from `dist/`: `node dist/journal-init.mjs`, `node dist/smtp-check.mjs`, `node dist/account-role.mjs`, `node dist/migrate.mjs` (see `docs/account-operations.md`). `pnpm journal:init` and the others still work in a development checkout.

## Postgres-Pool

Der Pool der API ist begrenzt; ein Verbindungsabbruch während einer Anfrage lässt nur diese Anfrage scheitern (Log `pg pool error …`), der Prozess läuft weiter. Anfragen, die in der Zeit keinen Client, keine Sperre oder keine Antwort bekommen, beantwortet die API mit `503 cloud-unavailable`. Die Werte stehen in `packages/server/src/config.ts` (`DEFAULT_POOL_CONFIG`) und lassen sich in `deploy/.env` überschreiben (positive ganze Zahlen; leer = Standard; ungültig = Startfehler):

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PG_POOL_MAX` | `10` | Höchstzahl der Pool-Clients |
| `PG_CONNECT_TIMEOUT_MS` | `5000` | Wartezeit auf einen freien Client |
| `PG_STATEMENT_TIMEOUT_MS` | `30000` | serverseitiges Limit je Statement (Migrationen ausgenommen) |
| `PG_LOCK_TIMEOUT_MS` | `5000` | Wartezeit von Login-, Einlöse- und Löschlink-Anfragen auf die Löschjournal-Sperre |


### Release step: publishing es, it, fr, pl, tr, da (2026-11-19, #1109)

The six language paths are served by the **web container's** `deploy/Caddyfile` (matchers `@preview` and `@index`). The edge snippet `deploy/caddy/wobble-beach.fun.caddy` forwards every path except `/api/*` to `127.0.0.1:8092` and needs **no change**: `/es/` … `/da/` pass through like `/en/`. Steps on Eve, in this order (the maintainer gives the go at release time):

1. `cd /srv/wobble-beach/repo && deploy/deploy.sh` as for any release (it pulls first). The release rebuilds and recreates **both** `web` and `api`: `web` gets the new `dist/<lang>/index.html` files and the new Caddyfile; `api` reads the same shared registry for the preview path allow-list and the login-mail language, so an old `api` image would send every new-language mail in English.
2. Check the edge snippet is unchanged: `deploy/deploy.sh edge-diff`. A difference is not an error here, only a reason to look. Only the Wobble snippet may ever be touched. If it was edited: validate the full config (`docker exec edge-caddy caddy validate --config /etc/caddy/Caddyfile`) and reload (`docker exec edge-caddy caddy reload --config /etc/caddy/Caddyfile`).
3. Check each path returns 200 with its language and `Cache-Control: no-cache`: `for l in de en es it fr pl tr da; do curl -sI https://wobble-beach.gg/$l/ | head -1; curl -s https://wobble-beach.gg/$l/ | grep -o '<html lang="[a-z]*">'; done`. `/es` (no slash) must answer 308 to `/es/`.
4. Check a crawler gets the room preview: `curl -A Twitterbot 'https://wobble-beach.gg/es/?room=CODE'` returns the preview HTML.
5. Rollback: redeploy the previous commit. Browsers that stored `lang: "es"` fall back to browser detection on an older build; nothing else is stored.
