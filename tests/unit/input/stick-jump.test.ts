import { describe, expect, it } from 'vitest';
import { stickJumpStep, JUMP_ON, JUMP_REARM } from '../../../src/input/stick';

describe('stickJumpStep (#131): Sprung per Stick nach oben', () => {
  it('Schwelle liegt bei 60 % der maximalen Auslenkung', () => {
    expect(JUMP_ON).toBe(0.6);
  });
  it('unter der Schwelle: kein Sprung', () => {
    expect(stickJumpStep(0.59, true)).toEqual({ armed: true, press: false, held: false });
  });
  it('Überschreiten der Schwelle löst genau einen Sprung aus (Flanke)', () => {
    const a = stickJumpStep(0.7, true);
    expect(a).toEqual({ armed: false, press: true, held: true });
    const b = stickJumpStep(0.9, a.armed);
    expect(b).toEqual({ armed: false, press: false, held: true });   // Halten = gehaltene Sprungtaste
  });
  it('Totzone: zwischen Re-Arm und Schwelle bleibt entwaffnet', () => {
    expect(stickJumpStep(JUMP_REARM + 0.05, false).armed).toBe(false);
    expect(stickJumpStep(JUMP_REARM + 0.05, false).press).toBe(false);
  });
  it('zurück in die Mitte und erneut hoch springt wieder', () => {
    let st = stickJumpStep(0.8, true);
    st = stickJumpStep(0, st.armed);
    expect(st).toEqual({ armed: true, press: false, held: false });
    expect(stickJumpStep(0.8, st.armed).press).toBe(true);
  });
  it('Zittern um die Schwelle springt nicht erneut', () => {
    let st = stickJumpStep(0.65, true);
    st = stickJumpStep(0.55, st.armed);
    expect(st.press).toBe(false);
    expect(stickJumpStep(0.65, st.armed).press).toBe(false);
  });
});
