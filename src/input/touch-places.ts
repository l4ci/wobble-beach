import { pickTarget, screenShape, TOUCH_CONTROLS, type Screen, type Target, type TouchControl, type TouchLayout, type TouchPlace } from '../config/touch-layout';
import { usesSource } from './devices';
import { controlsIn, covers, putPlace, TOUCH_TABLE } from './touch-controls';
import type { InputHost, TouchOwner, TouchPlaces } from './types';

/** The safe areas in CSS px; a probe, because `env()` has no script API. */
export function readInsets(): Screen['inset'] {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
  document.body.appendChild(probe);
  const s = getComputedStyle(probe), px = (v: string): number => parseFloat(v) || 0;
  const inset = { t: px(s.paddingTop), r: px(s.paddingRight), b: px(s.paddingBottom), l: px(s.paddingLeft) };
  probe.remove();
  return inset;
}

/**
 * One person on touch with fixed controls and auto-hide off (#3247): a tap counts only on a control, and a control may
 * have a place of its own. Floating controls, auto-hide and two people keep the wide areas and the standard places.
 */
export function createTouchPlaces(host: InputHost): TouchPlaces {
  const active = (): boolean => { const l = host.touchLayout(); return l.fixed && !l.autoHide && !host.env.twoHumans(); };
  const cross = (): boolean => host.touchJump() === 'stick';

  /**
   * The box a control has, or will have: a hidden one gets its classes for the moment of measuring. So a tap counts
   * before the first frame showed the control (the start hint), and size and place need no second copy of the styles.
   */
  function boxOf(element: string, look: readonly string[] = [], other: readonly string[] = []): DOMRect | undefined {
    const el = document.getElementById(element);
    if (!el) return undefined;
    const changed = [...new Set([...look, ...other])].filter(name => el.classList.contains(name) !== look.includes(name));
    for (const name of changed) el.classList.toggle(name, look.includes(name));
    const box = el.getBoundingClientRect?.();
    for (const name of changed) el.classList.toggle(name, !look.includes(name));
    return box?.width ? box : undefined;
  }
  /** Stick and cross share an element, so each also takes off the classes of the other. */
  function boxOfControl(control: TouchControl): DOMRect | undefined {
    const { element, look } = TOUCH_TABLE[control];
    return boxOf(element, look, TOUCH_CONTROLS.flatMap(c => TOUCH_TABLE[c].element === element ? TOUCH_TABLE[c].look : []));
  }
  function targets<T>(as: (control: TouchControl) => T): Target<T>[] {
    return controls().flatMap(control => {
      const box = boxOfControl(control);
      return box ? [{ as: as(control), shape: TOUCH_TABLE[control].shape, box }] : [];
    });
  }

  let applied = '', appliedLayout: TouchLayout | undefined;
  // A half turn changes the safe areas and resizes nothing.
  for (const type of ['resize', 'orientationchange']) addEventListener(type, () => { applied = ''; });

  /** The crouch button is allowed and shown by `moves.ts`, the reaction button by its `hidden`: their boxes say it. */
  const controls = (): TouchControl[] => controlsIn({ cross: cross(), crouch: true, react: true, tilt: usesSource(host.env, 0, 'tilt') });
  /** Which of them are drawn: a control that appears may stand where a saved one is. */
  const drawn = (): string => TOUCH_CONTROLS.map(c => {
    const { element, drawnBy } = TOUCH_TABLE[c], el = document.getElementById(element);
    return el?.hidden || (drawnBy && !el?.classList.contains(drawnBy)) ? '0' : '1';
  }).join('');

  function put(control: TouchControl, place: TouchPlace | undefined, screen: () => Screen): void {
    const el = document.getElementById(TOUCH_TABLE[control].element);
    if (el) putPlace(el, control, place, screen);
  }

  function apply(layout: TouchLayout | undefined): void {
    const w = innerWidth, h = innerHeight, places = layout?.[screenShape(w, h)];
    let held: Screen | null = null;
    const screen = (): Screen => held ??= { w, h, inset: readInsets() };
    const listed = controls(), used = new Set(listed.map(c => TOUCH_TABLE[c].element));
    for (const control of TOUCH_CONTROLS) if (!used.has(TOUCH_TABLE[control].element)) put(control, undefined, screen);
    for (const control of listed) put(control, places?.[control], screen);
    const placed = new Set(listed.filter(c => places?.[c]));
    // A smaller window can push two saved places together: this window shows the standard places, the saved data stays.
    if (placed.size && covers(targets(c => c), boxOf('menubtn'), placed)) {
      for (const control of listed) put(control, undefined, screen);
      placed.clear();
    }
    const root = document.documentElement?.classList;
    root?.toggle('tp-own-move', placed.has('stick') || placed.has('cross'));
    root?.toggle('tp-own-jump', placed.has('jump'));
  }

  function sync(): void {
    const on = active() && usesSource(host.env, 0, 'touch');
    document.documentElement?.classList.toggle('touch-places', on);
    const layout = on ? host.touchPlaces?.() : undefined;
    const now = `${on} ${innerWidth}x${innerHeight} ${cross()} ${layout ? drawn() : ''}`;
    if (now === applied && layout === appliedLayout) return;
    applied = now; appliedLayout = layout;
    apply(layout);
  }

  function owner(x: number, y: number): TouchOwner | null | undefined {
    if (!active()) return undefined;
    sync();   // the saved places stand before the first frame too
    return pickTarget(x, y, targets(c => TOUCH_TABLE[c].owner));
  }

  return {
    active,
    sync,
    owner,
    hit(x, y) {
      const own = owner(x, y);
      return own === 'crouch' || own === 'react' ? null : own;
    },
  };
}
