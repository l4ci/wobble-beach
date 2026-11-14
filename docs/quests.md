# Quests

[Dokumentation](README.md) · [Konten und Spielstände](accounts.md)

Jedes lokale Profil erhält drei tägliche und zwei wöchentliche Quests. Der Katalog umfasst 18 tägliche und 14 wöchentliche Kandidaten. Event-Quests gehören nicht zu dieser Version. Es gibt kein Neuwürfeln und keinen Abholen-Knopf: Beim Erreichen des Ziels wird Gold automatisch gutgeschrieben, ohne XP, Schwierigkeitsfaktor oder Serienmultiplikator. Der Puristenmodus blendet die Oberfläche aus; Fortschritt und Gold laufen weiter.

Die täglichen Plätze A/B/C zahlen 5/10/15 Gold, die wöchentlichen R/V 30/50 Gold. Das sind höchstens 30 Gold täglich und 80 Gold für eine volle Woche, zusammen 290 Gold in sieben Tagen. Platz B zieht gewöhnliche/Custom-Quests im Verhältnis 80/20, Platz R im Verhältnis 75/25. Ziel und Belohnung stehen nach der Zuteilung fest. Bei einer ersten Zuteilung während der Woche sinken wöchentliche Zählziele auf `ceil(Ziel × verbleibende Tage / 7)` und Gold auf `floor(Gold × verbleibende Tage / 7)`, jeweils mindestens 1. Besuchstage, verschiedene Farben und Bot-Stufen behalten ihre kleinen ganzzahligen Ziele; Besuchstage müssen in die Restwoche passen.

Die erste Aktivierung speichert die IANA-Zeitzone des Profils dauerhaft. Tägliche Quests wechseln um Mitternacht, wöchentliche am Montag um 00:00 in dieser Zone, auch nach einer Reise oder auf einem anderen Gerät. Sommerzeitgrenzen sind Kalendergrenzen, keine festen 24-Stunden-Intervalle. Zurückstellen der Uhr öffnet keine älteren Quests erneut; übersprungene Zeiträume werden nicht nachgeholt.

Jede Quest hat ihre eigene Modusbedingung. Regulär beendete Spiele zählen; Replays, reines Bot-Zuschauen und abgebrochene Spiele zählen nicht. Erlaubt eine Quest Custom, nennt ihre Bedingung die Mindestlänge von 15 Punkten pro Satz. Standard-Turbo bleibt bei passenden Quests erlaubt. Online-Custom-Spiele können die dafür erlaubten Quests erfüllen, obwohl sie weiterhin kein gewöhnliches Match-Gold und keine Match-XP vergeben. Punkte zählen über alle gespielten Sätze, ein Sieg ist ein Matchsieg. Ausrüstung, Farbe, Ball und Regeln werden beim Matchstart festgehalten. Der Fortschritt wird beim Matchende begrenzt auf das Ziel gespeichert; Überschüsse wandern nicht in den nächsten Zeitraum.

Ein Match über eine Resetgrenze zählt zu den beim Start festgehaltenen Quests. Dafür dürfen höchstens ein älterer Tages- und ein älterer Wochenzeitraum vorübergehend erhalten bleiben. Neuladen setzt ein unvollendetes Match nicht fort. Wird eine benötigte Farbe oder Kosmetik aus dem Katalog entfernt, wird nur die betroffene Quest durch das vorgesehene Turbo-Ziel ersetzt; Identität, Fortschritt und bereits gutgeschriebenes Gold bleiben erhalten. Ein kleineres Profilinventar allein verändert eine bereits zugeteilte Quest nicht.

Der Quest-Dialog verwendet wie die Statistik die gemeinsamen Tabs für „Heute“ und „Diese Woche“. „Schließen“ steht unten rechts; Escape und die Schaltfläche geben den Fokus an den Menü- oder Pause-Eintrag zurück. Bei mehreren beteiligten Profilen startet der Fokus in der Profilauswahl, sonst auf dem aktiven Tab. Die Liste scrollt bei geringer Bildschirmhöhe, während die Schließen-Aktion erreichbar bleibt.

## Speicherung und Synchronisation

`ProfileStats.quests` ist optional und liegt zusammen mit `gold` und `goldEarned` im Dokument `stats:<profileId>`. Eine abgeschlossene Quest enthält den Beleg `quest:<Quest-ID>`; abgeschlossener Fortschritt und Beleg gehören zusammen. Fortschritt, Beleg und Gold werden gemeinsam gespeichert. Wiederholte Zustellung oder Wiederholung eines fehlgeschlagenen Schreibversuchs zahlt nicht erneut.

Ein fehlendes Feld bleibt bis zur ersten Aktivierung fehlend; ältere Spielstände werden nicht vorsorglich umgeschrieben. Unbekannte Schemaversionen und beschädigte Quests bleiben beim Lesen, Schreiben und Synchronisieren unverändert erhalten. Der strikte Parser gibt dafür keinen spielbaren Zustand zurück: Laufzeitcode darf daraus weder neue Quests noch Gold erzeugen. Es gibt keine automatische Reparatur beschädigter Auszahlungen.

Die Synchronisation übernimmt denselben gespeicherten Quest-Stand. Offline können Geräte abweichen. Bei einem Konflikt gilt die vorhandene Wahl des gesamten Spielstands: Gold und Quest-Belege werden zusammen übernommen, Fortschritte oder Guthaben verschiedener Stände werden nicht addiert. Eine ausgewählte bereits gutgeschriebene Quest zahlt nicht nochmals. Gast-Outbox, Cursor und ausstehende Änderungen werden durch dieses zusätzliche Stats-Feld nicht zurückgesetzt.
