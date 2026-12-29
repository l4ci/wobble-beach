import { describe, expect, it } from 'vitest';
import { uiScale } from '../../../src/config/ui-scale';
import { hudSize } from '../../../src/render/hud-layout';
import { scoreBlockBox, scoreBlockRows } from '../../../src/render/hud';
import { fitView, setFit } from '../../../src/render/view';
import { mountMatchViewers, viewersTop, type Box } from '../../../src/ui/components/match-viewers';

const hit = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
/** The widest eye ("100") at a window size, and where it goes; the button is 32 px and grows with the menu's factor. */
function place(width: number, height: number, sets: number, notch = 12) {
  setFit(width, height, 1);
  const k = uiScale(width, height), size = hudSize({ width, height, maxTouchPoints: 1 });
  const controls = { x: width - 12 - 32 * k, y: notch, right: width - 12, bottom: notch + 32 * k + 4 };
  const rows = scoreBlockRows(fitView, size, sets, controls), eye = { width: 84 * k, height: 36 * k };
  const top = viewersTop(controls, eye.width, rows);
  const right = top === null ? controls.x - 8 : controls.right, y = top ?? controls.y;
  return { top, rows, eye: { left: right - eye.width, right, top: y, bottom: y + eye.height }, block: scoreBlockBox(fitView, size, sets, controls) };
}

describe('the place of the eye in a match (#2895)', () => {
  it.each([[390, 844], [844, 390], [667, 375], [568, 320], [768, 1024], [1024, 768], [1280, 800], [1920, 1080]])('is beside the menu button at %ix%i', (w, h) => {
    for (const sets of [1, 3]) expect(place(w, h, sets).top).toBeNull();
  });
  it.each([[320, 568], [360, 640], [375, 667]])('is under the score at %ix%i, where the score reaches up to the button', (w, h) => {
    const p = place(w, h, 1);
    expect(p.top).toBeGreaterThanOrEqual(p.block.bottom);
  });
  it.each([[320, 568, 12], [375, 812, 44], [390, 844, 47], [393, 852, 59], [402, 874, 62], [430, 932, 59], [440, 956, 62]])('stays clear of the reaction button at %ix%i with %i px at the top', (w, h, notch) => {
    // `.reactbtn` in reactions.css
    const button = { left: w - 24 - 48, right: w - 24, top: notch + 32 + 12 - 8, bottom: notch + 32 + 12 + 48 + 8 };
    for (const sets of [1, 3]) expect(hit(place(w, h, sets, notch).eye, button)).toBe(false);
  });
  it('covers no row of the score at any size', () => {
    const covered: string[] = [];
    for (const sets of [1, 3, 5]) for (let w = 280; w <= 2560; w += 20) for (let h = 280; h <= 1600; h += 20) {
      const { eye, rows } = place(w, h, sets);
      if (rows.some(row => hit(eye, row)) || eye.left < 0) covered.push(`${w}x${h}/${sets}`);
    }
    expect(covered).toEqual([]);
  });
});

/** A DOM double that counts what the component asks for. */
function mounted() {
  const attrs = new Map<string, string>(), number = { textContent: '0' }, asked = { score: 0 };
  const count = { querySelector: () => number, getAttribute: (k: string) => attrs.get(k) ?? null, setAttribute: (k: string, v: string) => { attrs.set(k, v); } };
  const el = { hidden: true, querySelector: () => count, style: { setProperty: (k: string, v: string) => { attrs.set(k, v); } } };
  let controls = { x: 346, y: 12, right: 378, bottom: 48 }, line = 0;
  const eye = mountMatchViewers({ insertAdjacentHTML() {}, lastElementChild: el } as unknown as HTMLElement, { controls: () => controls, score: () => { asked.score++; return line ? [{ left: 200, right: 400, top: 20, bottom: 90 }] : []; }, line: () => line });
  return { eye, el, number, attrs, asked, resize: (x: number) => { controls = { ...controls, x }; }, line: (bottom: number) => { line = bottom; } };
}

describe('the eye while the match runs (#2895)', () => {
  it('works only when the number or the window changed, not on every tick', () => {
    const m = mounted();
    for (let i = 0; i < 600; i++) m.eye.render(3);
    expect(m.el.hidden).toBe(false); expect(m.number.textContent).toBe('3');
    expect(m.asked.score).toBe(1);
    m.resize(300); m.eye.render(3);
    expect([m.asked.score, m.attrs.get('--mv-right')]).toEqual([2, '292px']);
    m.eye.render(4); expect(m.number.textContent).toBe('4');
    m.eye.render(0); expect(m.el.hidden).toBe(true);
  });
  it('looks at the score again in the next match', () => {
    const m = mounted();
    m.eye.render(3); m.eye.render(0); m.eye.render(3);
    expect(m.asked.score).toBe(2);
  });
  it('takes a new place when the line of the performance overlay moves the score, and says where it ends beside the toolbar (#3068)', () => {
    const m = mounted();
    expect(m.eye.left()).toBeNull();
    m.eye.render(3); expect(m.eye.left()).toBe(346 - 8 - 84);
    m.line(20); m.eye.render(3);
    expect(m.attrs.get('--mv-top')).toBe('112px'); expect(m.eye.left()).toBeNull();
    m.line(0); m.eye.render(3); expect(m.eye.left()).toBe(254);
    m.eye.render(0); expect(m.eye.left()).toBeNull();
  });
});
