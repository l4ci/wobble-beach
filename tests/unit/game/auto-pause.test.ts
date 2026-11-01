import { describe, expect, it } from 'vitest';
import { shouldAutoPause } from '../../../src/game/auto-pause';

describe('shouldAutoPause', () => {
  it.each(['countdown', 'serve', 'play', 'point', 'setend'] as const)('pauses in phase %s for bot/2p/tournament', phase => {
    for (const mode of ['bot', '2p', 'tournament'] as const) expect(shouldAutoPause(mode, phase)).toBe(true);
  });
  it.each(['menu', 'paused', 'over', 'tourney'])('does nothing in phase %s', phase => {
    expect(shouldAutoPause('bot', phase)).toBe(false);
  });
  it('does nothing in the bot-vs-bot demo', () => {
    expect(shouldAutoPause('bots', 'play')).toBe(false);
  });
});
