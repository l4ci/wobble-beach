import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGameOverHandler } from '../../../src/app/match-end';

const mk = (mode: string) => {
  const calls: string[] = [];
  const handler = createGameOverHandler({ finish: () => calls.push('finish'), mode: () => mode, rerollPicks: () => calls.push('reroll'), releasePointerLock: () => calls.push('release') });
  return { handler, calls };
};

describe('game over draws the next Random pick (#577)', () => {
  it.each(['bot', '2p', 'online', 'tournament'])('%s: finishes the match, then rerolls', mode => {
    const { handler, calls } = mk(mode); handler(0);
    expect(calls).toEqual(['finish', 'reroll', 'release']);
  });
  it('bot vs bot never rerolls', () => {
    const { handler, calls } = mk('bots'); handler(1);
    expect(calls).toEqual(['finish']);
  });
  it('wire/match.ts installs the handler as the sim onGameOver sink (deleting it fails here)', () => {
    const src = readFileSync(new URL('../../../src/app/wire/match.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/onGameOver: createGameOverHandler\(\{[^}]*rerollPicks: \(\) => \{ rerollRandomPicks\(\['ball', 'color'\], \{ matchOver: true \}\)/);
  });
});
