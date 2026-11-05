# Kosmetik und Stranddekoration

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Ball-Skins

Die Umkleide enthält die Kategorie **Bälle**. Der Wobble-Beach-Logo-Ball ist kostenlos und bei neuen Profilen ausgerüstet. Alle anderen vorhandenen Bälle kosten jeweils 100 Gold, auch der weiße Ball. Es gibt keine Levelanforderung. Eine gesperrte Kachel öffnet die Kaufleiste; erst ein erfolgreicher Kauf erlaubt das Ausrüsten. Die markierte Kachel zeigt die gespeicherte Auswahl. Die Vorschau verändert weder Besitz noch Ausrüstung.

Jedes Profil hat genau einen ausgerüsteten Ball. Die früheren Ballwähler im Profil und in der Matchvorbereitung sowie die Zufallsauswahl entfallen. Die Ballgröße in benutzerdefinierten Spielregeln bleibt eine separate Einstellung.

Beim Start eines Matches werden die Bälle beider Teilnehmer übernommen. Angezeigt wird der Ball des aufschlagenden Spielers; er wechselt mit dem Aufschlagrecht nach der Punktvergabe. Berührungen des Gegners ändern ihn nicht. Gäste und Bots ohne Profil verwenden den Logo-Ball. Online sehen beide Seiten dieselbe Zuordnung. Ball-Skins verändern weder Flugbahn noch Kollisionsgröße oder Spielregeln.

Beim Laden älterer Spielstände bleibt ein gültiger, ausdrücklich gewählter Ball erhalten und wird dem Inventar hinzugefügt. Der kostenlose Logo-Ball kommt immer dazu. Frühere Zufallsauswahl und ungültige Werte werden zum Logo-Ball, ohne weitere Bälle freizuschalten. Besitz und Ausrüstung werden mit dem Profil gespeichert; der Kaufpreis mit dessen Goldbestand.

## Bot-Identitäten

Bots tragen zufällige Namen und Outfits aus dem bestehenden Kosmetikkatalog. Setup und Spiel zeigen dieselbe Identität mit Roboterzeichen und übersetzter Schwierigkeit, etwa „🤖 Pixel Pirat (Schwer)“. Name und Outfit bleiben über Sätze, Pause und Sprachwechsel erhalten; ein neues Match oder der automatische Neustart bei Bots gegen Bots lost sie neu aus. Im Puristen-Modus erscheinen die Standardfiguren. Die Bot-Outfits verändern weder Besitz noch Spielstärke.

## Stranddekoration

Ein Klick oder Tipp auf das Kreuzfahrtschiff lässt es auseinanderbrechen und sinken. Die Drachenschnur reißt an der berührten Stelle, der Drachen fliegt davon. Sandburgen fallen bei direkter Berührung oder einer Landung in der Nähe zusammen. Diese Dekoration verändert weder Spielphysik noch Punkte oder Belohnungen.

## Kontaktbogen und Qualitätsprüfung

`pnpm asset:sheet <teil-id> --out docs/asset-sheets/<teil-id>.png` zeigt Verformungen, Gegenrichtung, Kopfformen und Farbvarianten im PR-Streifen. Darunter stehen Rahmen-, Spiegel-, Farb- und Gesichtsmesswerte. Rahmenverletzungen, Spiegelabweichung ab 3 %, Farbänderung bis 30 % und Ruhe-Gesichtsüberdeckung über 2 % enden nach dem PNG-Schreiben mit Exit 1. Extrem-Gesichtsüberdeckung und Körperkontakt sind Warnungen. Details und Ausnahmen stehen im [Cosmetic-Skill](../.claude/skills/new-cosmetic/SKILL.md).
