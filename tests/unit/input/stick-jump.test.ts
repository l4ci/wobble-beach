import { describe, expect, it } from 'vitest';
import { stickJumpStep, JUMP_ON, JUMP_REARM } from '../../../src/input/stick';

describe('stickJumpStep (#131): jump by pushing the stick up', () => {
  it('threshold is at 60 % of full deflection', () => {
    expect(JUMP_ON).toBe(0.6);
  });
  it('below the threshold: no jump', () => {
    expect(stickJumpStep(0.59, true)).toEqual({ armed: true, press: false, held: false });
  });
  it('crossing the threshold triggers exactly one jump (edge)', () => {
    const a = stickJumpStep(0.7, true);
    expect(a).toEqual({ armed: false, press: true, held: true });
    const b = stickJumpStep(0.9, a.armed);
    expect(b).toEqual({ armed: false, press: false, held: true });   // holding = held jump button
  });
  it('dead zone: stays disarmed between re-arm and threshold', () => {
    expect(stickJumpStep(JUMP_REARM + 0.05, false).armed).toBe(false);
    expect(stickJumpStep(JUMP_REARM + 0.05, false).press).toBe(false);
  });
  it('back to centre and up again jumps again', () => {
    let st = stickJumpStep(0.8, true);
    st = stickJumpStep(0, st.armed);
    expect(st).toEqual({ armed: true, press: false, held: false });
    expect(stickJumpStep(0.8, st.armed).press).toBe(true);
  });
  it('jitter around the threshold does not jump again', () => {
    let st = stickJumpStep(0.65, true);
    st = stickJumpStep(0.55, st.armed);
    expect(st.press).toBe(false);
    expect(stickJumpStep(0.65, st.armed).press).toBe(false);
  });
});
