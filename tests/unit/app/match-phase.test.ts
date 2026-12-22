import { describe, expect, it } from 'vitest';
import { menuBallVisible, rendersGameOver, shownSet } from '../../../src/app/match-phase';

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

it('2800 only the beach shows behind the menu panels and the tournament board', () => {
  for (const id of ['m-sub', 'm-step2', 'm-tour', 'm-career', 'm-onboard'] as const) expect(shownSet('menu', id), id).toEqual({ figures: false, bounds: false });
  expect(shownSet('tourney', null)).toEqual({ figures: false, bounds: false });
  expect(shownSet('menu', 'm-inventory')).toEqual({ figures: true, bounds: false });
  expect(shownSet('menu', 'm-step1')).toEqual({ figures: true, bounds: true });
  expect(shownSet('play', 'm-onboard')).toEqual({ figures: true, bounds: true });   // the match behind the welcome card
});
