# Quests

[Dokumentation](README.md) · [Konten und Spielstände](accounts.md)

Jedes lokale Profil erhält drei tägliche und zwei wöchentliche Aufgaben. Der Katalog umfasst 18 tägliche und 14 wöchentliche Kandidaten. Event-Aufgaben gehören nicht zu dieser Version. Es gibt kein Neuwürfeln und keinen Abholen-Knopf: Beim Erreichen des Ziels wird Gold automatisch gutgeschrieben, ohne XP, Schwierigkeitsfaktor oder Serienmultiplikator. Der Puristenmodus blendet die Oberfläche aus; Fortschritt und Gold laufen weiter.

Die täglichen Plätze A/B/C zahlen 5/10/15 Gold, die wöchentlichen R/V 30/50 Gold. Das sind höchstens 30 Gold täglich und 80 Gold für eine volle Woche, zusammen 290 Gold in sieben Tagen. Platz B zieht gewöhnliche/Custom-Aufgaben im Verhältnis 80/20, Platz R im Verhältnis 75/25. Ziel und Belohnung stehen nach der Zuteilung fest. Bei einer ersten Zuteilung während der Woche sinken wöchentliche Zählziele auf `ceil(Ziel × verbleibende Tage / 7)` und Gold auf `floor(Gold × verbleibende Tage / 7)`, jeweils mindestens 1. Besuchstage, verschiedene Farben und Bot-Stufen behalten ihre kleinen ganzzahligen Ziele; Besuchstage müssen in die Restwoche passen.

Die erste Aktivierung speichert die IANA-Zeitzone des Profils dauerhaft. Tägliche Aufgaben wechseln um Mitternacht, wöchentliche am Montag um 00:00 in dieser Zone, auch nach einer Reise oder auf einem anderen Gerät. Sommerzeitgrenzen sind Kalendergrenzen, keine festen 24-Stunden-Intervalle. Zurückstellen der Uhr öffnet keine älteren Aufgaben erneut; übersprungene Zeiträume werden nicht nachgeholt.

Jede Aufgabe hat ihre eigene Modusbedingung. Regulär beendete Spiele zählen; Replays, reines Bot-Zuschauen und abgebrochene Spiele zählen nicht. Erlaubt eine Aufgabe Custom, nennt ihre Bedingung die Mindestlänge von 15 Punkten pro Satz. Standard-Turbo bleibt bei passenden Aufgaben erlaubt. Online-Custom-Spiele können die dafür erlaubten Quests erfüllen, obwohl sie weiterhin kein gewöhnliches Match-Gold und keine Match-XP vergeben. Punkte zählen über alle gespielten Sätze, ein Sieg ist ein Matchsieg. Ausrüstung, Farbe, Ball und Regeln werden beim Matchstart festgehalten. Der Fortschritt wird beim Matchende begrenzt auf das Ziel gespeichert; Überschüsse wandern nicht in den nächsten Zeitraum.

Ein Match über eine Resetgrenze zählt zu den beim Start festgehaltenen Aufgaben. Dafür dürfen höchstens ein älterer Tages- und ein älterer Wochenzeitraum vorübergehend erhalten bleiben. Neuladen setzt ein unvollendetes Match nicht fort. Wird eine benötigte Farbe oder Kosmetik aus dem Katalog entfernt, wird nur die betroffene Aufgabe durch das vorgesehene Turbo-Ziel ersetzt; Identität, Fortschritt und bereits gutgeschriebenes Gold bleiben erhalten. Ein kleineres Profilinventar allein verändert eine bereits zugeteilte Aufgabe nicht.

## Speicherung und Synchronisation

`ProfileStats.quests` ist optional und liegt zusammen mit `gold` und `goldEarned` im Dokument `stats:<profileId>`. Ein abgeschlossener Auftrag enthält den Beleg `quest:<Aufgaben-ID>`; abgeschlossener Fortschritt und Beleg gehören zusammen. Fortschritt, Beleg und Gold werden gemeinsam gespeichert. Wiederholte Zustellung oder Wiederholung eines fehlgeschlagenen Schreibversuchs zahlt nicht erneut.

Ein fehlendes Feld bleibt bis zur ersten Aktivierung fehlend; ältere Spielstände werden nicht vorsorglich umgeschrieben. Unbekannte Schemaversionen und beschädigte Aufgaben bleiben beim Lesen, Schreiben und Synchronisieren unverändert erhalten. Der strikte Parser gibt dafür keinen spielbaren Zustand zurück: Laufzeitcode darf daraus weder neue Aufgaben noch Gold erzeugen. Es gibt keine automatische Reparatur beschädigter Auszahlungen.

Die Synchronisation übernimmt denselben gespeicherten Aufgabenstand. Offline können Geräte abweichen. Bei einem Konflikt gilt die vorhandene Wahl des gesamten Spielstands: Gold und Aufgabenbelege werden zusammen übernommen, Fortschritte oder Guthaben verschiedener Stände werden nicht addiert. Ein ausgewählter bereits gutgeschriebener Auftrag zahlt nicht nochmals. Gast-Outbox, Cursor und ausstehende Änderungen werden durch dieses zusätzliche Stats-Feld nicht zurückgesetzt.
