/**
 * The touch controls, once for the game (`touch-places.ts`) and the editor "Arrange controls" (#3302): which element
 * draws each one, when it is there, how a saved place goes on it and when two of them overlap.
 */
import { placeCentre, tooClose, TOUCH_CONTROLS, type Box, type Screen, type Target, type TouchControl, type TouchPlace } from '../config/touch-layout';
import type { TouchOwner } from './types';

export interface TouchMode {
  /** The cross of arrows instead of stick and jump button. */
  cross: boolean;
  /** Crouch is allowed. */
  crouch: boolean;
  react: boolean;
  /** Tilt keeps the crouch button beside the cross setting: it has no cross on the screen. */
  tilt?: boolean;
}

interface ControlDef {
  /** Id of the element in the game. */
  element: string;
  /** Its class in the style sheets. */
  css: string;
  /** Classes that give the element its box before a frame has shown it. */
  look: readonly string[];
  /** The class under which it is drawn; without one, `hidden` alone decides. */
  drawnBy?: 'idle' | 'show';
  shape: Target<unknown>['shape'];
  owner: TouchOwner;
  there(mode: TouchMode): boolean;
}

export const TOUCH_TABLE: Record<TouchControl, ControlDef> = {
  stick: { element: 'stick', css: 'stickbox', look: ['idle', 'fixed'], drawnBy: 'idle', shape: 'capsule', owner: 'move', there: m => !m.cross },
  cross: { element: 'stick', css: 'stickbox', look: ['idle', 'fixed', 'tj-stick', 'tj-cross'], drawnBy: 'idle', shape: 'cross', owner: 'move', there: m => m.cross },
  jump: { element: 'jumpbtn', css: 'jumpbtn', look: ['idle'], drawnBy: 'idle', shape: 'capsule', owner: 'jump', there: m => !m.cross },
  crouch: { element: 'crouchbtn', css: 'crouchbtn', look: [], drawnBy: 'show', shape: 'capsule', owner: 'crouch', there: m => m.crouch && (!m.cross || !!m.tilt) },
  react: { element: 'react-btn', css: 'reactbtn', look: [], shape: 'capsule', owner: 'react', there: m => m.react },
};

/** The controls of a mode, in the order in which they are drawn. */
export const controlsIn = (mode: TouchMode): TouchControl[] => TOUCH_CONTROLS.filter(c => TOUCH_TABLE[c].there(mode));

/** Puts a saved place on the element that draws a control; without one, the style sheet places it again. */
export function putPlace(el: HTMLElement, control: TouchControl, place: TouchPlace | undefined, screen: () => Screen): void {
  el.classList.toggle('tp-placed', !!place);
  if (!place) return;
  const c = placeCentre(control, place, screen());
  el.style.setProperty('--tp-x', `${c.x}px`); el.style.setProperty('--tp-y', `${c.y}px`);
  el.style.setProperty('--tp-k', `${place.s / 100}`); el.style.setProperty('--tp-o', `${place.o / 100}`);
}

/** Whether one of `moved` covers another drawn control or the Menu button. */
export function covers(drawn: readonly Target<TouchControl>[], menu: Box | undefined, moved: ReadonlySet<TouchControl>): boolean {
  const all: Target<TouchControl | null>[] = menu ? [...drawn, { as: null, shape: 'capsule', box: menu }] : [...drawn];
  const isMoved = (c: TouchControl | null): boolean => c !== null && moved.has(c);
  return all.some((a, i) => all.slice(i + 1).some(b => (isMoved(a.as) || isMoved(b.as)) && tooClose(a, b)));
}
