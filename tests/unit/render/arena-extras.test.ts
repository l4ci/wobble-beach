import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENA_EXTRAS, extraAtRest, type ArenaExtra } from '../../../src/config/arena-extras';
import type { Arena } from '../../../src/config/arenas';
import { createFxState } from '../../../src/fx/state';
import { createDecorInterpolator } from '../../../src/render/interpolate-decor';
import { createIllustration } from '../../../src/render/arenas/illustration';
import { recordingCanvas } from '../fx/recording-canvas';

const FX = { gimmicks: true, clouds: true, sun: true, sea: true, shadows: false, particles: false, fps: false, screenShake: true };
beforeEach(() => {
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} });
  vi.stubGlobal('document', { createElement: () => recordingCanvas({ width: 1000, height: 600 }).canvas });
});
afterEach(() => vi.unstubAllGlobals());

const PHONE = { scale: 1.298, css: 0.65 }, UPRIGHT = { scale: 0.8, css: 0.4875 };
const state = (id: ArenaExtra['id'], more: Partial<ArenaExtra> = {}): ArenaExtra => ({ ...extraAtRest(id), ...more });
function stage(arena: Arena, { gimmicks = true, scale = PHONE.scale } = {}) {
  const target = recordingCanvas({ width: 1000, height: 600 });
  const art = createIllustration(target.ctx, arena, 'noon', { ...FX, gimmicks }, 1000, scale);
  /** What the foreground paints for the figure, `seconds` into the match. */
  const front = (extra: ArenaExtra | null, seconds = 1, reduced = false) => {
    art.paintBack(seconds, reduced, 0);
    const from = target.raw.length;
    art.paintFront(600, [], extra);
    return JSON.stringify(target.raw.slice(from).map(call => call.map(v => (typeof v === 'object' ? 'object' : v))));   // a canvas argument is not what differs
  };
  return { art, front };
}

describe('tap spots', () => {
  it('finds the figure before the older target under it', () => {
    for (const [arena, x, y] of [['city', 28, 127], ['moon', 59, 416], ['snow', 833, 372], ['jungle', 107, 235]] as const) {
      const { art, front } = stage(arena);
      front(null);
      expect(art.tapExtra(x, y, PHONE.css)).toEqual({ id: ARENA_EXTRAS[arena]!.id, part: 0 });
      expect(art.tapExtra(500, y, PHONE.css)).toBeNull();
    }
  });
  it('has a round spot of 24 CSS pixels on the screen, whatever the stretch of the art', () => {
    for (const { scale, css } of [PHONE, UPRIGHT]) {
      const { art, front } = stage('moon', { scale });
      front(null);
      const middle = 448 - 21 / 0.65, reach = 24 / css;
      for (const k of [0.95, 1.05]) {
        const found = k < 1 ? { id: 'flower', part: 0 } : null;
        expect(art.tapExtra(59 + reach * k / scale, middle, css)).toEqual(found);
        expect(art.tapExtra(59, middle - reach * k, css)).toEqual(found);
      }
    }
  });
  it('follows the cat across the roof and stays where the walk ended', () => {
    const { art, front } = stage('city');
    front(state('cat', { turn: 60 * 10 }));
    expect(art.tapExtra(69, 127, PHONE.css)).toEqual({ id: 'cat', part: 0 });
    expect(art.tapExtra(24, 127, PHONE.css)).toBeNull();
    front(state('cat', { turns: 1 }));
    expect(art.tapExtra(69, 127, PHONE.css)).toEqual({ id: 'cat', part: 0 });
    front(state('cat', { turns: 1, turn: 60 * 10 }));
    expect(art.tapExtra(24, 127, PHONE.css)).toEqual({ id: 'cat', part: 0 });
  });
  it('puts the flower beside the flag pole on a desktop, where the usual place is behind it', () => {
    const { art, front } = stage('moon', { scale: 0.96 });
    front(null);
    const reach = 24 / 0.8, middle = 448 - 21 / 0.65, x = (500 * 0.96 - 400 - 21 / 0.65) / 0.96;
    expect(art.tapExtra(x + reach * 0.95 / 0.96, middle, 0.8)).toEqual({ id: 'flower', part: 0 });
    expect(art.tapExtra(x + reach * 1.05 / 0.96, middle, 0.8)).toBeNull();
  });
  it('is gone with the gimmicks off', () => {
    const { art, front } = stage('city', { gimmicks: false });
    expect(front(state('cat'))).toBe(front(null));
    expect(art.tapExtra(24, 127, PHONE.css)).toBeNull();
  });
});

describe('reduced motion', () => {
  it('stands still: time and a turn change nothing', () => {
    for (const arena of ['city', 'moon', 'snow', 'jungle'] as const) {
      const id = ARENA_EXTRAS[arena]!.id, { front } = stage(arena), rest = front(state(id), 1, true);
      expect(front(state(id), 9, true)).toBe(rest);
      expect(front(state(id, { turn: 300 }), 9, true)).toBe(rest);
      const answer = front(state(id, { tap: 10 }), 1, true);
      expect(answer).not.toBe(rest);
      expect(front(state(id, { tap: 90 }), 9, true)).toBe(answer);
      expect(front(null, 9, true)).toBe(rest);
    }
  });
  it('still shows what the match changed', () => {
    const { front } = stage('moon');
    expect(front(state('flower', { step: 2 }), 1, true)).not.toBe(front(state('flower'), 1, true));
  });
});

describe('between two ticks', () => {
  function halfway(from: Partial<ArenaExtra>, to: Partial<ArenaExtra>) {
    const source = { ...createFxState(), extra: state('cat', from), clouds: [], glitter: [], sandTex: {} as HTMLCanvasElement }, blend = createDecorInterpolator(source);
    blend.capture();
    source.extra = state('cat', to);
    return blend.view(0.5).extra!;
  }
  it('draws a running turn halfway', () => {
    expect(halfway({ turn: 100, ballX: 200 }, { turn: 101, ballX: 220 })).toMatchObject({ turn: 100.5, ballX: 210 });
  });
  it('starts a turn, a tap and a new match at their own values', () => {
    expect(halfway({ turn: -1 }, { turn: 0 }).turn).toBe(0);
    expect(halfway({ tap: -1 }, { tap: 0 }).tap).toBe(0);
    expect(halfway({ match: 1, step: 4 }, { match: 2, step: 0 }).step).toBe(0);
    expect(halfway({ turn: 755 }, { turn: -1, turns: 1 }).turn).toBe(-1);
  });
});

describe('the prairie dogs', () => {
  const up = (more: Partial<ArenaExtra> = {}) => state('dogs', { turn: 300, end: 738, ...more });
  it('are only there during a turn, and each has its own tap spot', () => {
    const { art, front } = stage('canyon');
    front(null);
    for (const x of [32, 56, 77]) expect(art.tapExtra(x, 488, PHONE.css)).toBeNull();
    front(up());
    expect([32, 56, 77].map(x => art.tapExtra(x, 488, PHONE.css)?.part)).toEqual([0, 1, 2]);
  });
  it('stand left of the flag pole on a desktop', () => {
    const { art, front } = stage('canyon', { scale: 0.96 });
    front(up());
    const pole = 500 - 400 / 0.96, reach = 15 / 0.8 / 0.96;
    expect(art.tapExtra(pole - 20 + reach * 0.9, 500, 0.8)?.part).toBe(2);
    expect(art.tapExtra(77 + reach * 0.9, 500, 0.8)).toBeNull();
  });
  it('cannot be tapped while they hide', () => {
    const { art, front } = stage('canyon');
    front(up({ ducks: [-1, 60, -1] }));
    expect([32, 77].map(x => art.tapExtra(x, 488, PHONE.css)?.part)).toEqual([0, 2]);
    expect(art.tapExtra(56, 488, PHONE.css)?.part).not.toBe(1);
    front(up({ smash: 40 }));
    for (const x of [32, 56, 77]) expect(art.tapExtra(x, 488, PHONE.css)).toBeNull();
  });
  it('go down without a jump when the plan ends their turn, and none comes up late', () => {
    const { art, front } = stage('canyon');
    const out = (turn: number, end: number) => { front(up({ turn, end })); return [32, 56, 77].map(x => art.tapExtra(x, 488, PHONE.css)?.part).filter((part, i) => part === i); };
    // All three are out: they look the same in the tick after, then they go down one by one.
    expect(front(up({ turn: 300, end: 300 + 59 }))).toBe(front(up({ turn: 300 })));
    expect(out(320, 359)).toEqual([1, 2]);
    expect(out(358, 359)).toEqual([]);
    // Only the first one is out after 0.95 seconds. The others stay behind the rock.
    for (let turn = 57; turn < 57 + 59; turn++) expect(out(turn, 57 + 59).filter(part => part! > 0)).toEqual([]);
  });
  it('stand on the screen of an upright phone', () => {
    const { art, front } = stage('canyon', { scale: UPRIGHT.scale });
    front(up());
    // The first one is the leftmost. A tap 8 CSS pixels from the screen edge reaches it.
    expect(art.tapExtra(8 / UPRIGHT.css / UPRIGHT.scale, 485, UPRIGHT.css)?.part).toBe(0);
  });
});

describe('the cuckoo and the chameleon', () => {
  it('opens the shutters for a call and keeps them shut with reduced motion', () => {
    const { front } = stage('snow'), rest = front(state('cuckoo'));
    expect(front(state('cuckoo', { call: 70, calls: 2 }))).not.toBe(rest);
    expect(front(state('cuckoo', { call: 70, calls: 2 }), 1, true)).toBe(front(state('cuckoo'), 1, true));
  });
  it('shows the colour of the last scorer, with reduced motion too', () => {
    const { front } = stage('jungle');
    for (const reduced of [false, true]) expect(front(state('chameleon', { to: '#ff7a1a', tint: 78 }), 1, reduced)).toContain('#ff7a1a');
    expect(front(state('chameleon'))).not.toContain('#ff7a1a');
  });
});
