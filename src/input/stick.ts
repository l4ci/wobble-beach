import { clientToCanvas } from '../render/view';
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
  function stickMove(si: number, e: PointerEvent): void {
    const sd = sides[si];
    const dx = Math.max(-STICK_HALF, Math.min(STICK_HALF, e.clientX - sd.ox));
    let v = dx / STICK_HALF;
    const dead = 0.15;
    v = Math.abs(v) < dead ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - dead) / (0.7 - dead));
    inputs[si].axis = v;
    knobs[si].style.left = `calc(50% + ${dx}px)`;
    if (Math.abs(e.clientX - sd.downX) > 12) sd.moved = true;

    // Jump by pushing the stick up: only in mode "stick"; the knob shows the vertical deflection
    if (host.touchJump() === 'stick') {
      const dy = Math.max(-STICK_HALF, Math.min(STICK_HALF, e.clientY - sd.oy));
      knobs[si].style.top = `calc(50% + ${Math.min(0, dy)}px)`;
      const j = stickJumpStep(-dy / STICK_HALF, sd.jumpArmed);
      sd.jumpArmed = j.armed;
      if (j.press) pressJump(si, e.clientX, e.clientY);
      if (j.held) inputs[si].jump = true;
      else if (sd.stickHeld && sd.extra.size === 0) inputs[si].jump = false;   // released upward, no tap holds the jump
      sd.stickHeld = j.held;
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
    if (fixed) { sticks[si].style.left = ''; sticks[si].style.top = ''; }   // the CSS anchor applies; remove stale coordinates from floating mode
    else {
      const point = clientToCanvas(host.canvas, e.clientX, e.clientY);
      sticks[si].style.left = point.x + 'px'; sticks[si].style.top = point.y + 'px';
    }
    sticks[si].classList.toggle('fixed', fixed);
    sticks[si].classList.toggle('tj-stick', host.touchJump() === 'stick');
    sticks[si].classList.add('active'); stickMove(si, e);
  }
  function stickRelease(si: number): void {
    const sd = sides[si];
    if (sd.stickHeld && sd.extra.size === 0) inputs[si].jump = false;
    sd.stickHeld = false; sd.jumpArmed = true;
    sd.stickId = null; inputs[si].axis = 0;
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
