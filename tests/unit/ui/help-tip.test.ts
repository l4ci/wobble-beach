import { describe, expect, it } from 'vitest';
import { nextTipState, type TipEvent, type TipState } from '../../../src/ui/components/help-tip';

const CLOSED: TipState = { open: false, sticky: false };
const HOVER: TipState = { open: true, sticky: false };
const STICKY: TipState = { open: true, sticky: true };
const run = (s: TipState, ...evs: TipEvent[]) => evs.reduce(nextTipState, s);

describe('nextTipState (#109)', () => {
  it('hover opens, leaving closes', () => {
    expect(run(CLOSED, 'hover-in')).toEqual(HOVER);
    expect(run(CLOSED, 'hover-in', 'hover-out')).toEqual(CLOSED);
  });
  it('click makes the text sticky; leaving then does not close', () => {
    expect(run(CLOSED, 'click')).toEqual(STICKY);
    expect(run(CLOSED, 'hover-in', 'click', 'hover-out')).toEqual(STICKY);
  });
  it('touch without hover: tap opens, another tap closes', () => {
    expect(run(CLOSED, 'click')).toEqual(STICKY);
    expect(run(CLOSED, 'click', 'click')).toEqual(CLOSED);
  });
  it('second click closes also after hover', () => {
    expect(run(CLOSED, 'hover-in', 'click', 'click')).toEqual(CLOSED);
  });
  it('outside click and Escape close every state', () => {
    for (const s of [CLOSED, HOVER, STICKY]) {
      expect(nextTipState(s, 'outside-click')).toEqual(CLOSED);
      expect(nextTipState(s, 'escape')).toEqual(CLOSED);
    }
  });
  it('Enter/Space acts like a click', () => {
    expect(run(CLOSED, 'key-enter-space')).toEqual(STICKY);
    expect(run(STICKY, 'key-enter-space')).toEqual(CLOSED);
  });
  it('hover-in on sticky stays sticky', () => {
    expect(run(STICKY, 'hover-in')).toEqual(STICKY);
  });
});
