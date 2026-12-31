import { describe, expect, it } from 'vitest';
import { cutText, hasControlChar, isFeedbackText, replaceControlChars } from '@wobble/shared/protocol';

/** The rule as `feedback.ts`, `playtest.ts`, `feedback-service.ts` and `playtest-votes.ts` each wrote it before #3167. */
const OLD = /[\u0000-\u0009\u000b-\u001f\u007f]/;
const SAMPLES: readonly [string, string][] = [
  ['empty', ''], ['plain', 'Nice game!'], ['line feed', 'a\nb'], ['carriage return', 'a\rb'], ['CRLF', 'a\r\nb'], ['tab', 'a\tb'],
  ['DEL', 'a\u007fb'], ['C1 control', 'a\u0085b'], ['line separator', 'a\u2028b'], ['zero width joiner', 'a\u200db'],
  ['emoji', '\u{1F3D0}'], ['lone high surrogate', 'a\ud83cb'], ['lone low surrogate', 'a\udfd0b'],
];

describe('3167 the shared free-text check', () => {
  it('accepts and refuses every UTF-16 unit as the old copies did', () => {
    for (let unit = 0; unit <= 0xffff; unit++) {
      const text = `a${String.fromCharCode(unit)}b`;
      expect(hasControlChar(text), String(unit)).toBe(OLD.test(text));
    }
  });

  it.each(SAMPLES)('%s: same answer and same replacement as the old copies', (_, text) => {
    expect(hasControlChar(text)).toBe(OLD.test(text));
    expect(isFeedbackText(text)).toBe(!OLD.test(text));
    for (const by of ['', ' ']) expect(replaceControlChars(text, by)).toBe(text.replace(new RegExp(OLD, 'g'), by));
  });

  it('answers the same on every call', () => {
    expect([hasControlChar('a\tb'), hasControlChar('a\tb'), hasControlChar('\t')]).toEqual([true, true, true]);
  });
});

describe('3206 the cut of a text at the server limit', () => {
  const family = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}', flag = '\u{1F1E9}\u{1F1EA}', thumb = '\u{1F44D}\u{1F3FD}';

  it.each([['emoji', '\u{1F3D0}'], ['family', family], ['flag', flag], ['skin tone', thumb]])('keeps a %s whole or takes all of it out', (_, emoji) => {
    for (let max = 1; max < 1 + emoji.length; max++) expect(cutText(`a${emoji}b`, max), String(max)).toBe('a');
    expect(cutText(`a${emoji}b`, 1 + emoji.length)).toBe(`a${emoji}`);
  });
  it('takes half a pair out of a short text too and keeps nothing of a character longer than the limit', () => {
    expect(cutText('a\ud83cb', 9)).toBe('ab');
    expect(cutText(family, 4)).toBe('');
  });
});
