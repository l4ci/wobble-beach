# Lizenzen

## Eigener Code und eigene Assets

Der Code und die selbst erstellten Assets stehen unter der MIT-Lizenz, siehe `LICENSE`. Die Audioeffekte werden zur Laufzeit synthetisiert (`src/audio/`); es gibt keine eingebundenen Audiodateien.

## Länderflaggen

Das Spiel zeigt 33 Länderflaggen plus die neutrale Flagge aus
[lipis/flag-icons](https://github.com/lipis/flag-icons/tree/ac7e0eb3259eb62aa6100c435607e2fe03896a97/flags/4x3),
Commit `ac7e0eb3259eb62aa6100c435607e2fe03896a97`, jeweils aus `flags/4x3/<code>.svg`.
Die unveränderten SVG-Inhalte liegen als Zeichenketten in
`src/render/icons/flag-registry.ts`; es gibt keine neue Paketabhängigkeit und keinen Laufzeitabruf.
Im DOM ist jede Flagge ein eigenes `<img>` (Data-URI), auf dem Canvas-HUD ein einmal dekodiertes Bild;
so kollidieren die IDs der SVGs (`flag-icons-de`, `kr-a` …) nie.

Lizenz: **MIT**, Copyright (c) 2013 Panayiotis Lipiridis. Der vollständige Copyright-
und Erlaubnistext steht in `src/ui/components/FLAG-ICONS-LICENSE.txt`. Der Minifier entfernt den
`@license`-Kommentar des Moduls, darum legt der Build den Hinweis als `licenses/flag-icons.txt`
neben das Spiel (Plugin `wobble-third-party-notices` in `vite.config.ts`, geprüft von
`tests/deploy/third-party-notices.mjs` in `pnpm test:deploy`). Eine sichtbare Namensnennung im Spiel fordert die Lizenz nicht.

## Material von Dritten (nicht MIT)

- **Luckiest Guy** (Schrift): Apache License 2.0.
- **Fredoka** (Schrift): SIL Open Font License 1.1.
- Beide Schriften kommen heute von Google Fonts (`index.html`). Das Selbst-Hosting mit den Lizenztexten ist eine eigene Änderung (PR #907); dort gehören die Lizenztexte hin.
- `tests/visual/fonts/` enthält Kopien derselben Schriften für die Playwright-Tests, mit denselben Lizenzen.

## `legacy/`

`legacy/` ist eingefroren und wird nicht geändert. Die Datei verweist auf dieselben Schriften und enthält keinen eigenen Lizenzhinweis. Die MIT-Lizenz gilt für den Code; für die Schriften gilt das oben Gesagte.

## Abhängigkeiten

`pnpm check:licences` liest `pnpm licenses list --prod --json` und schlägt fehl, wenn eine Lizenz nicht auf der Erlaubnisliste in `scripts/check-licences.mjs` steht (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0, Unlicense, Python-2.0, MIT-0). Stand: MIT, ISC, Apache-2.0, BSD-3-Clause und MIT-0 (nodemailer). Geprüft wird nur, was ausgeliefert wird: die Produktionsabhängigkeiten von Wurzel, `packages/server` und `packages/shared` samt indirekten Abhängigkeiten. Der Wurzel-Aufruf deckt alle drei Projekte ab, `-r` ist nicht nötig. Der Client bündelt keine Drittbibliothek, das Server-Image bündelt nur eigenen Code und lädt `dependencies` zur Laufzeit. Test- und Entwicklungswerkzeuge (zum Beispiel `axe-core`, MPL-2.0) werden nicht geprüft; MPL-2.0 steht nicht auf der Erlaubnisliste. Eine Bibliothek, die Vite in `dist/` bündelt, gehört unter `dependencies`, sonst entgeht sie der Prüfung. Das Skript läuft in `pnpm check`.
