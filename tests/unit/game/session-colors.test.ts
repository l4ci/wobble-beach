import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { createAppState } from '../../../src/game/state';
import { applyColors } from '../../../src/game/session';
import { seededRng } from '../../../src/sim/rng';

const FREE = ['Rot', 'Blau', 'Grün', 'Gelb', 'Orange'];
const profile = (inventory: string[] = []): Profile => ({
  id: 'p1', name: 'Anna', color: 'Rot', device: 'arrows', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo', ...inventory],
});

describe('applyColors: host colour pool', () => {
  it('normalises a fixed, unowned colour to a pool colour and leaves the profile untouched', () => {
    const rng = seededRng(3), app = createAppState({ createFxState, rng }), s = app.session;
    const p = profile(); p.color = 'Gold';
    s.profile = p; s.mode = 'bot'; s.playerColor = 'Gold'; s.botColorChoice = 'random';
    applyColors(app, true, rng);
    expect(s.resolvedColor[0]).toBe('Orange');
    expect(FREE).toContain(s.resolvedColor[1]);
    expect(s.resolvedColor[1]).not.toBe('Orange');
    expect(p.color).toBe('Gold');
    expect(s.playerColor).toBe('Gold');
  });

  it('falls back for two fixed, unowned colours', () => {
    const rng = seededRng(3), app = createAppState({ createFxState, rng }), s = app.session;
    s.profile = null; s.mode = '2p'; s.playerColor = 'Gold'; s.botColorChoice = 'Rot';
    applyColors(app, false, rng);
    expect(s.resolvedColor).toEqual(['Orange', 'Rot']);
  });

  it('random rolls only pool colours, both sides different', () => {
    const rng = seededRng(5), app = createAppState({ createFxState, rng }), s = app.session;
    s.profile = null; s.mode = '2p'; s.playerColor = 'random'; s.botColorChoice = 'random';
    for (let i = 0; i < 60; i++) {
      applyColors(app, true, rng);
      expect(FREE).toContain(s.resolvedColor[0]); expect(FREE).toContain(s.resolvedColor[1]);
      expect(s.resolvedColor[0]).not.toBe(s.resolvedColor[1]);
    }
  });

  it('adds an owned colour to the pool', () => {
    const rng = seededRng(5), app = createAppState({ createFxState, rng }), s = app.session;
    s.profile = profile(['color:Gold']); s.mode = '2p'; s.playerColor = 'Gold'; s.botColorChoice = 'random';
    applyColors(app, true, rng);
    expect(s.resolvedColor[0]).toBe('Gold');
  });

  it('bot vs bot still rolls from all 29 colours', () => {
    const rng = seededRng(7), app = createAppState({ createFxState, rng }), s = app.session;
    s.profile = null; s.mode = 'bots';
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) { applyColors(app, true, rng); seen.add(s.resolvedColor[0] as string); seen.add(s.resolvedColor[1] as string); }
    expect([...seen].some(c => !FREE.includes(c))).toBe(true);
    expect(seen.size).toBeGreaterThan(15);
  });

  it('colour change in bots mode, then switch to bot: the profile colour applies (#511)', () => {
    const rng = seededRng(11), app = createAppState({ createFxState, rng }), s = app.session;
    s.profile = profile(); s.mode = 'bots'; s.playerColor = 'Rot';
    applyColors(app, false, rng);   // bots rolls both sides; the pick stays stored
    s.mode = 'bot';
    applyColors(app, false, rng);
    expect(s.resolvedColor[0]).toBe('Rot');
    expect(s.resolvedColor[1]).not.toBe('Rot');
  });
});
