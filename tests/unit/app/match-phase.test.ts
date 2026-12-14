import { describe, expect, it } from 'vitest';
import { menuBallVisible, rendersGameOver } from '../../../src/app/match-phase';

describe('menuBallVisible', () => {
  it('is true only in the menu phase on the main menu', () => {
    expect(menuBallVisible('menu', 'm-step1')).toBe(true);
    expect(menuBallVisible('play', 'm-step1')).toBe(false);
    expect(menuBallVisible('menu', 'm-step2')).toBe(false);
  });
});

describe('rendersGameOver', () => {
  it('is true only when the match is over', () => {
    expect(rendersGameOver('over')).toBe(true);
    expect(rendersGameOver('play')).toBe(false);
  });
});
