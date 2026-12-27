import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SRC, sourceFiles } from '../../support/source-files';

// #1107: the game supplies no emoji. Icons are drawings (src/render/icons); player-typed names may still hold emoji,
// but no text the game itself writes does, except the six reactions (#2940). This scans every text source in src/ for emoji graphemes.
const TEXT = /\.(ts|css|html|json|svg|md|txt)$/;

/** Pictographs, flag letters and keycaps. ◀ and ▶ without VS16 are text arrows (touch-stick CSS, dev contact sheet), not emoji. */
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
const TEXT_SYMBOLS = new Set(['◀', '▶']);
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** The segmenter is slow, so only lines with a candidate go through it. */
const emojiIn = (line: string): string[] => !EMOJI.test(line) ? [] : [...segmenter.segment(line)].map(s => s.segment)
  .filter(g => EMOJI.test(g) && !TEXT_SYMBOLS.has(g));

/** The private decode map that reads country values from saves written before the drawn flags. */
const LEGACY_DECODE = { file: 'data/countries.ts', line: /^const LEGACY_FLAG_EMOJI: / };
/** The list of reactions, the only emojis the game shows (#2940). One line each: the rest of both files is still scanned. */
const REACTIONS = { file: 'config/reactions.ts', line: /^export const REACTION_EMOJI: / };
const HOLDERS = [LEGACY_DECODE, REACTIONS];
const heldLines = (holder: typeof REACTIONS): string[] =>
  readFileSync(join(SRC, holder.file), 'utf8').split('\n').filter(l => holder.line.test(l));

function findings(): string[] {
  return sourceFiles(SRC, TEXT).flatMap(path => {
    const rel = relative(SRC, path).split('\\').join('/');
    return readFileSync(path, 'utf8').split('\n').flatMap((line, i) => {
      if (HOLDERS.some(h => rel === h.file && h.line.test(line))) return [];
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
    const lines = heldLines(LEGACY_DECODE);
    expect(lines).toHaveLength(1);
    expect(emojiIn(lines[0]).length).toBeGreaterThan(30);
  });
  it('the reaction list holds exactly the six reactions', () => {
    const lines = heldLines(REACTIONS);
    expect(lines).toHaveLength(1);
    expect(emojiIn(lines[0])).toEqual(['👍', '😂', '🤝', '😢', '👋', '🎯']);
  });
  it('the scanner sees the emoji it must catch, and lets text arrows through', () => {
    expect(emojiIn("{ id: 'thumbs', emoji: '👍' }")).toEqual(['👍']);
    expect(emojiIn('Tap 💬, then 🇩🇪 or 🏳️ or 1️⃣ or 🖱 or ⌨')).toEqual(['💬', '🇩🇪', '🏳️', '1️⃣', '🖱', '⌨']);
    expect(emojiIn('content:"◀"; content:"▶"')).toEqual([]);
    expect(emojiIn('▶️')).toEqual(['▶️']);
  });
});
