# Kosmetik und Stranddekoration

[Dokumentation](README.md) · [Projektstart und Befehle](../README.md)

## Bot-Identitäten

Bots tragen zufällige Namen und Outfits aus dem bestehenden Kosmetikkatalog. Setup und Spiel zeigen dieselbe Identität mit Roboterzeichen und übersetzter Schwierigkeit, etwa „🤖 Pixel Pirat (Schwer)“. Name und Outfit bleiben über Sätze, Pause und Sprachwechsel erhalten; ein neues Match oder der automatische Neustart bei Bots gegen Bots lost sie neu aus. Im Puristen-Modus erscheinen die Standardfiguren. Die Bot-Outfits verändern weder Besitz noch Spielstärke.

## Stranddekoration

Ein Klick oder Tipp auf das Kreuzfahrtschiff lässt es auseinanderbrechen und sinken. Die Drachenschnur reißt an der berührten Stelle, der Drachen fliegt davon. Sandburgen fallen bei direkter Berührung oder einer Landung in der Nähe zusammen. Diese Dekoration verändert weder Spielphysik noch Punkte oder Belohnungen.

## Kontaktbogen und Qualitätsprüfung

`pnpm asset:sheet <teil-id> --out docs/asset-sheets/<teil-id>.png` zeigt Verformungen, Gegenrichtung, Kopfformen und Farbvarianten im PR-Streifen. Darunter stehen Rahmen-, Spiegel-, Farb- und Gesichtsmesswerte. Rahmenverletzungen, Spiegelabweichung ab 3 %, Farbänderung bis 30 % und Ruhe-Gesichtsüberdeckung über 2 % enden nach dem PNG-Schreiben mit Exit 1. Extrem-Gesichtsüberdeckung und Körperkontakt sind Warnungen. Details und Ausnahmen stehen im [Cosmetic-Skill](../.claude/skills/new-cosmetic/SKILL.md).
