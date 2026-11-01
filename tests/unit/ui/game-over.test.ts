import { describe, expect, it } from 'vitest';
import { gameOverButtons, gameOverVisible } from '../../../src/ui/screens/game-over';
import { pauseMainLabel } from '../../../src/ui/screens/pause';

describe('gameOverButtons', () => {
  it.each(['bot', '2p'] as const)('%s: Neue Runde + Exit', mode => {
    expect(gameOverButtons(mode)).toEqual([
      { id: 'go-new', label: 'Neue Runde', primary: true },
      { id: 'go-exit', label: 'Exit', primary: false },
    ]);
  });
  it('Turnier: nur Zum Spielplan, kein Exit', () => {
    expect(gameOverButtons('tournament')).toEqual([{ id: 'go-plan', label: 'Zum Spielplan', primary: true }]);
  });
});

describe('gameOverVisible', () => {
  it('nur nach Spielende', () => {
    expect(gameOverVisible('over', 'bot')).toBe(true);
    expect(gameOverVisible('play', 'bot')).toBe(false);
    expect(gameOverVisible('paused', 'bot')).toBe(false);
    expect(gameOverVisible('menu', '2p')).toBe(false);
  });
  it('nie bei Bot gegen Bot (startet selbst neu)', () => {
    expect(gameOverVisible('over', 'bots')).toBe(false);
  });
});

describe('pauseMainLabel', () => {
  it('Aufgeben im laufenden Spiel, Verlassen nach Spielende', () => {
    expect(pauseMainLabel('play')).toBe('Aufgeben');
    expect(pauseMainLabel('paused')).toBe('Aufgeben');
    expect(pauseMainLabel('over')).toBe('Verlassen');
  });
});
