import { pickTarget, placeCentre, screenShape, tooClose, type Screen, type Target, type TouchControl, type TouchLayout, type TouchPlace } from '../config/touch-layout';
import { usesSource } from './devices';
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
  function boxOf(id: string): DOMRect | undefined {
    const el = document.getElementById(id);
    if (!el) return undefined;
    const shown: Record<string, boolean> = id === 'stick' ? { idle: true, fixed: true, 'tj-stick': cross(), 'tj-cross': cross() } : id === 'jumpbtn' ? { idle: true } : {};
    const changed = Object.keys(shown).filter(name => el.classList.contains(name) !== shown[name]);
    for (const name of changed) el.classList.toggle(name, shown[name]);
    const box = el.getBoundingClientRect?.();
    for (const name of changed) el.classList.toggle(name, !shown[name]);
    return box?.width ? box : undefined;
  }
  function target(id: string, shape: Target<TouchOwner>['shape'], as: TouchOwner): Target<TouchOwner>[] {
    const box = boxOf(id);
    return box ? [{ as, shape, box }] : [];
  }

  let applied = '', appliedLayout: TouchLayout | undefined;
  // A half turn changes the safe areas and resizes nothing.
  for (const type of ['resize', 'orientationchange']) addEventListener(type, () => { applied = ''; });

  /** The controls of this mode that can have a place of their own, with the element that draws each. The cross has no jump button. */
  const controls = (): [TouchControl, string][] => [[cross() ? 'cross' : 'stick', 'stick'], ...(cross() ? [] : [['jump', 'jumpbtn'] as [TouchControl, string]]), ['crouch', 'crouchbtn'], ['react', 'react-btn']];
  /** Which of them are drawn: a control that appears may stand where a saved one is. */
  const drawn = (): string => {
    const has = (id: string, name: string): string => document.getElementById(id)?.classList.contains(name) ? '1' : '0';
    return has('stick', 'idle') + has('jumpbtn', 'idle') + has('crouchbtn', 'show') + (document.getElementById('react-btn')?.hidden ? '0' : '1');
  };

  function put(id: string, control: TouchControl, place: TouchPlace | undefined, screen: () => Screen): void {
    const el = document.getElementById(id);
    el?.classList.toggle('tp-placed', !!place);
    if (!el || !place) return;
    const c = placeCentre(control, place, screen());
    el.style.setProperty('--tp-x', `${c.x}px`); el.style.setProperty('--tp-y', `${c.y}px`);
    el.style.setProperty('--tp-k', `${place.s / 100}`); el.style.setProperty('--tp-o', `${place.o / 100}`);
  }

  /** Whether a placed control covers another one or the Menu button, as they are drawn now. */
  function covered(placed: ReadonlySet<string>): boolean {
    const all = [...controls().map(([control, id]) => ({ id, shape: control === 'cross' ? 'cross' as const : 'capsule' as const })), { id: 'menubtn', shape: 'capsule' as const }]
      .flatMap(({ id, shape }) => {
        const box = boxOf(id);
        return box ? [{ id, shape, box }] : [];
      });
    return all.some((a, i) => all.slice(i + 1).some(b => (placed.has(a.id) || placed.has(b.id)) && tooClose(a, b)));
  }

  function apply(layout: TouchLayout | undefined): void {
    const w = innerWidth, h = innerHeight, places = layout?.[screenShape(w, h)];
    let held: Screen | null = null;
    const screen = (): Screen => held ??= { w, h, inset: readInsets() };
    const placed = new Set<string>();
    if (cross()) put('jumpbtn', 'jump', undefined, screen);
    for (const [control, id] of controls()) {
      put(id, control, places?.[control], screen);
      if (places?.[control]) placed.add(id);
    }
    // A smaller window can push two saved places together: this window shows the standard places, the saved data stays.
    if (placed.size && covered(placed)) {
      for (const [control, id] of controls()) put(id, control, undefined, screen);
      placed.clear();
    }
    const root = document.documentElement?.classList;
    root?.toggle('tp-own-move', placed.has('stick'));
    root?.toggle('tp-own-jump', placed.has('jumpbtn'));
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
    return pickTarget(x, y, [
      ...(cross() ? target('stick', 'cross', 'move') : [...target('stick', 'capsule', 'move'), ...target('jumpbtn', 'capsule', 'jump')]),
      ...target('crouchbtn', 'capsule', 'crouch'), ...target('react-btn', 'capsule', 'react'),
    ]);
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
