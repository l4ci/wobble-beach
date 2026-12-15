import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { SRC, sourceFiles } from '../../support/source-files';

// #2221: Back above the screen has one channel, the dismiss stack (src/ui/dismiss-stack.ts), and each card panel owns its
// close (src/ui/panel-close.ts). A module-level `closeActive` or `endClose` brought a second, hidden channel back.
const MODULE_STATE = /^(?:export\s+)?(?:let|var)\s+(closeActive|endClose)\b/;

function findings(): string[] {
  return sourceFiles(SRC, /\.ts$/).flatMap(path => {
    const rel = relative(SRC, path).split('\\').join('/');
    return readFileSync(path, 'utf8').split('\n').flatMap((line, i) => MODULE_STATE.test(line) ? [`${rel}:${i + 1}: ${line.trim()}`] : []);
  });
}

describe('dismiss state (#2221 AC-2)', () => {
  it('no module keeps a closeActive or endClose of its own', () => {
    expect(findings()).toEqual([]);
  });
  it('the scan finds such a declaration', () => {
    expect(MODULE_STATE.test('let endClose: (() => void) | null = null;')).toBe(true);
    expect(MODULE_STATE.test('let closeActive: (() => boolean) | null = null;')).toBe(true);
    expect(MODULE_STATE.test('  let endClose = null;')).toBe(false);
  });
});
