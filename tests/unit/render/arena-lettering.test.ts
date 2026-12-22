import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Arena } from '../../../src/config/arenas';
import { createFxState } from '../../../src/fx/state';
import { LABEL_FONT } from '../../../src/config/constants';
import { recordingCanvas } from '../fx/recording-canvas';

vi.mock('../../../src/render/background', () => ({ drawCourtBounds: () => undefined }));

const { drawArena } = await import('../../../src/render/arenas');

const BOARDS = 8;
/** The canvas font at each painted board, over all canvases of the test. */
let boards: string[] = [];
let canvases = 0;
let fontLoaded = true;
/** WebKit with `font-display: swap`: `check` is true and the face reads `error` while the font is still on its way. */
let webkit = false;
/** The latin-ext file of the same family, which a name with "Ł" or "ş" can load first. */
let extLoaded = false;

function canvas(width = 1000, height = 600) {
  const state: Record<string, unknown> = { globalAlpha: 1 };
  return recordingCanvas({ width, height, state, handlers: {
    fillText: (text: string) => { if (text === 'WOBBLE BEACH') boards.push(String(state.font)); },
  } });
}
const env = () => ({
  view: { s: 1, ox: 0, oy: 0, x0: 0, y0: 0, x1: 1000, y1: 600, dpr: 1 },
  fx: { gimmicks: false, clouds: false, sun: true, sea: true, shadows: false, particles: false, fps: false, screenShake: true },
  frame: 0, sunFlash: 0, flagFlapT: [0, 0] as [number, number], clouds: [], glitter: [], gimmicks: [], actors: [], sandTex: {} as HTMLCanvasElement,
  rng: { next: () => 0 }, daytime: 'noon' as const,
});
function court(id: Arena) {
  const { ctx } = canvas(), owner = createFxState();
  return (frames: number) => { for (let i = 0; i < frames; i++) drawArena(ctx, { id, owner, identity: 1, reduced: false }, env()); };
}

beforeEach(() => {
  boards = []; canvases = 0; fontLoaded = true; webkit = false; extLoaded = false;
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} });
  vi.stubGlobal('document', {
    createElement: () => { canvases++; return canvas().canvas; },
    fonts: {
      check: () => fontLoaded || webkit, addEventListener: () => {},
      *[Symbol.iterator]() {
        yield { family: 'Luckiest Guy Fallback', status: 'loaded', unicodeRange: 'U+0-10FFFF' };
        yield { family: '"Luckiest Guy"', status: extLoaded ? 'loaded' : 'unloaded', unicodeRange: 'U+100-2BA, U+2BD-2C5, U+2113' };
        yield { family: '"Luckiest Guy"', unicodeRange: 'U+0-FF, U+131, U+152-153', status: fontLoaded ? 'loaded' : webkit ? 'error' : 'loading' };
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('lettering on the stadium boards', () => {
  it('uses the display font of the game', () => {
    court('stadium')(1);
    expect(boards).toHaveLength(BOARDS);
    for (const font of boards) expect(font).toBe(LABEL_FONT(parseFloat(font)));
  });

  it('is painted once while the font stays the same', () => {
    court('stadium')(5);
    expect(boards).toHaveLength(BOARDS);
  });

  it.each([['Chromium', false], ['WebKit', true]])('is painted again exactly once when the font arrives after the first paint (%s)', (_engine, quirk) => {
    webkit = quirk;
    fontLoaded = false;
    const draw = court('stadium');
    draw(3);
    expect(boards).toHaveLength(BOARDS);
    fontLoaded = true;
    draw(5);
    expect(boards).toHaveLength(2 * BOARDS);
  });

  it('waits for the file with the basic Latin letters when the latin-ext file of the font loads first', () => {
    webkit = true; extLoaded = true;
    fontLoaded = false;
    const draw = court('stadium');
    draw(3);
    expect(boards).toHaveLength(BOARDS);
    fontLoaded = true;
    draw(5);
    expect(boards).toHaveLength(2 * BOARDS);
  });

  it('does not rebuild an arena without lettering when the font arrives', () => {
    fontLoaded = false;
    const draw = court('city');
    draw(2);
    const before = canvases;
    fontLoaded = true;
    draw(2);
    expect(canvases).toBe(before);
  });
});
