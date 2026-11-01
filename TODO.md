# TODO

Nach dem Refactor offen. Decision-Nummern verweisen auf `DECISION-LOG.md`.

## Sim und Typen

- [ ] Strukturierte Grund-Codes statt deutscher Strings in `pointFor` (D23)
- [ ] `BlobCosmetic` (wob, sway, face, shrinkT, landT, atWall …) aus dem Sim-Zustand herauslösen (D21)
- [ ] `noUncheckedIndexedAccess` für `src/sim`, danach für das ganze Projekt (D07)
- [ ] Sim-Typ `Control` und Input-Typ `PlayerInput` angleichen
- [ ] Diskriminierte `Gimmick`-Union, damit das letzte `any` in `fx/` entfällt; `chips` `onPick` typisieren

## Tests

- [ ] Golden-Fixture für einen Bots-gegen-Bots-Lauf (D24)
- [ ] Draw-Count- und Reihenfolge-Tests für Partikel, `sandSpray`, Wolken
- [ ] Animations-Szenario mit kontrollierter Animationszeit (`document.getAnimations()`, `currentTime`) (D26)
- [ ] WebKit als zweites Playwright-Projekt (D06)
- [ ] Touch-Steuerung auf echtem Gerät prüfen (Spec §7.4; die Smoke-Spec ersetzt das nur automatisiert)

## Features und Entscheidungen

- [ ] `CloudRepository` für `SaveRepository`, inklusive Migration der localStorage-Daten
- [ ] Tote Sandburg-/Wurm-Reaktion auf Landung wieder aktivieren? Ein-Zeilen-Fix, Entscheidung beim User (D25)

## Typ-Kleinkram aus den Reviews

- [ ] Setter mit `ColorName | 'random'` statt `as 'random'`-Casts (match-setup)
- [ ] String-Literal-Unions für `from` in `showProfile`/`showSettings`
- [ ] Optionale `ScreenRegistry`-Felder zu Pflichtfeldern machen
- [ ] Ungenutztes `_root` in `mountTournamentOverlay` entfernen
- [ ] Ungenutzten `sticks`-Rückgabewert entfernen
- [ ] `hour` pro Seite lesen in `recordProfileGame` für exakte Parität (Code liest es einmal pro Spiel, Legacy pro Seite; vernachlässigbar)
- [ ] `AchievementUnlock.profileName` ist ungenutzt
- [ ] Router `back`/`backOf` und Gruppe `'card'` sind ungenutzt: `menuBack` über den Router verdrahten oder entfernen

## Tests und Harness (Review-Funde)

- [ ] `gen-golden.mjs` wirft im `pageerror`-Callback, dadurch scheitert der Lauf nie
- [ ] `isEliminated`-Test ist tautologisch; Double-Elimination-Podium und 3-Spieler-Freilos fehlen
- [ ] Kein automatisierter Test beendet ein Match (Profilstatistik, Erfolge, Toasts, Bracket Ende-zu-Ende, Settings-Reload ungetestet): geseedeter Smoke-Test oder `profile-service`-Test gegen `MemoryRepository`

## Architektur-Kleinkram (Review-Funde)

- [ ] `UiActions` hat 10+ Einträge: Kandidat für einen Profil-Service
- [ ] `menu.ts` aus `app/wiring.ts` herauslösen
- [ ] Speichern ist fire-and-forget (`void repo.save*`): `CloudRepository` braucht Fehlerbehandlung und Reihenfolge
- [ ] Boot hat über Schritt 1 hinaus keine Fehlergrenze

## Comic-Skins (Review-Funde)

- [ ] BlobCosmetic-Split: `face` aus `sim/types.ts` entfernen (Renderer liest es nicht mehr)
- [ ] Cap-Schirm zeigt immer nach +x (`PartFrame` braucht `facing`)
- [ ] `assignMenuSkins` setzt auch Seite 1 zurück: Profilbearbeitung in pausiertem 2P-Spiel verliert den Skin von Seite 1 (Seite 1 nur in `toMainMenu` zurücksetzen)
