import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BALL_STYLES } from '../../../src/render/ball-styles';
import type { HudScene } from '../../../src/render/hud';
import { GroupLayer } from '../../../src/render/group-alpha';
import { newMatchState } from '../../../src/sim/match';
import { createHud } from '../../../src/game/hud-state';
import { recordingCanvas, type MethodCall } from '../fx/recording-canvas';

/** Device scale the fake context reports. */
const MATRIX_SCALE = { now: () => 2 };
const matrix = () => ({ a: MATRIX_SCALE.now(), b: 0, c: 0, d: MATRIX_SCALE.now(), e: 100, f: 60 });

/** A main context and the offscreen one a group draws into; each records its own calls and globalAlpha at every text draw. */
function setup() {
  const alphaAtText = { main: [] as number[], off: [] as number[] };
  const make = (name: 'main' | 'off', width: number, height: number) => {
    const state: Record<string, unknown> = { globalAlpha: 1, font: '' };
    const handlers = {
      getTransform: matrix,
      measureText(this: { font: string }, t: string) { return { width: t.length * 0.6 * (parseFloat(this.font) || 16), actualBoundingBoxAscent: 46, actualBoundingBoxDescent: 0 }; },
      strokeText: () => { alphaAtText[name].push(state.globalAlpha as number); },
      fillText: () => { alphaAtText[name].push(state.globalAlpha as number); },
    };
    return recordingCanvas({ name, width, height, state, handlers });
  };
  const main = make('main', 1600, 1200), off = make('off', 0, 0);
  return { main, off, alphaAtText, layer: new GroupLayer(() => off.canvas) };
}
const ops = (calls: MethodCall[], op: string) => calls.filter(c => c.op === op);

describe('GroupLayer', () => {
  it('under alpha < 1 the main context gets one picture, no text; the text is drawn opaque offscreen', () => {
    const { main, off, alphaAtText, layer } = setup();
    layer.draw(main.ctx, 0.5, { x: -10, y: -20, w: 40, h: 30 }, c => { c.strokeText('A', 0, 0); c.fillText('A', 0, 0); });
    expect(ops(main.methods, 'strokeText').length + ops(main.methods, 'fillText').length).toBe(0);
    expect(ops(off.methods, 'strokeText').length).toBe(1);
    expect(ops(off.methods, 'fillText').length).toBe(1);
    expect(alphaAtText.off).toEqual([1, 1]);
    const images = ops(main.methods, 'drawImage');
    expect(images).toHaveLength(1);
    expect(alphaAtText.main).toEqual([]);
  });

  it('draws the picture once, under the alpha, on whole device pixels at the size of the transformed bounds', () => {
    const { main, off, layer } = setup();
    const orig = main.methods;
    layer.draw(main.ctx, 0.4, { x: -10, y: -20, w: 40, h: 30 }, () => undefined);
    // device bounds: x 80..160 (2*-10+100 .. 2*30+100), y 20..80 (2*-20+60 .. 2*10+60)
    expect(ops(orig, 'drawImage')[0].args.slice(1)).toEqual([0, 0, 80, 60, 80, 20, 80, 60]);
    expect(ops(off.methods, 'setTransform').at(-1)!.args).toEqual([2, 0, 0, 2, 20, 40]);
  });

  it('keeps the alpha on the picture draw and restores the context afterwards', () => {
    const { main, layer } = setup();
    const seen: number[] = [];
    const ctx = new Proxy(main.ctx, { get(t, p, r) { if (p === 'drawImage') return (...a: unknown[]) => { seen.push((t as unknown as { globalAlpha: number }).globalAlpha); return (Reflect.get(t, p, r) as (...x: unknown[]) => void)(...a); }; return Reflect.get(t, p, r); }, set: (t, p, v) => Reflect.set(t, p, v) });
    layer.draw(ctx, 0.25, { x: 0, y: 0, w: 10, h: 10 }, () => undefined);
    expect(seen).toEqual([0.25]);
    expect(ops(main.methods, 'save')).toHaveLength(1);
    expect(ops(main.methods, 'restore')).toHaveLength(1);
  });

  it('at alpha 1 the text is drawn directly, no offscreen canvas', () => {
    const { main, off, alphaAtText, layer } = setup();
    layer.draw(main.ctx, 1, { x: 0, y: 0, w: 10, h: 10 }, c => { c.fillText('A', 0, 0); });
    expect(alphaAtText.main).toEqual([1]);
    expect(ops(off.methods, 'fillText')).toHaveLength(0);
    expect(ops(main.methods, 'drawImage')).toHaveLength(0);
    expect(layer.uses).toBe(0);
  });

  it('draws glyphs over the size limit at the limit and enlarges the picture to the same place (#3160)', () => {
    const { main, off, layer } = setup();
    // 100 px on a scale of 2 are 200 device pixels: the layer is drawn at 160 / 200 of the size.
    layer.draw(main.ctx, 0.5, { x: -10, y: -20, w: 40, h: 30 }, () => undefined, { px: 100, zoom: 1.5 });
    expect(ops(off.methods, 'setTransform').at(-1)!.args).toEqual([1.6, 0, 0, 1.6, 16, 32]);
    expect(ops(main.methods, 'drawImage')[0].args.slice(1)).toEqual([0, 0, 64, 48, 80, 20, 80, 60]);
  });

  it.each([
    ['at or under the limit', { px: 80, zoom: 1.5 }],
    ['that are over the limit at rest too', { px: 100, zoom: 1.2 }],
  ])('keeps glyphs %s at full resolution (#3160)', (_name, glyphs) => {
    const { main, layer } = setup();
    layer.draw(main.ctx, 0.5, { x: -10, y: -20, w: 40, h: 30 }, () => undefined, glyphs);
    expect(ops(main.methods, 'drawImage')[0].args.slice(1)).toEqual([0, 0, 80, 60, 80, 20, 80, 60]);
  });

  it('without an offscreen canvas it falls back to the direct draw under the alpha', () => {
    const { main, alphaAtText } = setup();
    new GroupLayer(() => null).draw(main.ctx, 0.5, { x: 0, y: 0, w: 10, h: 10 }, c => { c.fillText('A', 0, 0); });
    expect(alphaAtText.main).toEqual([0.5]);
  });

  it('reuses one canvas and draws nothing for a fully transparent or off-canvas group', () => {
    const { main, layer } = setup();
    let made = 0;
    const l2 = new GroupLayer(() => { made++; return layer['createCanvas'](); });
    for (let i = 0; i < 5; i++) l2.draw(main.ctx, 0.5, { x: 0, y: 0, w: 10, h: 10 }, () => undefined);
    expect(made).toBe(1);
    const before = ops(main.methods, 'drawImage').length;
    l2.draw(main.ctx, 0, { x: 0, y: 0, w: 10, h: 10 }, () => undefined);
    l2.draw(main.ctx, 0.5, { x: 5000, y: 5000, w: 10, h: 10 }, () => undefined);
    expect(ops(main.methods, 'drawImage').length).toBe(before);
  });
});

describe('GroupLayer default canvas', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('is attached to the document, parked off screen and hidden from readers', () => {
    const { off } = setup();
    const attrs: Record<string, string> = {}, style = { cssText: '' }, appended: unknown[] = [];
    Object.assign(off.canvas, { setAttribute: (k: string, v: string) => { attrs[k] = v; }, style });
    vi.stubGlobal('document', { createElement: () => off.canvas, body: { appendChild: (n: unknown) => appended.push(n) } });
    const { main } = setup();
    new GroupLayer().draw(main.ctx, 0.5, { x: 0, y: 0, w: 10, h: 10 }, () => undefined);
    expect(appended).toEqual([off.canvas]);
    expect(attrs['aria-hidden']).toBe('true');
    expect(style.cssText).toContain('left:-99999px');
  });
});

describe('zoom text under the HUD', () => {
  /** Enlargement of the last layer picture. */
  const enlarged = (m: MethodCall[]) => { const a = ops(m, 'drawImage').at(-1)!.args as number[]; return a[7]! / a[3]!; };
  let setupOff: ReturnType<typeof setup>;
  beforeEach(() => { vi.resetModules(); setupOff = setup(); Object.assign(setupOff.off.canvas, { setAttribute: () => undefined, style: {} }); vi.stubGlobal('document', { createElement: () => setupOff.off.canvas, body: { appendChild: () => undefined } }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  // A fresh module per test: the HUD's shared offscreen canvas is created from the stubbed document on first use.
  async function paint(t: number, setAnnouncement?: boolean) {
    const { drawHUD } = await import('../../../src/render/hud');
    const { main } = setupOff;
    const match = newMatchState([['orange', 'white'], ['blue', 'white']], ['A', 'B']);
    const hud = createHud();
    hud.zoomFx = setAnnouncement
      ? { text: 'WINNER\nGEWINNT SATZ 1', color: 'orange', t, setAnnouncement: { name: 'WINNER', setNumber: 1 } }
      : { text: 'THANKS, BOT!', color: 'orange', t };
    match.phase = setAnnouncement ? 'setend' : 'serve';
    drawHUD(main.ctx, { ballStyle: BALL_STYLES['ball:logo'], match, hud, view: { s: 0.4, dpr: 1, ox: 0, oy: 0, x0: 0, x1: 800, y0: -400, y1: 1000 },
      rules: { mode: '2p', ballR: 28, sets: 3, twoHumans: true, levelName: '', level: 1 }, names: ['A', 'B'], levels: [null, null], countries: [null, null], showLevel: true, streak: undefined, rng: { next: () => 0.5 } } satisfies HudScene);
    return main;
  }
  const lettering = (m: MethodCall[]) => m.filter(c => (c.op === 'fillText' || c.op === 'strokeText') && ['THANKS, BOT!', 'WINNER', 'GEWINNT SATZ 1'].includes(c.args[0] as string));

  it('fading out (t = 90): the layers are composed opaque offscreen, the main canvas gets one picture', async () => {
    const main = await paint(90);
    expect(lettering(main.methods)).toHaveLength(0);
    expect(lettering(setupOff.off.methods)).toHaveLength(4);
    expect(ops(main.methods, 'drawImage')).toHaveLength(1);
    expect(setupOff.alphaAtText.off.every(a => a === 1)).toBe(true);
  });

  it('entry (t = 3) fades as one picture too', async () => {
    const main = await paint(3);
    expect(lettering(main.methods)).toHaveLength(0);
    expect(lettering(setupOff.off.methods)).toHaveLength(4);
  });

  it('hold phase (t = 50): drawn directly, as before', async () => {
    const main = await paint(50);
    expect(lettering(main.methods)).toHaveLength(4);
    expect(lettering(setupOff.off.methods)).toHaveLength(0);
    expect(ops(main.methods, 'drawImage')).toHaveLength(0);
  });

  it.each([['a match text', false], ['a set announcement', true]])('%s passes its font size and zoom to the layer (#3160)', async (_name, setAnnouncement) => {
    const scale = vi.spyOn(MATRIX_SCALE, 'now').mockReturnValue(4);   // 64 px are 256 device pixels at the zoom of 1.9, 135 at rest
    expect(enlarged((await paint(0, setAnnouncement)).methods)).toBeCloseTo(256 / 160, 5);
    for (const within of [2.4, 5]) {   // 154 zoomed; 168 at rest
      scale.mockReturnValue(within);
      expect(enlarged((await paint(0, setAnnouncement)).methods)).toBe(1);
    }
    scale.mockRestore();
  });

  it('set announcement fading out is one picture as well', async () => {
    const main = await paint(90, true);
    expect(lettering(main.methods)).toHaveLength(0);
    expect(lettering(setupOff.off.methods)).toHaveLength(8);
    expect(ops(main.methods, 'drawImage')).toHaveLength(1);
  });
});
