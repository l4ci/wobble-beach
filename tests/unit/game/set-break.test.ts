import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../../src/i18n';
import { createAppState } from '../../../src/game/state';
import { pauseGame, resumeGame, tickGame, type TickDeps } from '../../../src/game/session';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const s = app.session;
  s.mode = '2p'; s.setsMode = 3; s.playerNames = ['Alexandra Strand Volleyball', 'Bea'];
  s.match.phase = 'play'; s.match.score = [14, 0];
  Object.assign(s.match.ball, { x: 500, y: 599, vx: 0, vy: 5 });
  const next = vi.fn();
  const sinks: EffectSinks = {
    hud: s.hud, faces: s.faces, mode: () => s.mode, rand: () => 0, lost: () => false,
    nameOf: i => s.playerNames[i], blobColor: i => s.match.blobs[i].color,
    hitSound() {}, wallSound() {}, netSound() {}, jumpSound() {}, landSound() {}, sandSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
    buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onGameOver() {}, onNextSet: next, onMatchRestarted() {}, onTournamentDue() {},
  };
  const idle = { axis: 0, left: false, right: false, jump: false, jumpPressed: false, dragX: null };
  const deps: TickDeps = { rng: seededRng(2), controls: () => [idle, idle], updateDecor() {}, sinks };
  const tick = (n = 1) => { for (let i = 0; i < n; i++) tickGame(app, deps); };
  return { app, s, tick, next };
}
afterEach(() => setLang('de'));
describe('set break presentation', () => {
  it.each(['de', 'en'] as const)('names the real winner and completed set in %s, held until automatic nextSet', locale => {
    setLang(locale);
    const { s, tick, next } = setup();
    tick();
    expect(s.hud.zoomFx?.text).toBe(locale === 'de' ? 'ALEXANDRA STRAND VOLLEYBALL\nGEWINNT SATZ 1' : 'ALEXANDRA STRAND VOLLEYBALL\nWON SET 1');
    expect(s.hud.reason).toBe('');
    tick(269); expect(s.hud.zoomFx?.hold).toBe(true); expect(next).not.toHaveBeenCalled();
    tick(); expect(s.hud.zoomFx).toBeNull(); expect(next).toHaveBeenCalledTimes(1);
  });
  it('freezes the entrance while paused and resumes from the remaining sim interval', () => {
    const { app, s, tick } = setup();
    tick(11);
    const age = s.hud.zoomFx!.t, remaining = s.match.timer;
    pauseGame(app, { openMenu() {} }); tick(600);
    expect(s.match.timer).toBe(remaining);
    expect(s.hud.zoomFx!.t).toBe(age);
    resumeGame(app, { closeMenu() {} });
    tick(120); expect(s.match.timer).toBe(remaining);   // 3, 2, 1 (#2966); the announcement returns after it
    tick();
    expect(s.hud.zoomFx!.t).toBe(age + 1);
    tick(30); expect(s.hud.zoomFx!.t).toBe(30);
  });
});
