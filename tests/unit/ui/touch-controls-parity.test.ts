import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOUCH_CONTROLS, type TouchControl, type TouchLayout, type TouchPlace } from '../../../src/config/touch-layout';
import { controlsIn, TOUCH_TABLE } from '../../../src/input/touch-controls';
import { createTouchPlaces } from '../../../src/input/touch-places';
import type { InputHost } from '../../../src/input/types';
import { mountTouchEditor } from '../../../src/ui/screens/touch-editor';
import { fakeDom } from './fake-dom';

afterEach(() => { vi.unstubAllGlobals(); });

const W = 844, H = 390;
const VARS = ['--tp-x', '--tp-y', '--tp-k', '--tp-o'] as const;

function screen(): void {
  vi.stubGlobal('innerWidth', W); vi.stubGlobal('innerHeight', H);
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('getComputedStyle', () => ({}));
}
/** The box of an element: at its saved place when placed, else in a corner of its own so that none overlap. */
function box(el: { classList: { contains(n: string): boolean }; style: object }, i: number) {
  const vars = el.style as Record<string, string>, placed = el.classList.contains('tp-placed');
  const x = placed ? parseFloat(vars['--tp-x']!) : 100 + i * 150, y = placed ? parseFloat(vars['--tp-y']!) : 40;
  return { left: x - 24, top: y - 24, width: 48, height: 48, bottom: y + 24 };
}
const placeOf = (el: { style: object }): string[] => VARS.map(v => (el.style as Record<string, string>)[v]!);

interface Mode { cross: boolean; crouch: boolean }

/** What the game places, by element: `moves.ts` shows the crouch button where crouch is allowed and there is no cross. */
function game({ cross, crouch }: Mode, layout: TouchLayout, devs = 'touch') {
  screen();
  const ids = ['stick', 'jumpbtn', 'crouchbtn', 'react-btn', 'menubtn'];
  const dom = fakeDom({
    document: { body: { appendChild() {} } },
    extend: id => ({
      getBoundingClientRect(this: Parameters<typeof box>[0]) {
        const there = id === 'crouchbtn' || id === 'react-btn' || id === 'menubtn' ? id !== 'crouchbtn' || this.classList.contains('show') : this.classList.contains('idle');
        return there ? box(this, ids.indexOf(id!)) : { left: 0, top: 0, width: 0, height: 0 };
      },
    }),
  });
  for (const id of ['stick', 'jumpbtn']) dom.get(id).classes.add('idle');
  if (crouch && (!cross || devs === 'tilt')) dom.get('crouchbtn').classes.add('show');
  const host = { env: { devs: [devs, devs], isBot: (i: number) => i === 1, twoHumans: () => false }, touchJump: () => cross ? 'stick' : 'button', touchPlaces: () => layout } as unknown as InputHost;
  const places = createTouchPlaces(host);
  places.sync();
  return { places, dom, placed: () => ids.filter(id => dom.get(id).classes.has('tp-placed') && dom.get(id).getBoundingClientRect().width) };
}

/** The copies the editor shows, by control. */
function editor({ cross }: Mode, layout: TouchLayout) {
  screen();
  const dom = fakeDom({
    extend: id => ({
      querySelector(selector: string) { return dom.get(selector); },
      getBoundingClientRect(this: Parameters<typeof box>[0]) {
        if (id === '.te-menu') return box(this, 5);
        return box(this, TOUCH_CONTROLS.findIndex(c => id === `[data-te="${c}"]`));
      },
    }),
    document: { body: { appendChild() {} } },
  });
  const root = { querySelector: () => null, insertAdjacentHTML: () => {} } as unknown as HTMLElement;
  const handle = mountTouchEditor(root, { touchEditor: { view: () => ({ cross, react: true }), load: () => layout, save: () => true } });
  handle.open(() => { dom.get('m-touch').hidden = false; }, () => {});
  const copy = (c: TouchControl) => dom.get(`[data-te="${c}"]`);
  return { dom, copy, shown: () => TOUCH_CONTROLS.filter(c => !copy(c).hidden) };
}

const at = (x: number): TouchPlace => ({ h: 'l', v: 't', x, y: 200, s: 90, o: 60 });
/** A free place for every control. */
const apart: TouchLayout = { landscape: { stick: at(80), cross: at(80), jump: at(260), crouch: at(440), react: at(620) }, portrait: {} };

const MODES: [string, Mode, TouchControl[]][] = [
  ['buttons with crouch', { cross: false, crouch: true }, ['stick', 'jump', 'crouch', 'react']],
  ['buttons without crouch', { cross: false, crouch: false }, ['stick', 'jump', 'react']],
  ['cross with crouch', { cross: true, crouch: true }, ['cross', 'react']],
  ['cross without crouch', { cross: true, crouch: false }, ['cross', 'react']],
];

describe.each(MODES)('game and editor with %s (#3302)', (_, mode, controls) => {
  it('have the same controls at the same saved places', () => {
    const e = editor(mode, apart);
    // The editor shows the crouch button in every mode with buttons (#3326): the playtest puts it up.
    expect(e.shown()).toEqual(mode.cross ? ['cross', 'react'] : ['stick', 'jump', 'crouch', 'react']);
    const editorPlaces = controls.map(c => [TOUCH_TABLE[c].element, placeOf(e.copy(c))]);
    const g = game(mode, apart);
    expect(g.placed().map(id => [id, placeOf(g.dom.get(id))])).toEqual(editorPlaces);
  });

  it('find the same overlap: the editor marks it, the game shows the standard places', () => {
    const together: TouchLayout = { landscape: { ...apart.landscape, react: apart.landscape[controls[0]!] }, portrait: {} };
    const e = editor(mode, together);
    expect(e.shown().filter(c => e.copy(c).classes.has('te-bad'))).toEqual([controls[0], 'react']);
    expect(game(mode, together).placed()).toEqual([]);
  });
});

it('keeps the crouch button beside the cross setting with tilt (#3302)', () => {
  expect(controlsIn({ cross: true, crouch: true, react: false, tilt: true })).toEqual(['cross', 'crouch']);
  const g = game({ cross: true, crouch: true }, apart, 'tilt');
  expect(g.places.owner(100 + 2 * 150, 40)).toBe('crouch');
});
