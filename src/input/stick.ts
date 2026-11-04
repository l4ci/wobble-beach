import { clientToCanvas } from '../render/view';
import { sourceInputs, type InputCore } from './types';

const STICK_HALF = 51; // max. Auslenkung des Knaufs in px
/** Sprung per Stick nach oben (#131): Schwelle als Anteil der maximalen Auslenkung; Re-Arm-Grenze = vertikale Totzone */
export const JUMP_ON = 0.6;
export const JUMP_REARM = 0.3;

/** Flankenlogik: genau ein Sprung je Überschreiten der Schwelle; erst unterhalb von JUMP_REARM wieder scharf. `held` = oberhalb der Schwelle. */
export function stickJumpStep(up: number, armed: boolean): { armed: boolean; press: boolean; held: boolean } {
  const held = up >= JUMP_ON;
  if (up < JUMP_REARM) return { armed: true, press: false, held };
  if (held && armed) return { armed: false, press: true, held };
  return { armed, press: false, held };
}

// Schwebende Touch-Steuerung (Zustand je Seite liegt in core.sides)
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

    // Sprung per Stick nach oben: nur im Modus „stick“; Knauf zeigt die vertikale Auslenkung
    if (host.touchJump() === 'stick') {
      const dy = Math.max(-STICK_HALF, Math.min(STICK_HALF, e.clientY - sd.oy));
      knobs[si].style.top = `calc(50% + ${Math.min(0, dy)}px)`;
      const j = stickJumpStep(-dy / STICK_HALF, sd.jumpArmed);
      sd.jumpArmed = j.armed;
      if (j.press) pressJump(si, e.clientX, e.clientY);
      if (j.held) inputs[si].jump = true;
      else if (sd.stickHeld && sd.extra.size === 0) inputs[si].jump = false;   // Loslassen nach oben, kein Tipp hält den Sprung
      sd.stickHeld = j.held;
    }

    // Stick wandert mit, wenn der Finger weiter zieht als der Ausschlag
    const over = (e.clientX - sd.ox) - dx;
    if (over !== 0) {
      sd.ox += over;
      if (!fixedLayout()) sticks[si].style.left = clientToCanvas(host.canvas, sd.ox, sd.oy).x + 'px';
    }
  }
  /** Fester Anker nur solo; lokales Zwei-Spieler-Splitscreen bleibt schwebend (#344). */
  function fixedLayout(): boolean { return host.touchLayout().fixed && !host.env.twoHumans(); }
  /** Floating, auto-hide off: Box bleibt nach dem ersten Touch am letzten Berührpunkt; davor am Standard-Anker. */
  let placed = false;
  function beginStick(si: number, e: PointerEvent): void {
    const sd = sides[si];
    sd.stickId = e.pointerId; sd.ox = e.clientX; sd.oy = e.clientY; sd.jumpArmed = true; sd.stickHeld = false; sd.downT = performance.now(); sd.downX = e.clientX; sd.moved = false;
    const fixed = fixedLayout();
    if (si === 0) placed = !fixed;
    if (fixed) { sticks[si].style.left = ''; sticks[si].style.top = ''; }   // CSS-Anker gilt; veraltete Koordinaten aus dem Schwebe-Modus entfernen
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
    // Ohne Auto-Ausblenden bleibt die Box (Seite 0, solo) stehen; Splitscreen blendet immer aus
    if (host.touchLayout().autoHide || si !== 0 || host.env.twoHumans()) sticks[si].classList.remove('active');
    knobs[si].style.left = '50%'; knobs[si].style.top = '50%';
  }
  /** Ruhe-Sichtbarkeit (#344): `visible` = Touch steuert Seite 0, solo, kein Menü. Schwebend + Auto-Ausblenden bleibt wie bisher. */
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
