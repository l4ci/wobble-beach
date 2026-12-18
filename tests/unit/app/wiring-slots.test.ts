import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// #2206: `late<>` slots are the cycle edges of the wiring: each is a collaborator that is built after its first user.
// `wire()` itself needs the page (document, canvas, matchMedia), so a node test cannot run it. This test reads the source
// instead: a new slot, a removed one, or a slot nobody binds fails here until the list below is touched on purpose.
// The browser boot (visual smoke spec, accounts harness) is what runs `wire()` with every slot bound.

const SRC = join(process.cwd(), 'src', 'app');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return e.name.endsWith('.ts') ? [p] : [];
  });
}
const files = sources(SRC).map(p => ({ path: relative(SRC, p).split('\\').join('/'), text: readFileSync(p, 'utf8') }));

interface Declared { file: string; variable: string; name: string }
const declared: Declared[] = files.flatMap(f =>
  [...f.text.matchAll(/\bconst (\w+) = late<.*>\('([^']+)'\)/g)].map(m => ({ file: f.path, variable: m[1]!, name: m[2]! })));

/** Every slot with the file that declares it and the name its error message carries. */
const EXPECTED: readonly string[] = [
  'wire/match.ts careerScreenSlot "career screen"',
  'wire/match.ts matchAdmissionSlot "match admission"',
  'wire/match.ts navigationSlot "navigation"',
  'wire/routing.ts menuBrandSlot "menu brand"',
  'wire/routing.ts replayCloseSlot "replay close"',
  'wire/routing.ts replayLinksSlot "replay links"',
  'wire/routing.ts updateSettingsUiSlot "settings UI"',
  'wiring.ts inputSlot "input and frame"',
  'wiring.ts matchScreensSlot "match screens"',
  'wiring.ts menuScreensSlot "menu screens"',
  'wiring.ts menuSlot "menu"',
  'wiring.ts navigationCallbacksSlot "navigation callbacks"',
  'wiring.ts onlineSlot "online"',
  'wiring.ts profileScreensSlot "profile screens"',
];

describe('wiring slots', () => {
  it('lists every late slot of src/app; a new or removed slot changes this list on purpose', () => {
    expect(declared.map(d => `${d.file} ${d.variable} "${d.name}"`).sort()).toEqual([...EXPECTED].sort());
    expect(declared).toHaveLength(EXPECTED.length);
  });

  it('every slot has a name of its own (the error text of an early use names it)', () => {
    const names = declared.map(d => d.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it('every slot is bound in exactly one place', () => {
    const bound = (variable: string): number => files.reduce((n, f) => n + [...f.text.matchAll(new RegExp(`\\b${variable}\\.bind\\(`, 'g'))].length, 0);
    const counts = Object.fromEntries(declared.map(d => [d.variable, bound(d.variable)]));
    expect(counts).toEqual(Object.fromEntries(declared.map(d => [d.variable, 1])));
  });
});
