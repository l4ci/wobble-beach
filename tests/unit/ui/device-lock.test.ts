import { describe, expect, it } from 'vitest';
import { twoPlayerLock, PHONE_SHORT_SIDE } from '../../../src/ui/device-lock';

const HINT = '2 Spieler braucht ein Tablet, eine Tastatur oder einen Controller';

describe('twoPlayerLock (#79)', () => {
  it('Smartphone (nur grob, kurze Seite < Schwelle): gesperrt mit Hinweis', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 375, gamepads: 0 })).toEqual({ locked: true, reason: HINT });
  });
  it('Schwelle selbst gilt als Tablet', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: PHONE_SHORT_SIDE, gamepads: 0 }).locked).toBe(false);
  });
  it('Tablet (grob, kurze Seite ≥ Schwelle): frei', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 768, gamepads: 0 })).toEqual({ locked: false, reason: null });
  });
  it('Smartphone mit Tastatur/Maus (nicht nur grob): frei', () => {
    expect(twoPlayerLock({ coarseOnly: false, shortSide: 375, gamepads: 0 }).locked).toBe(false);
  });
  it('Desktop: frei', () => {
    expect(twoPlayerLock({ coarseOnly: false, shortSide: 900, gamepads: 0 }).locked).toBe(false);
  });
  it('Smartphone mit Gamepad: frei', () => {
    expect(twoPlayerLock({ coarseOnly: true, shortSide: 375, gamepads: 1 })).toEqual({ locked: false, reason: null });
  });
});
