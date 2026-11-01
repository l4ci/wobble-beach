import type { InputCore } from './types';

const STICK_HALF = 51; // max. Auslenkung des Knaufs in px

// Schwebende Touch-Steuerung (Zustand je Seite liegt in core.sides)
export function createSticks(core: InputCore) {
  const { host, inputs, sides, sticks, knobs } = core;
  function stickMove(si: number, e: PointerEvent): void {
    const sd = sides[si];
    const dx = Math.max(-STICK_HALF, Math.min(STICK_HALF, e.clientX - sd.ox));
    let v = dx / STICK_HALF;
    const dead = 0.15;
    v = Math.abs(v) < dead ? 0 : Math.sign(v) * Math.min(1, (Math.abs(v) - dead) / (0.7 - dead));
    inputs[si].axis = v;
    knobs[si].style.left = `calc(50% + ${dx}px)`;
    if (Math.abs(e.clientX - sd.downX) > 12) sd.moved = true;

    // Stick wandert mit, wenn der Finger weiter zieht als der Ausschlag
    const over = (e.clientX - sd.ox) - dx;
    if (over !== 0) { sd.ox += over; sticks[si].style.left = sd.ox + 'px'; }
  }
  function beginStick(si: number, e: PointerEvent): void {
    const sd = sides[si];
    sd.stickId = e.pointerId; sd.ox = e.clientX; sd.downT = performance.now(); sd.downX = e.clientX; sd.moved = false;
    sticks[si].style.left = e.clientX + 'px'; sticks[si].style.top = e.clientY + 'px';
    sticks[si].classList.add('active'); stickMove(si, e);
  }
  function stickRelease(si: number): void {
    sides[si].stickId = null; inputs[si].axis = 0; sticks[si].classList.remove('active'); knobs[si].style.left = '50%';
  }
  function jumpFx(x: number, y: number): void {
    const d = document.createElement('div'); d.className = 'jumpfx';
    d.style.left = x + 'px'; d.style.top = y + 'px';
    document.body.appendChild(d); setTimeout(() => d.remove(), 400);
  }
  function pressJump(si: number, x: number, y: number): void {
    const inp = inputs[si];
    if (!inp.jump) { inp.jumpPressed = true; host.startOrRestart(); }
    inp.jump = true; jumpFx(x, y);
  }
  return { stickMove, beginStick, stickRelease, pressJump, jumpFx };
}
export type Sticks = ReturnType<typeof createSticks>;
