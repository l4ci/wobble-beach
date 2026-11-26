# Menüs und Navigation

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

Das Film-Symbol im Hauptmenü öffnet die [lokalen Replays](replays.md).

## Browser-Adresse

`/de/` und `/en/` wählen die Sprache; Fragment-Routen wie `#/play/local` oder `#/settings` wählen die Ansicht. Die [vollständige URL-Zuordnung](navigation.md) beschreibt Direkteinstieg, Zurück/Vorwärts, Raum-Links und die Sicherheitsabfrage beim Verlassen laufender Matches.

## Umkleide

„Zurück“ oder ein Tipp auf die Szene außerhalb der Schublade schließt die Umkleide. Das gilt auch für die Spielerfigur. Eine ungekaufte Vorschau wird verworfen und die Kamera kehrt zur Hauptmenüansicht zurück. Aktionen in der Schublade sowie Ziehen oder Scrollen aus der Schublade heraus lassen sie geöffnet.

Der Tab „Sets“ erscheint, sobald ein Teil eines Sets besessen wird. „Set anlegen“ legt alle besessenen Teile des Sets an und lässt die übrigen Slots, wie sie sind; ein vollständiges Set trägt die Marke „Set komplett“.

## Pausemenü

Die Übersicht zeigt beide aktuellen Teilnehmer, Satzformat und effektives Tempo. Bei Bots steht die Schwierigkeit beim Namen. Online gelten die vereinbarten Raumregeln; im Turnier erscheinen die Teilnehmer der aktuellen Paarung. Diese Angaben lassen sich in der Pause nicht ändern. Auf schmalen Ansichten stehen Übersicht und Aktionen untereinander und lassen sich gemeinsam scrollen.

Bei Bot gegen Bot bietet das Pausemenü „Spiel beenden“ (Englisch: „End game“). In laufenden Matches mit menschlichen Spielern heißt die Aktion „Aufgeben“ beziehungsweise „Give up“.

## Quests

Das Hauptmenü zeigt [tägliche und wöchentliche Quests](quests.md) mit Fortschritt und Goldbetrag. Das Quest-Symbol neben dem Profil öffnet auf allen Ansichten die vollständige Liste. Seine Zahl zählt noch offene tägliche und wöchentliche Quests; abgeschlossene Quests mit ausstehender Speicherung zählen nicht dazu. Bei null offenen Quests entfällt die Zahl; im Pausemenü führt „Quests“ nach „Statistik“ zur gleichen Ansicht. Schließen oder Escape gibt den Fokus an den Auslöser zurück und setzt ein pausiertes Spiel nicht fort. Im lokalen Zweispielermodus lässt sich das Profil des Teilnehmers wählen.

Die Zeile unter jeder Quest nennt die erlaubten Modi und gegebenenfalls die Custom-Mindestlänge. Fortschritt stammt aus beendeten Matches. „Wird gespeichert“ und eine fehlgeschlagene Speicherung sind vom bereits gutgeschriebenen Gold getrennt; es gibt keinen Abholen-Knopf. Der Puristenmodus blendet Karte, Zugänge und Goldmeldungen aus, während Quests und Auszahlung weiterlaufen.

## Menüsprüche

Unter dem Logo steht pro Seitenbesuch ein zufälliger Spruch. Beim Wechsel zwischen Menüs oder Einstellungen bleibt er erhalten; ein Sprachwechsel übersetzt dieselbe Zeile. Auch die Spielauswahl hat einen eigenen Untertitel.

## Einstellungen

Das Zahnrad oben rechts öffnet die Einstellungen aus Hauptmenü, Spielauswahl, Match- und Turniervorbereitung, Spielplan und Online-Raum. Zurück oder Escape stellt dieselbe Ansicht wieder her; Entwürfe, Raum und Turnier bleiben erhalten. Während eines Matches öffnet es zuerst die normale Pause. Zurück führt in das Pausenmenü; erst „Fortsetzen“ setzt das Spiel fort. Online laufen Pausenfristen und das Pausenkonto während der Einstellungen weiter. Startet der Raum währenddessen, bleibt der Editor geöffnet und das neue Match wird regulär pausiert.

Im pausierten lokalen Zweispieler- oder Turniermatch lässt sich das Eingabegerät für jeden Teilnehmer einzeln wählen. Bereits exklusiv belegte Geräte sind gesperrt. Die Wahl gilt für die Match-Plätze; gespeicherte Profilpräferenzen bleiben erhalten.

Unter „Anzeige“ schaltet „Vollbild“ das Spiel bildschirmfüllend und wieder zurück. Unterstützt der Browser Vollbild für Webseiten, bietet das Hauptmenü es auf diesem Gerät einmal an. „Nein, danke“ und Escape schließen das Angebot; der Schalter bleibt erreichbar. Ohne Browser-Unterstützung steht an seiner Stelle der Hinweis, die Seite zum Startbildschirm hinzuzufügen, um ohne Browserleisten zu spielen. Das Hauptmenü zeigt diesen Hinweis einmal; Schließen oder Escape merkt sich das Gerät wie beim Vollbildangebot. Läuft die Seite bereits vom Startbildschirm im Standalone- oder Vollbildmodus, entfallen Hinweis und Angebot. Der Vollbildschalter bleibt verfügbar, soweit der Browser ihn unterstützt. Bei einem Einladungs- oder Raumlink wartet das Angebot beziehungsweise der Hinweis bis zur Rückkehr ins Hauptmenü nach dem Online-Ablauf. Während Onboarding, Beitritt, Lobby und Match wird es weder geöffnet noch als gezeigt gespeichert. Vollbild startet nur nach einem Klick oder Tipp. Escape oder eine Systemgeste können es wieder beenden; Spielstand und die bestehende Matchpause bleiben dabei erhalten.

## News

Links unter dem Logo zeigt das Hauptmenü die drei neuesten Meldungen (Titel, Datum, Auszug). Ein Klick öffnet den Artikel als Overlay mit „Schließen“ oben links sowie „Älter“ und „Neuer“ unten; die Adresse lautet `#/news/<id>`. Auf Telefonen und niedrigen Querformat-Ansichten (Breite bis 700 px oder Höhe bis 500 px) ersetzt ein rundes News-Symbol oben links die Liste. Das Symbol und die News-Überschrift zeigen denselben Ungelesen-Zähler. Für angemeldete Spieler zählen ungeöffnete Meldungen ab dem UTC-Kalendertag des vorigen Besuchs (`previousVisit`), auch auf einem neuen Gerät. Ältere Meldungen zählen nicht mehr; eine nur in der Liste gesehene Meldung kann dadurch beim nächsten Besuch als gelesen gelten. Gäste und Konten ohne vorigen Besuch zählen weiterhin ungeöffnete Meldungen der letzten 7 Tage. Bis die anfängliche Kontoabfrage abgeschlossen ist, bleiben die Zähler verborgen. Das Öffnen setzt eine Meldung sofort auf gelesen; der Lesestand liegt in den lokalen Einstellungen (`newsRead`), übersteht ein Neuladen und wird nicht synchronisiert.

Die Meldungen stehen als statischer Inhalt in `src/data/news.ts` (Deutsch und Englisch, Text im Markdown-Teilsatz aus `src/ui/markdown.ts`). Neue Meldungen entstehen im [Release-Ablauf](release.md) aus dem Changelog.
