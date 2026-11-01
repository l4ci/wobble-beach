# Inventar als Umkleide

Stand 2026-11-01. Mockup: `docs/design/2026-11-01-inventar-umkleide.html`, Abschnitt 2 (Variante A) und 5 (Hochformat). Das Mockup ist die visuelle Referenz; wo Text und Mockup abweichen, gilt dieses Dokument.

## Absicht

Das Inventar zeigt heute vier Chip-Reihen in einer Karte, die sich über die Menü-Figur legt und den Hintergrund abdunkelt. Man sieht nicht, was man anzieht. Künftig bleibt die Menü-Figur stehen, die Kamera fährt an sie heran, rechts klappt ein Panel mit Kategorien und Kacheln auf. Jede Auswahl ist sofort an der Figur zu sehen. Teile, die man nicht besitzt, lassen sich probeweise anziehen und direkt kaufen.

Warum: Skins sind ein Roadmap-Pfeiler. Anziehen ohne Vorschau fühlt sich nach Formular an, nicht nach Spiel. Die Figur ist im Menü schon da, sie muss nur ins Bild.

## Ziele

- Die echte Menü-Figur (Blob 0 auf dem Canvas) ist die Vorschau. Equip wirkt im nächsten Frame.
- Kamera-Zoom auf die Figur beim Öffnen, zurück beim Schließen. Im Querformat füllt die Figur etwa 55 % der Breite und schneidet unten an, der Kopf ist Blickfang. Im Hochformat füllt sie die obere Hälfte.
- Panel rechts (Querformat) bzw. Bottom-Sheet (Hochformat) mit vier Kategorien (Kopfform, Kopf, Augen, Hüfte) und Kachel-Raster.
- Farbvarianten eines Teils sind Farbpunkte unter dessen Kachel, keine eigenen Kacheln.
- Nicht besessene Teile und Varianten stehen im Raster, mit Schloss und Preis. Tippen zeigt sie probeweise an der Figur und bietet den Kauf an. Kauf = Gold abziehen, ins Inventar, anziehen.
- Der Shop-Screen bleibt bestehen und unverändert. Beide Wege kaufen über denselben Service-Aufruf.

## Nicht-Ziele

- Keine neuen Items, keine neuen Slots.
- Kein Umbau des Shop-Screens.
- Keine Kamera im Match, keine Replays. Die Kamera wird so gebaut, dass das später geht, aber nur das Menü nutzt sie.
- Kein Ziehen des Bottom-Sheets per Geste. Feste Höhe, Inhalt scrollt.
- Keine Drehung der Figur, keine Anzieh-Animation der Teile.

## Anti-Ziele

- Figur abgedunkelt, unscharf oder von der Karte verdeckt. Dann ist das Ziel verfehlt.
- Eine zweite Zeichen-Routine für die Vorschau (SVG-Kopie, eigener Blob-Renderer). Es gibt genau einen Weg, einen Blob zu malen.
- Equip hinter einem Bestätigen-Knopf. Anziehen ist sofort und sofort gespeichert. Nur Kaufen fragt.
- Visuelle Toleranz anheben oder Menü-Szenarien neu referenzieren. Bei Zoom 1 muss der Canvas pixelgleich zu heute sein.

## Rahmen

- Modulregeln aus `CLAUDE.md` und dem Architektur-Test gelten. Kamera-Zustand und Tween sind browserfrei und liegen in `game/`; `render/` liest ihn nur.
- `sim/` bleibt unberührt. Die Kamera ist reine Darstellung.
- Persistenz nur über die bestehenden Service-Funktionen (`equipItem`, `unequipSlot`, `buyItem`). Die Vorschau eines nicht gekauften Teils wird nie gespeichert.
- Visuelle Szenarien `inventory` und `inventory-mobile` (Vergleich gegen Referenz) bekommen neue Referenzbilder in einem eigenen Commit. Alle anderen Szenarien bleiben unverändert und müssen bestehen.
- Determinismus im Test: Die Szenarien laufen mit `reducedMotion: 'reduce'` in Playwright oder warten, bis der Tween abgeschlossen ist; der Builder nimmt den Weg, der zum bestehenden Harness passt. Kachel-Canvases dürfen keinen Zufall ziehen.
- Tastatur und Esc: `inv-back` schließt wie heute. Fokus-Reihenfolge im Panel: Kategorien, dann Kacheln, dann Zurück.

## Entschieden

### Kamera

- `render/view.ts` berechnet weiter den Letterbox-Fit. Neu kommt eine Kamera dazu: Fokuspunkt in Weltkoordinaten plus Zoom-Faktor. Die effektive Transformation ist Fit mal Zoom um den Fokus. Bei Zoom 1 ist sie identisch zur heutigen, unabhängig vom Fokus.
- Der sichtbare Weltausschnitt (`x0..x1`, `y0..y1`), den `drawBackground` zum Auffüllen nutzt, folgt der effektiven Transformation, sonst reißt der Himmel.
- Zoom und Fokus werden getweent: etwa 350 ms, ease-out, beim Öffnen und Schließen. Tween läuft im Spiel-Loop auf Basis der Frame-Zeit, nicht im Renderer. Bei `prefers-reduced-motion` springt die Kamera.
- Zielwerte im Querformat: Figur etwa 55 % der Viewport-Breite, Körper unten angeschnitten, Kopf im oberen Drittel, rechte 43 % frei fürs Panel. Hochformat: Figur etwa 60 % der Breite, Fokus auf Kopfhöhe, untere 52 % frei fürs Sheet. Die genauen Zahlen stimmt der Builder am Mockup ab; sie hängen von der Blob-Geometrie und dem Seitenverhältnis ab und dürfen pro Orientierung getrennt definiert sein.
- Die Blickrichtung der Augen (`look`) folgt weiter dem Zeiger. Die Umrechnung Zeiger zu Welt muss die Kamera berücksichtigen.
- Aufteilung über die Modulgrenzen: Der Kamera-Zustand mit Ziel, Ist-Wert und Tween liegt browserfrei in `game/` (etwa `game/camera.ts`) und wird vom Loop fortgeschrieben. `render/view.ts` bekommt den Ist-Wert als reine Daten (Fokus, Zoom) und leitet daraus die effektive Transformation und den sichtbaren Ausschnitt ab. `app/` kopiert pro Frame den Ist-Wert nach `view`, bevor es zeichnet, und nutzt `view` auch für Zeiger-zu-Welt. Damit braucht der Architektur-Test keine neue Ausnahme: `render` importiert nichts aus `game`, `input` auch nicht.
- Bei flachen Viewports (Querformat Handy) wird der Fokus aus dem Seitenverhältnis abgeleitet, sodass die Figur links vom Panel bleibt. Feste Werte pro Orientierung sind der Ausgangspunkt, der Fokus-x darf von der Breite abhängen.
- Idle-Wobble und Mimik der Menü-Figur bleiben wie heute.

### Panel

- Der Inventar-Screen (`ui/screens/inventory.ts`) wird neu gebaut, bleibt aber Template + Handler + `render()`. Er verlässt den zentrierten Karten-Modus: kein Dim, kein Blur, keine zentrierte Karte. Querformat: Panel rechts, Höhe fast voll, Breite etwa 43 %. Hochformat: Sheet unten, etwa 52 % der Höhe, abgerundete Oberkante.
- Kopfzeile: Titel „Umkleide“ und Gold-Stand des aktiven Profils. Nach einem Kauf aktualisiert.
- Kategorien: senkrechte Leiste links im Panel (Querformat) bzw. waagrechte Reihe oben im Sheet (Hochformat). Vier Einträge mit Icon und Beschriftung: Kopfform, Kopf, Augen, Hüfte. Genau eine aktiv. Start-Kategorie: Kopf.
- Kachel-Raster: drei Spalten. Eine Kachel pro Teil (`part`), nicht pro Item. Für Slots außer Kopfform zuerst eine Kachel „Keins“.
- Kachel zeigt eine Vorschau des Teils, den Namen und bei Teilen mit Varianten eine Reihe Farbpunkte: Grundfarbe zuerst, dann die Varianten in der Reihenfolge aus `data/items.ts`.
- Zustände: Kachel „an“, wenn im Slot ein Item dieses Teils getragen wird; Farbpunkt „an“, wenn genau dieses Item getragen wird. Eine Kachel gilt als besessen, sobald irgendein Item des Teils im Inventar ist (Basis oder Variante; der Kauf-Service verlangt keine Basis, das bleibt so). Nicht besessene Kachel: Schloss-Badge mit dem Preis der Basis. Nicht besessene Farbpunkte, auch der Basis-Punkt, sind gedimmt und einzeln kaufbar.
- Vorschau in der Kachel: kleines Canvas, das das Teil mit seiner `draw`-Routine auf einem neutralen Kopf malt. Kopfform-Kacheln zeigen die Kopfkontur. Das ist derselbe Zeichencode wie am Blob, nur mit anderem `PartFrame`.
- Fußzeile: „← Zurück“ und der Hinweis „Wird sofort gespeichert“.

### Interaktion

- Tippen auf eine besessene Kachel, die nicht „an“ ist, zieht das erste besessene Item des Teils an (Basis bevorzugt, sonst die erste besessene Variante in Listenreihenfolge). Tippen auf eine „an“-Kachel zieht den Slot aus, egal welche Variante gerade getragen wird (nicht bei Kopfform). Tippen auf einen besessenen Farbpunkt zieht genau diese Variante an, auch wenn die Kachel schon „an“ ist. „Keins“ zieht aus.
- Tippen auf etwas Nicht-Besessenes (Kachel oder Farbpunkt) setzt eine Vorschau: die Figur trägt das Teil, Kachel und Punkt sind „an“ markiert, und links unten erscheint die Kauf-Leiste: Name, Preis, „Kaufen“, „Nein“. Reicht das Gold nicht, ist „Kaufen“ inaktiv und zeigt „Noch N Gold“.
- „Kaufen“ ruft den Kauf-Service und zieht das Item an. „Nein“, Kategorie-Wechsel, Tippen auf ein besessenes Item, nochmaliges Tippen auf die Vorschau-Kachel oder Schließen verwerfen die Vorschau; die Figur trägt wieder den gespeicherten Skin. Tippen auf einen anderen nicht besessenen Punkt wechselt die Vorschau.
- Gold-Stand und Kauf-Prüfung („Noch N Gold“) holt der Screen über denselben Zugang wie `shop.ts` heute (Kaufstatus und Gold aus dem Profil-Service). Fehlt dort etwas, wird `profileActions` erweitert, nicht der Screen mit eigenem Zugriff auf Statistiken.
- Die Vorschau ändert nur den Menü-Skin im Session-Zustand (`session.skins[0]`), nie das Profil. Dafür bekommt `game/skins.ts` eine Funktion, die aus gespeichertem Skin plus Item den Probe-Skin bildet, ohne Besitz zu prüfen, und eine, die auf das Profil zurücksetzt.
- Der Kauf-Toast „Gekauft!“ bleibt.

### Navigation

- Öffnen wie heute über die Dock-Kachel. Beim Öffnen startet der Kamera-Tween, die Menü-Elemente außer Panel sind ausgeblendet.
- Schließen über Zurück oder Esc. Kamera fährt zurück, Hauptmenü erscheint.
- Shop öffnet sich weiter über seine Dock-Kachel und zeigt sich wie heute als zentrierte Karte.

## Dem Builder überlassen

- Wie die Kamera in `View` und `Scene` eingehängt wird (eigenes Feld, eigenes Modul `game/camera.ts` oder Teil des Session-Zustands) und wie der Loop den Tween fortschreibt.
- Exakte Zoom- und Fokuswerte je Orientierung sowie der Umschaltpunkt zwischen Panel und Sheet (vorhandene Mobile-Breakpoints bevorzugen).
- CSS-Struktur, mit der das Inventar den zentrierten Karten-Modus von `#menu` verlässt, ohne die anderen Karten zu verändern.
- Ob die Kachel-Canvases bei jedem `render()` neu gemalt oder gecacht werden.
- Reihenfolge der Kacheln innerhalb einer Kategorie (Vorschlag: Reihenfolge aus `ITEMS`).
- Verhalten, wenn kein Profil aktiv ist: Dock-Kachel ist heute schon gesperrt, das bleibt.

## Offene Risiken

- Das Architektur-Regelwerk sagt nichts darüber, ob `ui/` aus `render/skins/` importieren darf. Der Architektur-Test entscheidet; falls verboten, bekommt `app/` eine kleine Brücke, die der Inventar-Screen über seine Abhängigkeiten erhält.
