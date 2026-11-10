# Optionale Spielerkonten

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Im Cloud-Build gibt es im Hauptmenü keinen eigenen Konto-Knopf. Das Profil-Pill öffnet das Profil; der Reiter **Konto** dort führt zur Anmeldung per E-Mail-Link. Am Pill zeigt ein gelber Punkt eine fehlende Anmeldung, ein grünes Häkchen eine aktive Sitzung; der zugängliche Name des Pills nennt den Zustand („… · angemeldet“ bzw. „… · nicht angemeldet“). Im Puristenmodus entfällt nur der gelbe Punkt. Ohne konfigurierten Kontodienst trägt das Pill weder Zeichen noch Zusatz.

## Profil und Konto

Profil und Konto liegen auf einem Bildschirm mit zwei Reitern: **Profil** (Name, Land, Profilwechsel, Profil löschen, Knopf **Statistik & Erfolge**) und **Konto**. Ohne konfigurierten Kontodienst entfällt die Reiterzeile; ohne Profil (Link vor der Begrüßung) gibt es nur den Reiter Konto. Statistik und Erfolge sind ein eigener Bildschirm mit zwei Chips; sein Zurück führt zum Profil. Adressen: `/profile`, `/profile/account`, `/profile/stats`, `/profile/achievements`; `/account` ist ein Alias für `/profile/account` und wird dorthin umgeschrieben.

Der Reiter Konto zeigt von oben nach unten:

1. die Identität: „Du spielst als Gast.“ oder „Angemeldet als {E-Mail}“ (mit Zusatz für Admins), dazu **Abmelden** bei bestehender Sitzung. Die E-Mail-Adresse stammt aus der Sitzungsantwort und liegt nur im Speicher; hat die Sitzung keine, steht dort nur „Angemeldet“;
2. das E-Mail-Feld für den Anmeldelink, solange keine Sitzung besteht, auch nach einem gesendeten Link (dann als erneutes Senden) und bei einem abgelehnten Link. Mit Sitzung ist das Feld ausgeblendet;
3. eine Statuszeile mit höchstens einer Aktion: Gast, Link empfangen (**Anmeldung bestätigen**), Spielstand synchronisiert (Verweis auf die Backups), Spielstand wählen, Gerät noch nicht verbunden (**Gerät verbinden**), Konto deaktiviert (**Cloud wieder verbinden**), Synchronisation pausiert, fehlgeschlagen oder begrenzt (**Erneut prüfen**) und abgemeldet. Ein empfangener Link hat Vorrang vor jedem anderen Zustand;
4. bei einer Auswahl die Kandidaten, bei gehaltenem Gaststand den Link zum ursprünglichen Gaststand und die Backup-Liste als Unteransicht mit eigenem Zurück;
5. die Kontolöschung hinter einem Link. Das Feld öffnet in den Stufen Anfordern, Gesendet (Knopf **Ausblenden**), Endgültig und Gelöscht; bei einem Fehler zeigt es den Grund mit erneutem Versuch und **Ausblenden**.

**Schließen** (und Escape) gilt für beide Reiter und folgt dieser Reihenfolge: Ist nach einem Link ein Ziel vorgemerkt, öffnet es dieses Ziel. Gibt es kein Profil, folgt die Begrüßung. Wurde das Profil aus den Einstellungen geöffnet oder läuft ein Match, kehrt es dorthin zurück. Sonst geht es zum Aufrufer des Profils: Moduswahl, Turnier oder Hauptmenü. Es führt also nicht immer ins Hauptmenü.

Gäste mit Fortschritt (ab Level 2 oder nach einem abgeschlossenen Match) sehen beim ersten geeigneten Hauptmenübesuch eine kleine Sprechblase über dem Profil-Pill. Sie erinnert daran, den Fortschritt mit einem Konto zu bewahren, und öffnet den Reiter Konto im Profil. Im Hochformat darf sie die Tagline überdecken, nie die Knopfreihen oder das Dock. Der Hinweis erscheint höchstens einmal pro Kalendertag und einmal pro geladener Seite; die letzte Anzeige wird in den lokalen Einstellungen gespeichert. Nach sechs Sekunden, bei einer Interaktion oder beim Verlassen des Hauptmenüs verschwindet er. Tab-Navigation erhält den Hinweis, damit er per Enter oder Leertaste geöffnet werden kann. Angemeldete Spieler und der Puristenmodus sehen keine Sprechblase. Sie wird höflich vorgelesen und übernimmt nicht den Tastaturfokus.

Ohne Konto bleibt das Spiel spielbar. Ein Link wird erst durch den Bestätigungsknopf verbraucht; der Browser, der ihn bestätigt, erhält die Sitzung. Ein anderer Browser, der den Link angefordert hat, wird dadurch nicht angemeldet. Der Client entfernt das Token sofort aus der Adresszeile. Sitzungen liegen in einem HttpOnly-/Secure-/SameSite-Cookie; Browser und API müssen dieselbe öffentliche Origin verwenden.

Anmeldelinks gelten standardmäßig 15 Minuten und können nur einmal bestätigt werden. Ist ein Link abgelaufen oder bereits verwendet, zeigt die Kontoansicht nach dem Bestätigungsversuch eine entsprechende Meldung und bietet einen neuen Link an. Eine bereits bestehende Sitzung bleibt dabei angemeldet. Auch das erneute Öffnen der Kontoansicht blendet die Meldung nicht aus.

Die Mailanforderung hat neben dem Minutenfenster (je IP `AUTH_REQUESTS_PER_IP`, je Adresse `AUTH_REQUESTS_PER_ADDRESS`) weitere Obergrenzen: je IP pro Stunde `AUTH_MAIL_PER_IP_PER_HOUR` (Standard 30) und pro Tag `AUTH_MAIL_PER_IP_PER_DAY` (100), je Adresse pro Stunde `AUTH_MAIL_PER_ADDRESS_PER_HOUR` (Standard 10) und pro Tag `AUTH_MAIL_PER_ADDRESS_PER_DAY` (20) sowie global über alle Adressen `AUTH_MAIL_GLOBAL_PER_HOUR` (500) und `AUTH_MAIL_GLOBAL_PER_DAY` (2000). Die Fenster beginnen mit der ersten Anforderung und laufen fest ab. Ist eine Grenze erreicht, antwortet die API wie beim Minutenlimit mit HTTP 429, `{"error":"rate-limit"}` und `Retry-After: 60`, und sendet keine Mail. Eine abgelehnte Anforderung zählt auf keine Grenze, auch nicht auf das Minutenfenster. Die IP-Grenzen verhindern, dass eine einzelne IP die globalen Grenzen ausschöpft und damit alle Anmeldelinks sperrt; dafür braucht es bei den Standardwerten mindestens 17 IPs pro Stunde und 20 IPs pro Tag. Mails mit Löschlinks für die Kontolöschung teilen sich alle diese Grenzen mit den Anmeldelinks, auch die Grenzen je Adresse: Wer an einem Tag viele Anmeldelinks angefordert hat, bekommt bis zum Ablauf des Fensters auch keinen Löschlink.

Konten speichern E-Mail-Adresse, interne Konto-ID, serverseitige Rolle sowie Token-/Sitzungsmetadaten. Spielprofile bleiben von der Kontoidentität getrennt. Der Betreiber muss den tatsächlich eingesetzten Maildienst und dessen Aufbewahrung sowie die eigene Infrastruktur-Backupregelung dokumentieren; das Repository legt keinen Dienst und keine externe Aufbewahrungsfrist fest. Abgelaufene Authentifizierungsdaten werden entsprechend ihrem technischen Lebenszyklus bereinigt. Keine erfundenen Fristen oder Zusagen zur sofortigen Löschung externer Logs.

**Profil löschen** in den Profileinstellungen entfernt das gewählte Profil samt Statistik, Erfolgen und lokalen Eingabepräferenzen. Auch das letzte Profil lässt sich außerhalb eines pausierten Spiels nach Bestätigung löschen: Danach erscheint die Begrüßung zum Anlegen eines neuen Profils. Bleiben weitere Profile übrig, wird das erste davon aktiv. Statistik und Erfolge haben keinen eigenen Zurücksetzen-Knopf. Die Kontositzung bleibt bei einer Profillöschung bestehen; für das Konto gibt es die gesonderte Kontolöschung.

Beim Verbinden zeigt die Kontoansicht die lokale Profilsammlung, die bisherige Geräte-Sicherung und den Kontostand. Unterschiedliche Ausgangsstände bleiben vor der ausdrücklichen Auswahl als benannte Wiederherstellungssicherungen erhalten. Die Sammlung umfasst Profile, Statistiken und Serien; Eingabepräferenzen und Einstellungen bleiben lokal pro Gerät und Konto. Gleichzeitige Änderungen führen erneut zur Auswahl. Eine ausgeschöpfte Sicherungsquote bricht die Auswahl ab, ohne einen Ausgangsstand zu ersetzen. Abmelden entfernt die lokale Kontosammlung auf diesem Gerät und aktiviert wieder den unveränderten Gastspielstand; Kontodaten werden nicht als Gast-Sicherung hochgeladen. Auch konkurrierende abgeschlossene Spiele in mehreren Tabs desselben Browsers bleiben als getrennte lokale Sammlungen erhalten. Die Kontoansicht zeigt diese zur ausdrücklichen Auswahl; vor der Auswahl werden alle Varianten als Kontosicherungen gespeichert. Statistiken und Belohnungen werden dabei nicht addiert. Scheitert das Sichern, bleiben die lokalen Alternativen bestehen.

Wählt ein weiteres Gerät den unveränderten Kontostand, werden ausstehende lokale Änderungen auf dem bisherigen Gerät automatisch synchronisiert. Eine erneute Spielstandauswahl ist dafür nicht nötig, auch wenn die lokale Änderung vor dem nächsten Cloud-Abruf erfolgt.

Die Kontolöschung benötigt einen frischen E-Mail-Nachweis und eine ausdrückliche Bestätigung. Sie entfernt Konto, Sitzungen, offene Anmeldelinks und alle verknüpften Anwendungs-Cloud-Sicherungen einschließlich Wiederherstellungssicherungen. Lokale Kopien bleiben spielbar, die automatische Cloud-Sicherung bleibt abgeschaltet. Auch ein später wieder online gehendes Gerät darf seinen widerrufenen Geräteschlüssel nicht durch automatische Neuregistrierung ersetzen. Eine erneute Cloud-Aktivierung erfordert eine bewusste Nutzeraktion. Infrastrukturbackups und Versanddienstlogs liegen außerhalb dieser Anwendungstransaktion; deren reale Aufbewahrung ist vor Aktivierung zu dokumentieren.

Nach erfolgreicher Kontolöschung führt die erneute Cloud-Aktivierung über eine neue E-Mail-Anmeldung, **Cloud ausdrücklich erneut verbinden** und die anschließende Spielstandauswahl. Auch bei gleicher E-Mail-Adresse entsteht eine neue Konto-ID. Ein anonymer Cloud-Neustart nach Kontolöschung wird derzeit nicht angeboten; lokales Gastspiel und die Sicherung zuvor nie verknüpfter Gastgeräte bleiben verfügbar.

## Sitzungsantwort

`GET /account` und `POST /account/confirm` liefern bei bestehender Sitzung `{ accountId, isAdmin, email, csrfToken }`. `email` ist die Adresse des Kontos. Der Client hält sie nur mit der Sitzung im Speicher und verwirft sie beim Abmelden, bei Ablauf (401) und nach der Löschung. Ältere Clients ignorieren das Feld; die Protokollversion bleibt gleich.

## Abgelaufene Sitzung

Bestätigt der nächste Kontoabruf mit HTTP 401 eine beendete Sitzung, erscheint „Du wurdest abgemeldet. Melde dich erneut an.“ zusammen mit dem Anmeldeformular. Das Profil-Pill zeigt sofort die fehlende Anmeldung an. Die aktive lokale Kontosammlung samt ausstehenden Änderungen, Konfliktkopien und kontolokalen Eingabepräferenzen wird auf diesem Gerät entfernt. Das Spiel lädt den ursprünglichen Gastspielstand; dessen Daten bleiben unverändert. Der Hinweis bleibt auch nach dem Neuladen sichtbar. Eine erfolgreiche ausdrückliche Abmeldung führt zum selben Zustand.

Für die erneute Anmeldung bleibt nur die Gerätebindung zum Konto erhalten. Nach der Anmeldung lädt das Spiel den aktuellen Kontostand aus der Cloud, ohne die entfernte Kopie zur Spielstandauswahl anzubieten. Eine unterbrochene Verbindung, ein Timeout oder ein Serverfehler entfernt keine Kontodaten, auch wenn anschließend ein neuer Anmeldelink angefordert wird. Meldet der Server bei einer ausdrücklichen Abmeldung, dass die Sitzung bereits beendet ist, wird die Abmeldung ebenfalls abgeschlossen. Die gesonderte Sperre nach Kontolöschung oder einem Cloud-Widerruf bleibt bestehen und bewahrt weiterhin die lokalen Kopien.

## Spielstand-Upgrade für Ball-Skins

Aktuelle Builds sichern Profile und Käufe über `/api/v3/sync` und `/api/v3/account/saves` samt Auswahl und Wiederherstellung. Die bisherigen Spielstandrouten (auch `/api/v2/...`) antworten für alte Clients mit `426 save-upgrade-required`. Ein alter Client kann seine aufbewahrte Offline-Kopie weiter nutzen, aber nicht mehr in die aktuelle Cloud schreiben. Ein neuer Client versucht bei einem älteren Server keine alte Ersatzroute; lokale Änderungen bleiben ausstehend.

Nach dem Upgrade alle offenen Spieltabs neu laden. Ein veralteter Tab auf derselben Origin kann weiterhin in den gemeinsamen Browserspeicher schreiben; die Cloud-Sperre schützt diesen lokalen Speicher nicht. Der unterstützte Betrieb verwendet nach dem Neuladen den aktuellen Build. Spielstände eines alten Builds auf einem anderen Gerät bleiben getrennt, bis beim späteren Upgrade ausdrücklich eine Sammlung gewählt wird. Die Auswahl **Konto** erhält die aktuellen Käufe. Eine bewusste Auswahl einer historischen lokalen Sammlung oder Wiederherstellung ersetzt den gesamten Stand einschließlich Gold und Inventar; sie addiert keine Ballrechte aus mehreren Ständen.

## Replay-API

Replays liegen getrennt von der synchronisierten Profilsammlung und ihren Wiederherstellungssicherungen. Die API speichert den JSON-Inhalt ohne Prüfung des Replay-Formats; die Wiedergabe muss der Client prüfen. Die Replay-Liste zeigt bei aktiver Anmeldung die höchstens 20 neuesten Kontoreplays. Jedes beendete Match wird zuerst auf dem Gerät gespeichert und anschließend hochgeladen. Scheitert der Upload, bleibt das Replay bis zum nächsten Versuch beim Matchende oder Öffnen der Liste erhalten, auch über das normale Geräte-Limit hinaus. Ausstehende Uploads gehören zum Konto, unter dem das Match beendet wurde; ein Kontowechsel lädt sie nicht in das neue Konto hoch.

Ist der Kontodienst nicht erreichbar, zeigt die Liste die fünf neuesten lokalen Replays mit einem Offline-Hinweis. Nach dem Abmelden erscheint wieder die lokale Liste. Vor der Wiedergabe prüft der Client jedes Replay durch Nachsimulation. Nicht abspielbare Kontoreplays bleiben löschbar. Bestätigtes Löschen eines Kontoreplays entfernt es auch auf dem Server; bei einem Fehler bleibt es in der Liste.

| Route | Zugriff | Antwort |
| --- | --- | --- |
| `GET /account/replays` | Sitzung und Geräteschlüssel | `{ replays: [{ id, createdAt, summary }] }`, neueste zuerst |
| `GET /account/replays/:id` | Sitzung und Geräteschlüssel | Gespeichertes JSON; `404` für unbekannte IDs und IDs anderer Konten |
| `PUT /account/replays/:id` | Sitzung, Geräteschlüssel, Origin und CSRF | JSON-Dokument speichern, `204` |
| `DELETE /account/replays/:id` | Sitzung, Geräteschlüssel, Origin und CSRF | Eintrag des angemeldeten Kontos löschen, `204` |
| `POST /replays/share` | Geräteschlüssel | Unabhängige Kopie speichern, `{ shareId }` |
| `GET /replays/:shareId` | Öffentlich, ohne Sitzung | Gespeichertes JSON oder `404` |

Die Pfade gelten hinter dem bestehenden `/api`-Proxy. `summary` enthält die vorhandenen Felder `names`, `score`, `sets`, `length` und `tournament` sowie `mode` aus `rules.mode`; unbekannte Dokumentformen erhalten eine leere Zusammenfassung. `createdAt` ist die serverseitige Erstellungszeit in Millisekunden. Erneutes Speichern derselben ID ersetzt den Inhalt und behält diese Zeit. Pro Konto bleiben höchstens 20 Einträge; ein zusätzlicher Eintrag entfernt den ältesten. Gleiche Zeiten werden nach ID sortiert. Das Löschen einer unbekannten ID ist ebenfalls erfolgreich.

Beide Upload-Routen erlauben bis zu 524288 Bytes (512 KiB) JSON; größere Requests erhalten `413`. Teilen ist auf zehn Requests pro Geräteschlüssel und Stunde begrenzt, danach folgt `429`. Mitgesendete Sitzungscookies unterliegen auch beim Teilen dem vorhandenen Origin-/CSRF-Schutz. Ohne Cookie genügt der Geräteschlüssel.

Freigaben laufen exakt 30 Tage nach ihrer Erstellung ab. Abgelaufene Freigaben liefern `404` und werden beim Lesen gelöscht; der Produktionsserver bereinigt zusätzlich beim Start und jede Stunde. Replay-Antworten verwenden `Cache-Control: no-store`. Kontolöschung entfernt die Kontoreplays innerhalb der bestehenden Löschtransaktion samt Journal-Wiederherstellung. Bereits geteilte Kopien bleiben bis zu ihrem Ablauf bestehen; das gilt auch beim Löschen eines Kontoreplays.
