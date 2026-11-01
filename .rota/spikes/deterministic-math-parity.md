---
name: deterministic-math-parity
branch: spike/deterministic-math-parity
status: done
finished: 2026-11-01
created: 2026-11-01
---

# spike/deterministic-math-parity

## Question

Kann ein reiner JS-Port (fdlibm sin, V8-hypot-Algorithmus) Math.sin in sim/match.ts und Math.hypot in sim/match.ts, ball.ts, collision.ts ersetzen, sodass alle Golden-Fixture-Tests bitgenau bestehen?

## What was tried

`src/sim/math.ts` mit `sin` (fdlibm-Port: `__kernel_sin`, `__kernel_cos`, `__ieee754_rem_pio2` ohne den Pfad für |x| ≥ 2^19·π/2, dort wirft der Port) und `hypot` (V8-Algorithmus aus dem Gedächtnis: max |x|, Kahan-Summe der `(x/max)^2`, `sqrt(sum)*max`). Beide nur aus `+ - * /`, `Math.sqrt`, `Math.floor`, `Math.abs` und Bit-Operationen über `Float64Array`/`DataView`. Aufrufe in `match.ts` (2× sin, 2× hypot), `ball.ts` (1× hypot), `collision.ts` (2× hypot) ersetzt. `pnpm test` (60 Dateien, alle Golden-Tests) und `pnpm typecheck` grün. Vergleichstest `tests/unit/sim/math-parity.spike.test.ts` gegen Node 26.7.0 (V8 14.6). Commit `ce5518d`, Worktree `.worktrees/spike-math-parity`.

## Findings

- `hypot`-Port: 0 Abweichungen gegen Node in 1 Mio. Spiel-Paaren (Koordinaten 0..800, Geschwindigkeiten -30..30) und 100 000 weiten Paaren (1e-20..1e20). Da Chromium = Node bei `hypot` (siehe `engine-math-divergence`), ist der Port zu Chromium bitgleich und per Konstruktion engine-unabhängig.
- `sin`-Port: alle Golden-Fixtures bestehen, aber gegen Node 10 238 von 2 Mio. Eingaben `f*0.1` abweichend (0,5 %), erste bei f=69. Kein Port-Fehler: gegen 300-Bit-Referenz max. 0,66 ulp, Nodes `Math.sin` max. 0,62 ulp, also ein anderer Algorithmus (vermutlich glibc-abgeleitet). Keine Engine ist zu einer anderen bitgleich, ein nativer Treffer ist unmöglich.
- Golden-Fixtures sind für `sin` schwache Evidenz: `sin` läuft nur in Countdown und Aufschlag-Schwebe, wenige Aufrufe. Pixel-Szenarien (`pnpm test:visual`) wurden im Spike nicht gefahren.
- Kosten vernachlässigbar: sin 30 ns (nativ 18), hypot 16 ns (nativ 12), etwa 4 Aufrufe pro Tick.
- Offen: `__kernel_rem_pio2` fehlt (Port wirft ab |x| ≈ 823 000, also frame ≥ 8,23 Mio. ≈ 38 h Spielzeit); NaN/Infinity-Reihenfolge in `hypot` ungetestet; V8-Quelle nicht gegengelesen.

## Decision

viable — `hypot` exakt und sicher; `sin` als sim-eigene Definition (fdlibm) übernehmen, Golden-Parität bleibt, Pixel-Parität ist mit `pnpm test:visual` zu beweisen. Scheitert ein Pixel-Szenario, ist das eine Produktentscheidung (Legacy-Parität vs. Determinismus), keine Code-Frage.

## Recommended approach

`src/sim/math.ts` als einzige Quelle transzendenter Funktionen in `sim/`: `sin`, `hypot`, später bei Bedarf weitere. Architektur-Test verbietet `Math.sin|cos|hypot|pow|atan2|exp|log` in `src/sim` außer in `sim/math.ts`, und dort nur `Math.sqrt|floor|abs|imul`. `sin` vollständig portieren (inkl. `__kernel_rem_pio2`) oder den Hover-Winkel vor dem Aufruf reduzieren, damit nie geworfen wird; Test pinnt Werte gegen eine hochgenaue Referenz (±1 ulp) statt gegen `Math.sin`. `hypot` mit Tests für 0, Infinity, NaN, Unter-/Überlauf. Spike-Code nicht übernehmen, neu schreiben mit Konstanten aus fdlibm.
