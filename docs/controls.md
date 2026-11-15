# Steuerung und Neigung

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Eingabeauswahl

Pro Person ist genau eine Eingabe aktiv; wer eine andere wählt, ersetzt die bisherige. Neue Profile starten am Desktop mit WASD, auf Geräten ohne feinen Zeiger (Handy, Tablet) mit Touch. Ein angeschlossenes Gamepad ändert diese Vorgabe nie. Das Gamepad erscheint überall, wo der Browser die Gamepad-API anbietet, ist aber deaktiviert (mit Hinweis), bis ein Controller verbunden ist; ein bereits gewähltes Gamepad bleibt gewählt, auch wenn es getrennt wird. Alte Mehrfachauswahlen wandern beim Start auf ein Gerät: das erste unterstützte in der Reihenfolge Maus, WASD, Pfeiltasten, Gamepad, Touch, Neigung; die frühere Liste bleibt lokal gesichert. Die Auswahl gilt auf diesem Gerät je lokalem Profil (für Gäste separat), bleibt nach dem Neuladen erhalten und wird nicht per Cloud-Sync übertragen. Der Steuerungshinweis zeigt die gewählte Eingabe.

Im lokalen Zweispielermodus verwendet jede Person genau eine Eingabe. Eine gültige Aufteilung bleibt erhalten; kollidierende oder nicht verfügbare Startbelegungen werden automatisch aufgeteilt, soweit die vorhandenen Geräte das erlauben. Dabei ändern sich möglichst wenige Zuordnungen. Bei Gleichstand bleibt P1s Auswahl erhalten; Alternativen folgen der Reihenfolge Maus, WASD, Pfeiltasten, Gamepad, Touch. Belegte exklusive Eingaben sind für die andere Person deaktiviert.

Zwei Touch-Hälften können gemeinsam verwendet werden; zwei Gamepad-Zuordnungen benötigen zwei angeschlossene Controller. Ein verbundener Controller bleibt seiner Person zugeordnet, wenn der andere ausfällt. Fehlt eine gewählte Eingabe, bleibt der Start gesperrt, bis das Gerät wieder verfügbar ist oder eine passende Alternative gewählt wird. Der Hinweis steht direkt bei den Eingabefeldern. Im Turnier werden Kollisionen weiterhin vor dem jeweiligen Match manuell aufgelöst.

## Gamepad im Menü

Mit einem vom Browser als Standard-Gamepad erkannten Controller führen Steuerkreuz und linker Stick durch die Menüs wie die Pfeiltasten. Gedrückthalten wiederholt die Richtung. A bestätigt die fokussierte Auswahl, B geht wie Esc eine Ebene zurück. Start pausiert ein laufendes Match und setzt es aus dem Pausenmenü fort.

Dabei erscheint der vorhandene Fokusring; Maus- oder Touch-Eingabe blendet ihn wieder aus. Die Menübedienung funktioniert auch, wenn für das Match eine andere Eingabe gewählt ist. Controller ohne Standard-Mapping behalten ihre bisherige Spielsteuerung.

## Touch-Steuerung

Im Einzelspiel mit „Stick nach oben“ startet der Stick an jeder Stelle des Bildschirms, auch bei festen Bedienelementen. Nur das Hochziehen des Sticks löst einen Sprung aus; Tippen und weitere Finger springen nicht. Die feste Anzeige bleibt an ihrem Anker, die schwebende erscheint am Berührpunkt. Loslassen und erneutes Hochziehen funktionieren wie bisher.

Mit „Sprungknopf“ bleibt links der Stick und rechts die Tippfläche zum Springen. Im lokalen Zweispielermodus bleibt die linke Hälfte P1 und die rechte Hälfte P2 zugeordnet.

Beim Spielstart zeigt ein dreisekündiger Hinweis die Steuerung. Mit fester Touchsteuerung liegen die animierten Grafiken genau auf den Positionen und in der Größe des Sticks und Sprungknopfs, auch bei aktiviertem Auto-Ausblenden. Bei „Stick nach oben“ erscheint dort nur der Stick mit einer Bewegung nach oben. Der Hinweis lässt Berührungen durch; schwebende Steuerung und lokale Touch-Hälften behalten ihre bisherige Hinweisplatzierung.

## Neigungssteuerung

Auf Geräten mit Neigungssteuerung lässt sich die Neigungssensibilität ausschließlich in den Einstellungen von 1 bis 10 einstellen. In der Begrüßung, im Match-Setup, im Turnier-Setup und in der Turnierübersicht bleibt Neigung als Eingabe wählbar; dort erscheint kein Sensibilitätsregler. Höhere Werte reagieren auf weniger Kippen; Standard 5 erhält das bisherige Spielgefühl. Die Wahl gilt für alle lokalen Profile auf diesem Gerät, bleibt nach dem Neuladen erhalten und wirkt auch nach einer Änderung während einer Matchpause.

„Neigung neu ausrichten“ steht ausschließlich in den Einstellungen, auch während eines Matches über das Zahnrad oben rechts: Der aktuelle Haltewinkel wird zur neutralen Mitte. Beschriftung, Erklärung und Bestätigung folgen der gewählten Sprache; ohne Sensorfreigabe ist die Aktion deaktiviert.
