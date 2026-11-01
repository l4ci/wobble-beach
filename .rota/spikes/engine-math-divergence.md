---
name: engine-math-divergence
branch: spike/engine-math-divergence
status: done
finished: 2026-11-01
created: 2026-11-01
---

# spike/engine-math-divergence

## Question

Unterscheiden sich Chromium und WebKit heute bei Math.sin(f*0.1) für f in 1..200000 und bei Math.hypot über 200000 pseudozufällige Paare (Hash-Vergleich)?

## What was tried

Playwright-Spec `tests/spike/engine-math.spec.ts` mit eigener Config (`tests/spike/playwright.config.ts`, Projekte chromium + webkit) führt `tests/spike/measure.mjs` per `page.evaluate` aus; dieselbe Funktion läuft in Node. Gemessen: `Math.sin(f*0.1)` für f = 1..200 000, `Math.hypot(a, b)` für 200 000 mulberry32-Paare im Spiel-Wertebereich (a 0..800, b -30..30) und 50 000 Paare über weiten Betragsbereich, `Math.sqrt` als Kontrolle. Hash: FNV-1a 32 Bit über die rohen Double-Bytes. `tests/spike/compare.mjs` findet die ersten abweichenden Eingaben. Commit `e7a9b14`. Versionen: Chromium 156.0.8078.4, WebKit 27.2 (2370), Node 26.7.0, Playwright 1.64.1.

Rerun: `npx playwright test -c tests/spike/playwright.config.ts && node tests/spike/compare.mjs` im Worktree `.worktrees/spike-engine-divergence`.

## Findings

- `Math.sin(f*0.1)` unterscheidet sich zwischen allen drei Engines: Chromium/WebKit 8354 von 200 000, Chromium/Node 6624, WebKit/Node 9150. Auch zwei V8-Versionen (Chromium 156 vs. Node 26) sind nicht bitgleich.
- `Math.hypot` ist Chromium = Node, WebKit weicht bei 81 018 von 200 000 Spiel-Paaren ab (40 %) und bei 20 350 von 50 000 weiten Paaren.
- Alle Abweichungen sind 1 ulp (z. B. sin, f=25: Chromium `…cab1`, WebKit/Node `…cab0`). Für Lockstep reicht 1 ulp zum Desync, weil Kollisions- und Berührungsentscheidungen Schwellwerte vergleichen.
- `Math.sqrt` ist überall identisch (korrekt gerundet nach IEEE 754). Ein eigener `hypot` darf also `Math.sqrt` nutzen.
- Golden-Fixtures (Chromium-Harness) bestehen heute in Node nur, weil die Fixture-Frames keinen der abweichenden `sin`-Eingaben treffen oder die Abweichung keine Entscheidung kippt. Das ist Glück, keine Garantie.

## Decision

not viable — native `Math.sin` und `Math.hypot` sind für eine engine-übergreifend deterministische Sim unbrauchbar. Die Sim braucht eigene Implementierungen aus IEEE-exakten Grundoperationen (`+ - * / sqrt`, Bit-Operationen). Ob ein Port die Golden-Fixtures bitgenau trifft, klärt `spike/deterministic-math-parity`.

## Recommended approach

_(nicht viable; siehe deterministic-math-parity)_
