# Lizenzen

## Eigener Code und eigene Assets

Der Code und die selbst erstellten Assets stehen unter der MIT-Lizenz, siehe `LICENSE`. Die Audioeffekte werden zur Laufzeit synthetisiert (`src/audio/`); es gibt keine eingebundenen Audiodateien.

## Material von Dritten (nicht MIT)

- **Luckiest Guy** (Schrift): Apache License 2.0.
- **Fredoka** (Schrift): SIL Open Font License 1.1.
- Beide Schriften kommen heute von Google Fonts (`index.html`). Das Selbst-Hosting mit den Lizenztexten ist eine eigene Änderung (PR #907); dort gehören die Lizenztexte hin.
- `tests/visual/fonts/` enthält Kopien derselben Schriften für die Playwright-Tests, mit denselben Lizenzen.

## `legacy/`

`legacy/` ist eingefroren und wird nicht geändert. Die Datei verweist auf dieselben Schriften und enthält keinen eigenen Lizenzhinweis. Die MIT-Lizenz gilt für den Code; für die Schriften gilt das oben Gesagte.

## Abhängigkeiten

`pnpm check:licences` liest `pnpm licenses list --json` und schlägt fehl, wenn eine Lizenz nicht auf der Erlaubnisliste in `scripts/check-licences.mjs` steht (MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, CC0-1.0, BlueOak-1.0.0, Unlicense, Python-2.0, MIT-0). Stand: MIT, ISC, Apache-2.0, BSD-3-Clause und MIT-0 (nodemailer). Namentliche Ausnahme: `@axe-core/playwright` und `axe-core` (MPL-2.0) sind reine Testwerkzeuge und werden nicht ausgeliefert. Das Skript läuft in `pnpm check`.
