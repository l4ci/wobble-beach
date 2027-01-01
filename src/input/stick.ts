import { clientToCanvas } from '../render/view';
import { crossDownStep, crossRead, CROSS_IDLE, newDownArm, type CrossState } from './cross';
import { stickAxis } from './gamepad';
import { sourceInputs, type InputCore } from './types';

const STICK_HALF = 51; // max knob deflection in px
/** Jump by pushing the stick up (#131): threshold as a share of the maximum deflection; re-arm limit = vertical dead zone */
export const JUMP_ON = 0.6;
export const JUMP_REARM = 0.3;

/** Edge logic: exactly one jump per crossing of the threshold; armed again only below JUMP_REARM. `held` = above the threshold. */
export function stickJumpStep(up: number, armed: boolean): { armed: boolean; press: boolean; held: boolean } {
  const held = up >= JUMP_ON;
  if (up < JUMP_REARM) return { armed: true, press: false, held };
  if (held && armed) return { armed: false, press: true, held };
  return { armed, press: false, held };
}

// Floating touch control (state per side lives in core.sides)
export function createSticks(core: InputCore) {
  const { host, sides, sticks, knobs, jumpBtn } = core;
  const inputs = sourceInputs(core, 'touch');
  /** One person with the stick setting holds a cross of four arrows (#3247); two people keep the round stick. */
  const crossMode = (): boolean => host.touchJump() === 'stick' && !host.env.twoHumans();
  /** What the arrows of the cross hold per side, and the lit arrows. */
  const held: [CrossState, CrossState] = [CROSS_IDLE, CROSS_IDLE];
  const arms = [newDownArm(), newDownArm()];
  function light(si: number, state: CrossState): void {
    held[si] = state; sides[si].down = state.down;
    const list = sticks[si].classList;
    list.toggle('go-u', state.up); list.toggle('go-d', state.down); list.toggle('go-l', state.left); list.toggle('go-r', state.right);
  }
  /** Up jumps once per entry and holds the jump while it stays up. */
  function jumpHold(si: number, up: boolean, press: boolean, e: PointerEvent): void {
    const sd = sides[si];
    if (press) pressJump(si, e.clientX, e.clientY);
    if (up) inputs[si].jump = true;
    else if (sd.stickHeld && sd.extra.size === 0) inputs[si].jump = false;   // released upward, no tap holds the jump
    sd.stickHeld = up;
  }
  function crossMove(si: number, e: PointerEvent): void {
    const sd = sides[si], k = sd.k ?? 1;
    // A cross under the finger follows it like the stick; a fixed one with own hit areas stays.
    if (!core.places?.active()) {
      const reach = STICK_HALF * k, x = e.clientX - sd.ox, y = e.clientY - sd.oy;
      const overX = x - Math.max(-reach, Math.min(reach, x)), overY = y - Math.max(-reach, Math.min(reach, y));
      sd.ox += overX; sd.oy += overY;
      if ((overX || overY) && !fixedLayout()) {
        const point = clientToCanvas(host.canvas, sd.ox, sd.oy);
        sticks[si].style.left = point.x + 'px'; sticks[si].style.top = point.y + 'px';
      }
    }
    const state = crossRead(e.clientX - sd.ox, e.clientY - sd.oy, k, held[si], !core.places?.active());
    inputs[si].axis = state.axis;
    const down = crossDownStep(arms[si]!, state, e.clientX - sd.ox, e.clientY - sd.oy, k);
    arms[si] = down.arm;
    if (down.press) sd.downs = (sd.downs ?? 0) + 1;
    light(si, state);
    jumpHold(si, state.up, state.up && !sd.stickHeld, e);
  }
  function stickMove(si: number, e: PointerEvent): void {
    const sd = sides[si];
    if (Math.abs(e.clientX - sd.downX) > 12) sd.moved = true;
    if (sd.cross) { crossMove(si, e); return; }
    const k = sd.k ?? 1, half = STICK_HALF * k;
    const dx = Math.max(-half, Math.min(half, e.clientX - sd.ox));
    inputs[si].axis = stickAxis(dx / half);
    knobs[si].style.left = `calc(50% + ${dx / k}px)`;   // the box is scaled, so its own px are smaller or larger

    // Jump by pushing the stick up: only in mode "stick"; the knob shows the vertical deflection
    if (host.touchJump() === 'stick') {
      const dy = Math.max(-half, Math.min(half, e.clientY - sd.oy));
      knobs[si].style.top = `calc(50% + ${Math.min(0, dy) / k}px)`;
      const j = stickJumpStep(-dy / half, sd.jumpArmed);
      sd.jumpArmed = j.armed;
      jumpHold(si, j.held, j.press, e);
    }

    // The stick follows when the finger drags past its deflection
    const over = (e.clientX - sd.ox) - dx;
    if (over !== 0) {
      sd.ox += over;
      if (!fixedLayout()) sticks[si].style.left = clientToCanvas(host.canvas, sd.ox, sd.oy).x + 'px';
    }
  }
  /** Fixed anchor only solo; local two-player split screen stays floating (#344). */
  function fixedLayout(): boolean { return host.touchLayout().fixed && !host.env.twoHumans(); }
  /** Floating, auto-hide off: after the first touch the box stays at the last touch point; before that at the default anchor. */
  let placed = false;
  function beginStick(si: number, e: PointerEvent): void {
    const sd = sides[si];
    sd.stickId = e.pointerId; sd.ox = e.clientX; sd.oy = e.clientY; sd.jumpArmed = true; sd.stickHeld = false; sd.downT = performance.now(); sd.downX = e.clientX; sd.moved = false;
    const fixed = fixedLayout();
    if (si === 0) placed = !fixed;
    sd.cross = crossMode(); sd.k = 1;
    arms[si] = newDownArm();
    light(si, CROSS_IDLE);
    if (fixed) { sticks[si].style.left = ''; sticks[si].style.top = ''; }   // the CSS anchor applies; remove stale coordinates from floating mode
    else {
      const point = clientToCanvas(host.canvas, e.clientX, e.clientY);
      sticks[si].style.left = point.x + 'px'; sticks[si].style.top = point.y + 'px';
    }
    sticks[si].classList.toggle('fixed', fixed);
    sticks[si].classList.toggle('tj-stick', host.touchJump() === 'stick');
    sticks[si].classList.toggle('tj-cross', sd.cross);
    sticks[si].classList.add('active');
    // A control with own hit areas has a size of its own, and the cross counts from its middle: the arrow under the finger holds at once.
    const el = sticks[si], box = core.places?.active() ? el.getBoundingClientRect?.() : undefined;
    if (box?.width) {
      sd.k = box.width / el.offsetWidth;
      if (sd.cross) { sd.ox = box.left + box.width / 2; sd.oy = box.top + box.height / 2; }
    }
    stickMove(si, e);
  }
  function stickRelease(si: number): void {
    const sd = sides[si];
    if (sd.stickHeld && sd.extra.size === 0) inputs[si].jump = false;
    sd.stickHeld = false; sd.jumpArmed = true;
    sd.stickId = null; inputs[si].axis = 0;
    light(si, CROSS_IDLE);
    // Without auto-hide the box (side 0, solo) stays; split screen always hides
    if (host.touchLayout().autoHide || si !== 0 || host.env.twoHumans()) sticks[si].classList.remove('active');
    knobs[si].style.left = '50%'; knobs[si].style.top = '50%';
  }
  /** Idle visibility (#344): `visible` = touch steers side 0, solo, no menu. Floating + auto-hide stays as before. */
  function syncLayout(visible: boolean): void {
    const layout = host.touchLayout();
    const stick = sticks[0], idle = visible && !layout.autoHide;
    const fixed = fixedLayout();
    if (fixed) placed = false;
    stick.classList.toggle('idle', idle);
    if (idle) {
      stick.classList.toggle('fixed', fixed || !placed);
      stick.classList.toggle('tj-stick', host.touchJump() === 'stick');
      stick.classList.toggle('tj-cross', crossMode());
      if ((fixed || !placed) && (stick.style.left || stick.style.top)) { stick.style.left = ''; stick.style.top = ''; }
    } else if (!visible && sides[0].stickId === null) stick.classList.remove('active');
    jumpBtn?.classList.toggle('idle', idle && fixed && host.touchJump() === 'button');
  }
  function jumpFx(x: number, y: number): void {
    const d = document.createElement('div'); d.className = 'jumpfx';
    const point = clientToCanvas(host.canvas, x, y);
    d.style.left = point.x + 'px'; d.style.top = point.y + 'px';
    document.body.appendChild(d); setTimeout(() => d.remove(), 400);
  }
  function pressJump(si: number, x: number, y: number): void {
    const inp = inputs[si];
    if (!inp.jump) inp.jumpPressed = true;
    inp.jump = true; jumpFx(x, y);
    if (jumpBtn) { jumpBtn.classList.add('pressed'); setTimeout(() => jumpBtn.classList.remove('pressed'), 150); }
  }
  return { stickMove, beginStick, stickRelease, pressJump, jumpFx, syncLayout };
}
export type Sticks = ReturnType<typeof createSticks>;
