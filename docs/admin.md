# Admin-Kennzahlen

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Ein bestätigtes Admin-Konto sieht im Hauptmenü neben Einstellungen den Einstieg **Admin-Kennzahlen**. `GET /api/admin/stats` prüft bei jedem Abruf die bestehende Kontositzung und die aktuelle Serverrolle, verwendet das gemeinsame Auth-Anfragelimit und liefert `Cache-Control: no-store`. Ohne Sitzung folgt 401, ohne Adminrolle 403; bei gesperrtem Löschjournal bleibt auch diese Route mit 503 geschlossen. Abmelden, Kontowechsel und festgestellter Rechteentzug entfernen angezeigte Summen und verwerfen laufende Antworten. Aktualisiert wird beim Öffnen oder über **Aktualisieren**.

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
