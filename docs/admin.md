# Admin-Kennzahlen

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Ein bestätigtes Admin-Konto sieht in den Einstellungen den Einstieg **Admin-Kennzahlen**. `GET /api/admin/stats` prüft bei jedem Abruf die bestehende Kontositzung und die aktuelle Serverrolle, verwendet das gemeinsame Auth-Anfragelimit und liefert `Cache-Control: no-store`. Ohne Sitzung folgt 401, ohne Adminrolle 403; bei gesperrtem Löschjournal bleibt auch diese Route mit 503 geschlossen. Abmelden, Kontowechsel und festgestellter Rechteentzug entfernen angezeigte Summen und verwerfen laufende Antworten. Aktualisiert wird beim Öffnen oder über **Aktualisieren**.

Der Endpunkt `GET /api/admin/stats` enthält weiterhin ausschließlich Summen: aktivierte Konten, bekannte unverknüpfte Gastgeräte, neue Konten/Geräte in den letzten 7/30 Tagen und getrennte Dokument-, Löschmarker-, Konto- und Wiederherstellungssicherungszahlen samt Bytes. Gäste sind Geräte, keine Menschenzahl; rein offline spielende Gäste fehlen. Neue Geräte umfassen auch verknüpfte Geräte. Gezählt werden aktuelle Bestände, daher können Löschungen Werte reduzieren. Migration 006 erfasst für neue Konten die erste Aktivierung; unbestätigte Anmeldelinks zählen nicht. Historische Konten ohne belegbaren Zeitpunkt erscheinen separat als unbekannt und fehlen in den 7/30-Tage-Werten. Der Memory-Adapter meldet die Datenbankgröße als nicht verfügbar.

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

## Tabs der Admin-Ansicht

Die Ansicht öffnet auf **Start**: eine Kennzahl für aktuelle Besuche und der Link zur **Statistik**. Dort stehen Live-Werte samt fünf Spielmodi, ein Umschalter für die letzten 7 oder 30 Tage und die Referrer-Liste. **Konten** enthält Konto- und Gerätesummen sowie die Liste „Zuletzt online je Konto“. **System** enthält die sechs Speicherwerte, offene Räume dieser Instanz und die tägliche Code-/Quick-Tabelle. Speichergrößen stehen in B, KiB, MiB oder größeren Einheiten; darunter bleibt die genaue Bytezahl sichtbar.

Tabs sind lokaler Zustand derselben Ansicht. **Aktualisieren** behält Tab und Zeitraum bei; X und Escape verlassen die ganze Ansicht. Bei jeder Öffnung der Admin-Ansicht lädt die Kontoliste erst, wenn **Konten** zum ersten Mal ausgewählt wird. Danach lädt **Aktualisieren** auch die erste Kontoseite neu. Fehlende Besuchsdaten erscheinen auf Start als **Nicht verfügbar**; die anderen Daten bleiben in ihren Tabs erreichbar.

## Besuche und Ereignisse

Der Server zählt Besuche und wenige Spielereignisse in seiner eigenen PostgreSQL. Es gibt keine Drittdienste, keine Cookies und keinen Eintrag im Browser-Speicher. Die Besuchs-ID liegt nur im Arbeitsspeicher der Seite und endet mit dem Seitenaufruf.

**Aufgezeichnet:** Besuchs-ID (Zufalls-UUID), Startzeit und letzte Aktivität (Serveruhr), Host des Referrers, Landepfad ohne Query und Fragment, und die Ereignisse `match-start` (mit Modus `solo`, `2p`, `bots`, `tournament`, `online`), `match-end` und `registered` (erste Kontoaktivierung). Die Dauer ist `last_seen_at - started_at`, eine Untergrenze.

**Nicht aufgezeichnet:** IP-Adresse (sie dient nur im Arbeitsspeicher dem Ratenlimit), User-Agent, Geräte- oder Konto-ID, Client-Zeitstempel, Query-Parameter, Spielinhalte.

**Wire:** `POST /api/visit`, Antwort 204, Body höchstens 1 KiB. Zehn neue Besuche und 60 Nachrichten pro Minute und IP. Ein Besuch wird nach 24 h ignoriert. Der Pfad ist nicht an den Cloud-Bereitschaftszustand gebunden.

Ohne `first` werden Nachrichten für eine im laufenden Prozess unbekannte Besuchs-ID vor der Queue ignoriert. Das gilt auch nach einem API-Neustart oder wenn der begrenzte Live-Speicher die ID verdrängt hat: Heartbeats und Ereignisse dieses Seitenaufrufs fehlen dann bis zu einem neuen Start mit `first`. Eine unbekannte ID belegt dadurch weder Queue-Slots noch einen Live-Eintrag.

**Aufbewahrung:** Ein stündlicher Job schreibt für jeden abgeschlossenen UTC-Tag Tagessummen in `visit_daily` (Besuche, Besuche je Referrer-Host mit den 50 häufigsten plus `other`, Dauer-Klassen, Matches je Modus, Registrierungen). Rohdaten (`visits`, `visit_events`) werden nach 90 Tagen gelöscht, und nur für Tage mit vorhandenen Summen. Die Summen bleiben. Alle Zahlen sind Untergrenzen: Werbeblocker und Besucher ohne JavaScript fehlen.

**Registrierungen:** Die erfolgreiche Anmeldung per Link oder Code trägt `firstActivation: true`, wenn sie das Konto erstmals aktiviert. Der Client übernimmt das Signal einmalig als `registered` in den bestehenden Besuchs-Tracker, ohne Konto-ID, E-Mail oder andere Kontodaten. Spätere Anmeldungen und Link-Wiederholungen tragen `false`; Sitzungsabrufe enthalten das Signal nicht. Wie alle Besuchsereignisse wird es mit der nächsten Nachricht gesendet und bei Transportfehlern nicht wiederholt. Auch eine verlorene erste Anmeldeantwort kann deshalb in der Besuchsstatistik fehlen. Die Admin-Ansicht zeigt unter **Registrierte Konten** weiterhin den aktuellen Bestand aktivierter Konten; die Tagessummen der Besuchsereignisse liegen separat in `visit_daily`.

## Besuchsstatistik in der Admin-Ansicht

**Aktuelle Besuche** zählt gespeicherte Besuche, deren letzte Aktivität höchstens 60 Sekunden vor dem Datenstand liegt. Ein Seitenaufruf ist ein Besuch: mehrere Tabs oder ein Neuladen können dieselbe Person mehrfach zählen. Der Client sendet sichtbare Heartbeats alle 30 Sekunden und Spielereignisse mit der nächsten Nachricht. Der Server speichert die Nachrichten normalerweise alle fünf Sekunden; Matchänderungen können deshalb schon bei der Übertragung und danach nochmals beim Speichern verzögert sein. Ohne neue Aktivität verschwindet ein Besuch nach dem Zeitfenster, auch wenn der Tab noch offen ist.

**Aktive Matches** zählt pro noch aktivem Besuch höchstens ein Match: Das letzte gespeicherte Spielereignis nach Sequenznummer muss `match-start` sein, ohne nachfolgendes `match-end`. Registrierungsereignisse beeinflussen den Matchzustand nicht. Ein verstummter Besuch zählt nach 60 Sekunden auch mit offenem Match nicht mehr. Gesamtzahl und Aufteilung enthalten `solo`, `2p`, `bots`, `tournament` und `online`. Online zählt die teilnehmenden Besuche, nicht weltweit eindeutige P2P-Partien; beide Seiten können dasselbe Match melden. Turnier-Matches zählen je aufgezeichneter Partie. Diese Zahlen bleiben getrennt von den offenen Signalisierungsräumen einschließlich wartender Räume.

**Letzte 7 / 30 Tage** sind rollende Zeitfenster von genau 7 beziehungsweise 30 mal 24 Stunden bis zum Datenstand, einschließlich beider Grenzen. Besuche zählen nach Startzeit, Matches und Registrierungen nach Ereigniszeit. Ein noch aktiver Besuch kann deshalb außerhalb des Besuchsfensters liegen und trotzdem aktuelle Matchereignisse beitragen. Angezeigt werden Besuche, die 50 häufigsten Referrer-Hosts (bei Gleichstand alphabetisch), direkte Besuche separat, gestartete Matches je Modus und aufgezeichnete Registrierungen. Die Listen basieren auf den Rohdaten innerhalb der 90-tägigen Aufbewahrung, nicht auf eingefrorenen Tagessummen; es gibt keine doppelte Zählung durch Roll-ups.

Alle Besuchszahlen sind Untergrenzen der tatsächlich aufgezeichneten Aktivität. Blockierte, verlorene oder verworfene Nachrichten und frühere Zeiträume ohne Erfassung fehlen; null aufgezeichnete Registrierungen bedeutet nicht, dass es keine Kontoaktivierung gab. Die Konto-Bestandszahlen bleiben davon unabhängig. **Nicht verfügbar** bedeutet fehlende oder nicht lesbare Besuchsdaten, niemals null Besuche oder Matches. Der Memory-Adapter zählt nur seit seinem Prozessstart. Die Ansicht aktualisiert beim Öffnen und manuell über **Aktualisieren**; weder Polling noch Push ist aktiv. Zugriffsschutz, Auth-Limit und `no-store` gelten unverändert auch für den neuen optionalen `tracking`-Abschnitt von `AdminStats`.


## Tagesreihen

`GET /api/admin/stats` liefert zusätzlich zwei Reihen über die letzten 30 **UTC-Kalendertage**, den ältesten zuerst; der letzte Tag läuft noch. Beide tragen `window: 'utc-days'`; ein Tag ohne Daten ist eine Zeile mit Nullen. Die Admin-Ansicht zeigt sie noch nicht an.

- `tracking.daily`: je Tag Besuche, direkte Besuche, gestartete Matches je Modus und Registrierungen, aus den Rohdaten (nicht aus `visit_daily`, wo der laufende Tag fehlt) und im selben Snapshot wie die 7/30-Tage-Summen. `since` ist der erste Tag mit aufgezeichneten Daten (`null`: keine); frühere Zeilen sind null, weil nichts erfasst wurde. Ist die Besuchserfassung nicht verfügbar, fehlt die Reihe mit dem ganzen Abschnitt.
- `growth`: je Tag neue aktivierte Konten (`accounts`), neue Geräte (`devices`, wie „Neue Geräte“ einschließlich verknüpfter) und neue unverknüpfte Gastgeräte (`guestDevices`). Konten mit unbekanntem Anlagedatum stehen in keinem Tag, nur in `accounts.unknownCreatedAt`. Gezählt werden aktuelle Bestände; ein später verknüpftes Gerät ist ab dann kein Gast mehr.

**Abweichung zu den 7/30-Tage-Summen:** Die Summen sind rollende Fenster von 7 beziehungsweise 30 mal 24 Stunden, die Reihen Kalendertage. Die Summe der letzten 7 (30) Zeilen ist um das kleiner, was zwischen dem Fensterbeginn und der folgenden UTC-Mitternacht liegt, also um bis zu 24 Stunden.

## Zuletzt online je Konto

Die Admin-Ansicht ergänzt eine getrennte Kontoliste. `GET /api/admin/accounts` ist die ausdrückliche Ausnahme zum reinen Summenvertrag von `/api/admin/stats`: Nur bestätigte Admins dürfen die Konto-UUID, `accounts.last_online_at` und die Gerätezahl anderer aktivierter Konten lesen. Dazu kommt `deviceCount`, die Zahl der verknüpften Geräte ohne widerrufene. E-Mail-Adressen (auch maskierte), Profilnamen, Gerätekennungen, Spielstände und der vorherige Besuch werden nicht geliefert. Reservierte, noch nicht aktivierte Konten und Konten mit ausstehender Löschung fehlen. Die bestehenden Schreibregeln der Zeitstempel bleiben unverändert.

Die Liste nennt Konten mit ihrer vollständigen UUID. Neueste erfasste Aktivität steht zuerst, unbekannte Zeiten (`null`) zuletzt; bei gleichen Zeiten entscheidet die UUID aufsteigend. Unbekannt bedeutet fehlende historische Erfassung, nicht „nie online“. Die lokalisierte Zeit enthält die Zeitzone. Der gespeicherte Wert kann verzögert sein und belegt keine aktuelle Anwesenheit.

**Wire:** Antwort `{ asOf, accounts: [{ accountId, lastOnlineAt, deviceCount }], nextCursor }`. Zeiten sind ISO-UTC-Zeichenketten, `lastOnlineAt` und `nextCursor` dürfen `null` sein. Eine Seite enthält höchstens 50 Konten. **Nächste 50 Konten** ersetzt die sichtbare Seite; der Client übergibt den erhaltenen Cursor URL-kodiert als `?cursor=…`. Der Cursor trägt den letzten Sortierwert und die UUID, kein Offset; auch nach Löschung dieses Kontos kann weitergeblättert werden. Ein ungültiger Cursor liefert 400. Die Liste ist ein Live-Abruf, kein eingefrorener Snapshot: Konten, die während des Blätterns neu aktiv werden, können vor den Cursor rücken. **Aktualisieren** lädt eine in dieser Öffnung bereits verwendete Kontoliste wieder ab der ersten Seite. Nach erneutem Öffnen der Admin-Ansicht beginnt der Abruf erst beim Auswählen von **Konten**. Kein Polling oder Push.

Jede Seite prüft dieselbe aktuelle Sitzung, Adminrolle, Cloud-Bereitschaft und dasselbe Auth-Anfragelimit wie die Summenroute (401/403/429/503); Antworten sind `Cache-Control: no-store`. Speicherfehler liefern 503 mit `accounts-unavailable`, keine erfundene leere Liste. Die Kontoaktivität hat einen eigenen Datenstand sowie Lade-, Leer- und Fehlerzustand; ein Fehler lässt sich über **Aktualisieren** erneut abrufen. Abmelden, Kontowechsel und erkannter Rechteentzug leeren beide Anzeigen und verwerfen verspätete Antworten. Die Kontoliste wird ausschließlich im Arbeitsspeicher gehalten.
