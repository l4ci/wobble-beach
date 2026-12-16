import { describe, expect, it } from 'vitest';
import { clearMessage, clearReason, clearZoom, createHud, showReason, showScoreFx, showZoom, tickHud } from '../../../src/game/hud-state';

const ticks = (h: ReturnType<typeof createHud>, n: number) => { for (let i = 0; i < n; i++) tickHud(h); };

describe('hud-state', () => {
  it('createHud starts empty', () => {
    expect(createHud()).toEqual({ message: '', msgTimer: 0, reason: '', reasonTimer: 0, scoreFx: null, zoomFx: null, pendingZoom: null });
  });

  describe('zoomFx lifecycle', () => {
    it('showZoom starts at t=0 without hold', () => {
      const h = createHud(); showZoom(h, 'A', '#fff');
      expect(h.zoomFx).toEqual({ text: 'A', color: '#fff', t: 0 });
    });
    it('transient zoom counts up and disappears after frame 102', () => {
      const h = createHud(); showZoom(h, 'A', '#fff');
      ticks(h, 102); expect(h.zoomFx?.t).toBe(102);
      tickHud(h); expect(h.zoomFx).toBeNull();
    });
    it('held zoom freezes at 51 and stays', () => {
      const h = createHud(); showZoom(h, 'A', '#fff', true);
      expect(h.zoomFx).toEqual({ text: 'A', color: '#fff', t: 0, hold: true });
      ticks(h, 500); expect(h.zoomFx?.t).toBe(51);
    });
    it('clearZoom removes it', () => {
      const h = createHud(); showZoom(h, 'A', '#fff'); clearZoom(h);
      expect(h.zoomFx).toBeNull();
    });
  });

  it('scoreFx pulses 22 frames, then ends', () => {
    const h = createHud(); showScoreFx(h, 1);
    expect(h.scoreFx).toEqual({ idx: 1, t: 22 });
    ticks(h, 21); expect(h.scoreFx).toEqual({ idx: 1, t: 1 });
    tickHud(h); expect(h.scoreFx).toBeNull();
  });

  it('reason stays 110 frames; clearReason resets text and timer', () => {
    const h = createHud(); showReason(h, 'Aus');
    expect(h.reason).toBe('Aus'); expect(h.reasonTimer).toBe(110);
    ticks(h, 10); expect(h.reasonTimer).toBe(100);
    clearReason(h); expect(h.reason).toBe(''); expect(h.reasonTimer).toBe(0);
    tickHud(h); expect(h.reasonTimer).toBe(0);
  });

  it('message timer decrements; clearMessage resets', () => {
    const h = createHud(); h.message = 'hi'; h.msgTimer = 3;
    tickHud(h); expect(h.msgTimer).toBe(2);
    clearMessage(h); expect(h.message).toBe(''); expect(h.msgTimer).toBe(0);
  });
});
