import { expect, it, vi } from 'vitest';
vi.mock('../../../src/app/host', () => ({ CLOUDS: [], GLITTER: [], sandTex: {}, nameOf: (i: number) => ['A', 'B'][i] }));
import { createFrame } from '../../../src/app/frame';
import { createAppState } from '../../../src/game/state';
import { startOnline } from '../../../src/game/online';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { seededRng } from '../../../src/sim/rng';
import { IDLE_FRAME } from '../../../src/net/lockstep';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { handChannel } from '../net/fake-channel';
import type { ColorName } from '../../../src/data/colors';
import { normProfile } from '../../../src/storage/profile-codec';
import { applyColors } from '../../../src/game/session';

it('previews onboarding color through the renderer without changing an existing profile or match', () => {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const rng = seededRng(1);
  const app = createAppState({ rng, ballStyleCount: 1 });
  const s = app.session;
  s.profile = normProfile({ name: 'Existing', color: 'Blau' }, () => 'existing')!;
  s.profiles = [s.profile]; s.playerColor = 'Blau';
  applyColors(app, false, rng);
  const before = structuredClone({ profile: s.profile, profiles: s.profiles, playerColor: s.playerColor, resolvedColor: s.resolvedColor, match: s.match });
  const fills: unknown[] = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 }, fillStyle: '' }, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'fill') return () => fills.push(target.fillStyle);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
      return () => {};
    },
  }) as unknown as CanvasRenderingContext2D;
  let screen = 'm-onboard';
  let preview: ColorName | null = 'Orange';
  const deps = {
    app, ctx, visibleScreen: () => screen, onboardingColor: () => preview,
    input: { poll() {}, sample: () => [IDLE_FRAME, IDLE_FRAME] as const, look: { x: 0, y: 0 } },
    sinks: {} as EffectSinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {},
  };
  const frame = createFrame(deps);
  frame.draw();
  expect(fills, 'opening must show draft Orange instead of saved Blue').toContain('#ff7a1a');
  preview = 'Pink'; fills.length = 0; frame.draw();
  expect(fills).toContain('#ff4fa3');
  expect(s).toMatchObject(before);
  screen = 'm-settings'; fills.length = 0; frame.draw();
  expect(fills).toContain('#2f8cff');
  expect(fills).not.toContain('#ff4fa3');
  screen = 'm-onboard'; preview = null; fills.length = 0; frame.draw();
  expect(fills).toContain('#2f8cff');
  preview = 'Pink'; s.match.phase = 'play'; fills.length = 0; frame.draw();
  expect(fills).not.toContain('#ff4fa3');
});

it('draws the online preview world and the confirmed score through the real renderer', () => {
  vi.stubGlobal('Path2D', class { ellipse() {} });
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 1 });
  const channel = handChannel();
  startOnline(app, { side: 0, channel, build: 'test', result: {
    seed: 42, maxPredictionTicks: 8, delay: 2, ballStyle: 0, rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
    cosmetics: [{ name: 'A', color: 'Orange', skin: { id: 'bumps', parts: [] } }, { name: 'B', color: 'Blau', skin: { id: 'bumps', parts: [] } }],
  } });
  const match = app.session.match;
  match.phase = 'play'; Object.assign(match.ball, { x: 400, y: 100, vx: 2, vy: -2 });
  match.score = [3, 4];
  const calls: { method: string; args: unknown[] }[] = [];
  const ctx = new Proxy({ canvas: { width: 1000, height: 600 } }, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (key === 'measureText') return (text: string) => ({ width: text.length * 8 });
      if (String(key).includes('Gradient')) return () => ({ addColorStop() {} });
      return (...args: unknown[]) => { calls.push({ method: String(key), args }); };
    },
  }) as unknown as CanvasRenderingContext2D;
  const sinks = new Proxy({ hud: app.session.hud, faces: app.session.faces }, { get: (t, k) => Reflect.get(t, k) ?? (() => {}) }) as unknown as EffectSinks;
  const poll = vi.fn(); let now = 0;
  const frame = createFrame({ app, ctx, now: () => now, visibleScreen: () => null, input: { poll, sample: () => [IDLE_FRAME, IDLE_FRAME], look: { x: 0, y: 0 } }, sinks, syncTiltUi() {}, renderGameOver() {}, renderOnlineOverlays() {} });
  frame.step(); frame.step();
  const before = match.ball.x;
  frame.step(); frame.draw();
  expect(calls.some(c => c.method === 'translate' && c.args[0] === before + 2 && c.args[1] === app.session.online.runner?.preview.ball.y), 'presented ball must advance while contact-free input is pending').toBe(true);
  expect(match.ball.x).toBe(before);
  // Give the preview a deliberately conflicting score: the renderer must still use canonical results.
  app.session.online.runner!.preview.score = [7, 8]; calls.length = 0;
  frame.draw();
  const scoreText = calls.filter(c => c.method === 'fillText' && c.args[2] === 0).map(c => c.args[0]);
  expect(scoreText).toContain('3'); expect(scoreText).toContain('4');
  expect(scoreText).not.toContain('7'); expect(scoreText).not.toContain('8');
  for (let i = 0; i < 20; i++) frame.step();
  expect(poll, 'device observations must continue while sampling waits').toHaveBeenCalledTimes(23);
  expect(app.session.online.runner!.netStats().maxFrameGapMs).toBe(0);
  now = 250; frame.draw();
  expect(app.session.online.runner!.netStats().frameGapMs).toBe(250);
  app.session.online.phase = 'ended'; calls.length = 0; frame.draw();
  expect(calls.some(c => c.method === 'translate' && c.args[0] === match.ball.x && c.args[1] === match.ball.y), 'ended online matches must render the canonical world').toBe(true);
});
