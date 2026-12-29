import { describe, expect, it } from 'vitest';
import { playAgain, type PlayAgainDeps } from '../../../src/app/play-again';
import type { AgainMode } from '../../../src/profile/play-history';

function run(mode: AgainMode | null, { closed = null as string | null, free = true, refused = false } = {}) {
  const calls: string[] = [];
  const log = (name: string) => (arg?: string) => { calls.push(arg ? `${name}:${arg}` : name); };
  const deps: PlayAgainDeps = {
    mode: () => mode, closed: () => closed, notice: log('notice'), career: log('career'), start: mode => { log('start')(mode); return !refused; },
    online: { free: () => free, quick: log('quick'), card: log('card') },
  };
  return { started: playAgain(deps), calls };
}

describe('Again repeats the last mode (#3080)', () => {
  it.each([
    ['bot', 'start:bot'], ['2p', 'start:2p'], ['bots', 'start:bots'], ['tournament', 'start:tournament'], ['career', 'career'], ['online', 'quick'],
  ] as const)('%s', (mode, call) => {
    expect(run(mode)).toEqual({ started: true, calls: [call] });
  });
  it('starts nothing when the device cannot play 2 Players; the start itself tells the reason', () => {
    expect(run('2p', { refused: true })).toEqual({ started: false, calls: ['start:2p'] });
  });
  it('shows the Online card instead of a search while offline or during a search', () => {
    expect(run('online', { free: false })).toEqual({ started: true, calls: ['card'] });
  });
  it.each(['bot', '2p', 'bots', 'tournament', 'career', 'online'] as const)('gives the reason and starts nothing while a match is open: %s', mode => {
    expect(run(mode, { closed: 'finish first' })).toEqual({ started: false, calls: ['notice:finish first'] });
  });
  it('does nothing without a played mode', () => {
    expect(run(null, { closed: 'finish first' })).toEqual({ started: false, calls: [] });
  });
});
