import { describe, expect, it } from 'vitest';
import { nextTipState, type TipEvent, type TipState } from '../../../src/ui/components/help-tip';

const CLOSED: TipState = { open: false, sticky: false };
const HOVER: TipState = { open: true, sticky: false };
const STICKY: TipState = { open: true, sticky: true };
const run = (s: TipState, ...evs: TipEvent[]) => evs.reduce(nextTipState, s);

describe('nextTipState (#109)', () => {
  it('Hover öffnet, Verlassen schließt', () => {
    expect(run(CLOSED, 'hover-in')).toEqual(HOVER);
    expect(run(CLOSED, 'hover-in', 'hover-out')).toEqual(CLOSED);
  });
  it('Klick macht den Text dauerhaft, Verlassen schließt dann nicht', () => {
    expect(run(CLOSED, 'click')).toEqual(STICKY);
    expect(run(CLOSED, 'hover-in', 'click', 'hover-out')).toEqual(STICKY);
  });
  it('Touch ohne Hover: Tippen öffnet, erneutes Tippen schließt', () => {
    expect(run(CLOSED, 'click')).toEqual(STICKY);
    expect(run(CLOSED, 'click', 'click')).toEqual(CLOSED);
  });
  it('zweiter Klick schließt auch nach Hover', () => {
    expect(run(CLOSED, 'hover-in', 'click', 'click')).toEqual(CLOSED);
  });
  it('Klick außerhalb und Escape schließen jeden Zustand', () => {
    for (const s of [CLOSED, HOVER, STICKY]) {
      expect(nextTipState(s, 'outside-click')).toEqual(CLOSED);
      expect(nextTipState(s, 'escape')).toEqual(CLOSED);
    }
  });
  it('Enter/Leertaste wirkt wie Klick', () => {
    expect(run(CLOSED, 'key-enter-space')).toEqual(STICKY);
    expect(run(STICKY, 'key-enter-space')).toEqual(CLOSED);
  });
  it('Hover-in auf sticky bleibt sticky', () => {
    expect(run(STICKY, 'hover-in')).toEqual(STICKY);
  });
});
