import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// Visible text comes from src/i18n. Heuristic: no umlaut or eszett and no typical German words in string literals.
const SRC = join(process.cwd(), 'src');
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
});
const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const LAYERS = ['ui', 'render', 'game', 'app', 'data', 'fx', 'audio', 'input', 'profile', 'tournament', 'config'];
const WORDS = /(['"`>])[^'"`\n]*\b(Zurück|Spieler|Spiel|Einstellungen|Punkt|Punkte|Sieg|Willkommen|Weiter|Abbrechen|Speichern|Löschen|nicht|oder|und|Fehler|Neu|Ton|Aus|An)\b[^'"`\n]*\1/;
// Developer text (errors no player ever sees) and stable data IDs are exempt.
const ALLOW = [/throw new Error/, /console\.(error|warn|log)/, /^\s*(?:\w+\s*:\s*)?'(?:Orange|Blau|Rot|Gelb|Grün|Lila|Pink|Türkis|Weiß|Schwarz)'/];

// data/news.ts: editorial content (de/en posts), not UI text.
// Stable save IDs (colour and variant names) and developer checks of the skin parts; display text goes through colorLabel/variantName.
// data/rarity.ts: COLOR_TIER keys are the same stable colour/variant IDs, not display labels.
const EXEMPT = new Set(['data/colors.ts', 'data/items.ts', 'data/cosmetic-records.ts', 'data/rarity.ts', 'render/skins/fit.ts', 'render/skins/sheet.ts', 'data/news.ts']);

const germanLines = (rel: string): string[] => {
  const lines = stripComments(readFileSync(join(SRC, rel), 'utf8')).split('\n').filter(l => !ALLOW.some(a => a.test(l)));
  return lines.filter(l => /[äöüÄÖÜß]/.test(l.replace(/(['"`])(?:(?!\1).)*\1/g, m => m)) && /['"`][^'"`]*[äöüÄÖÜß]/.test(l) || WORDS.test(l));
};

describe('no German literals outside the language layer', () => {
  for (const layer of LAYERS) for (const f of files(join(SRC, layer))) {
    const rel = relative(SRC, f).replaceAll('\\', '/');
    it.skipIf(EXEMPT.has(rel))(rel, () => {
      expect(germanLines(rel).map(l => l.trim().slice(0, 120))).toEqual([]);
    });
  }

  // A stale exemption would hide German text added later: each one must still exist and still trip the detection.
  for (const rel of EXEMPT) {
    it(`exemption ${rel} still exists and contains a German literal`, () => {
      expect(existsSync(join(SRC, rel)), 'file exists').toBe(true);
      expect(germanLines(rel).length, 'German literal found').toBeGreaterThan(0);
    });
  }
});
