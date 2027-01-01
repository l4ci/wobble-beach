import { pickTarget, placeCentre, screenShape, type Screen, type Target, type TouchControl, type TouchLayout } from '../config/touch-layout';
import { usesSource } from './devices';
import type { ControlHit } from './pointer-model';
import type { InputHost, TouchPlaces } from './types';

/** The safe areas in CSS px; a probe, because `env()` has no script API. */
function readInsets(): Screen['inset'] {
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

  function target(id: string, shape: Target<ControlHit>['shape'], as: ControlHit): Target<ControlHit>[] {
    // The drawn box, so size and place need no second copy here; a hidden control has no width.
    const box = document.getElementById(id)?.getBoundingClientRect?.();
    return box?.width ? [{ as, shape, box }] : [];
  }

  let applied = '', appliedLayout: TouchLayout | undefined;
  addEventListener('resize', () => { applied = ''; });

  function apply(layout: TouchLayout | undefined): void {
    const w = innerWidth, h = innerHeight, places = layout?.[screenShape(w, h)];
    let screen: Screen | null = null;
    const own = (control: TouchControl, id: string): boolean => {
      const el = document.getElementById(id), place = places?.[control];
      el?.classList.toggle('tp-placed', !!place);
      if (!el || !place) return false;
      const c = placeCentre(control, place, screen ??= { w, h, inset: readInsets() });
      el.style.setProperty('--tp-x', `${c.x}px`); el.style.setProperty('--tp-y', `${c.y}px`);
      el.style.setProperty('--tp-k', `${place.s / 100}`); el.style.setProperty('--tp-o', `${place.o / 100}`);
      return true;
    };
    const root = document.documentElement?.classList;
    root?.toggle('tp-own-move', own(cross() ? 'cross' : 'stick', 'stick'));
    root?.toggle('tp-own-jump', own('jump', 'jumpbtn'));
    own('crouch', 'crouchbtn'); own('react', 'react-btn');
  }

  return {
    active,
    hit(x, y) {
      if (!active()) return undefined;
      return pickTarget(x, y, cross() ? target('stick', 'cross', 'move') : [...target('stick', 'capsule', 'move'), ...target('jumpbtn', 'capsule', 'jump')]);
    },
    sync() {
      const on = active() && usesSource(host.env, 0, 'touch');
      document.documentElement?.classList.toggle('touch-places', on);
      const layout = on ? host.touchPlaces?.() : undefined;
      // The crouch button is built on its first show, so its arrival counts as a change.
      const now = `${on} ${innerWidth}x${innerHeight} ${cross()} ${!!document.getElementById('crouchbtn')}`;
      if (now === applied && layout === appliedLayout) return;
      applied = now; appliedLayout = layout;
      apply(layout);
    },
  };
}
