import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGameOverHandler } from '../../../src/app/match-end';

const mk = (mode: string, tracked = false) => {
  const calls: string[] = [];
  const handler = createGameOverHandler({ finish: () => calls.push('finish'), mode: () => mode, rerollPicks: () => calls.push('reroll'), releasePointerLock: () => calls.push('release'),
    ...(tracked ? { matchEnded: (m: string) => calls.push(`ended:${m}`) } : {}) });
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

describe('game over reports the match end once', () => {
  it.each(['bot', '2p', 'online', 'tournament'])('%s: one report after finish', mode => {
    const { handler, calls } = mk(mode, true); handler(0);
    expect(calls).toEqual(['finish', `ended:${mode}`, 'reroll', 'release']);
  });
  it('bot vs bot reports nothing: its automatic rematches are not a visitor action', () => {
    const { handler, calls } = mk('bots', true); handler(1);
    expect(calls).toEqual(['finish']);
  });
  it('works without a tracker', () => {
    const { handler, calls } = mk('bot'); handler(0);
    expect(calls).toEqual(['finish', 'reroll', 'release']);
  });
});
