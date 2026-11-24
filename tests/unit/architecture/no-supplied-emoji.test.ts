import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

// #1107: the game supplies no emoji. Icons are drawings (src/render/icons); player-typed names may still hold emoji,
// but no text the game itself writes does. This scans every text source in src/ for emoji graphemes.
const SRC = join(process.cwd(), 'src');
const TEXT = /\.(ts|css|html|json|svg|md|txt)$/;
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? files(p) : TEXT.test(p) ? [p] : [];
});

/** Pictographs, flag letters and keycaps. ◀ and ▶ without VS16 are text arrows (touch-stick CSS, dev contact sheet), not emoji. */
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const TEXT_SYMBOLS = new Set(['◀', '▶']);
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const emojiIn = (line: string): string[] => [...segmenter.segment(line)].map(s => s.segment)
  .filter(g => EMOJI.test(g) && !TEXT_SYMBOLS.has(g));

/** The one allowed holder: the private decode map that reads country values from saves written before the drawn flags. */
const LEGACY_DECODE = { file: 'data/countries.ts', line: /^const LEGACY_FLAG_EMOJI: /, };

function findings(): string[] {
  return files(SRC).flatMap(path => {
    const rel = relative(SRC, path).split('\\').join('/');
    return readFileSync(path, 'utf8').split('\n').flatMap((line, i) => {
      if (rel === LEGACY_DECODE.file && LEGACY_DECODE.line.test(line)) return [];
      const found = emojiIn(line);
      return found.length ? [`${rel}:${i + 1}: ${found.join(' ')}`] : [];
    });
  });
}

describe('game-supplied emoji (#1107)', () => {
  it('none is left in src/', () => {
    expect(findings()).toEqual([]);
  });
  it('the legacy decode map is still where the exemption points', () => {
    const text = readFileSync(join(SRC, LEGACY_DECODE.file), 'utf8').split('\n');
    const line = text.find(l => LEGACY_DECODE.line.test(l));
    expect(line).toBeDefined();
    expect(emojiIn(line!).length).toBeGreaterThan(30);
  });
  it('the scanner sees the emoji it must catch, and lets text arrows through', () => {
    expect(emojiIn("{ id: 'thumbs', emoji: '👍' }")).toEqual(['👍']);
    expect(emojiIn('Tap 💬, then 🇩🇪 or 🏳️ or 1️⃣ or 🖱 or ⌨')).toEqual(['💬', '🇩🇪', '🏳️', '1️⃣', '🖱', '⌨']);
    expect(emojiIn('content:"◀"; content:"▶"')).toEqual([]);
    expect(emojiIn('▶️')).toEqual(['▶️']);
  });
});
