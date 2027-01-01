import { BLOB_R_LOW, W } from '../config/constants';
import { clientToCanvas, view } from '../render/view';
import { t } from '../i18n';
import { mousePlayer, pointerControlled } from './devices';
import type { Sticks } from './stick';
import { jumpAfterPointerRelease, mayTapFigure, mouseDragMoved, mouseTapJump, pauseAfterPointerUnlock, pointerPress, pointerReactionEnd, reactionAim, stickTapJump, TAP_MS } from './pointer-model';
import { cancelReaction, mkSide, openReaction, releaseReaction, sourceInputs, type InputCore } from './types';

export { TAP_MS, TAP_PX } from './pointer-model';

/** Overlays and menus the page handles itself: no gameplay pointer input, no touch-default suppression.
 * Every dialog counts, wherever it is mounted, and so does the toast stack: the touch guards would otherwise swallow their taps (#1722, #1749). */
const UI_AREAS = '#start-wait, dialog, #toast, #app-controls, #menu, #menubtn, #tour, #gameover, #online-end, #online-quick-bar, [data-over-match], #online-pause, #tilthud, #rotate-hint, #react-btn, .reaction-wheel, .crouchbtn';

export const look = { x: 400, y: 200 };

export function attachPointer(core: InputCore, st: Sticks): void {
  const { host, sides } = core;
  const inputs = sourceInputs(core, 'touch'), mouseInputs = sourceInputs(core, 'mouse'), tiltInputs = sourceInputs(core, 'tilt');
  const mouseSides = [mkSide(), mkSide()];
  const tiltSides = [mkSide(), mkSide()];
  /** Mouse reaction menu: the right button holds it open, the movement aims it (pointer-lock deltas, else the offset from the press). */
  const reacts = core.reactions, AIM_PX = 60;
  /** The press on the figure of the arena, until it ends as a tap or as something else (#2943). */
  let figureTap: { id: number; downX: number; downY: number; downT: number; moved: boolean; answer(): void } | null = null;
  let rightOwner = -1, rightOx = 0, rightOy = 0;
  const reactOn = () => !!reacts && (host.reactionsOn?.() ?? true);
  function aimTo(x: number, y: number): void {
    Object.assign(reacts![rightOwner].aim, reactionAim(x, y));
  }
  function rightDown(mp: number, x: number, y: number): void {
    if (!reactOn() || rightOwner >= 0) return;
    rightOwner = mp; rightOx = x; rightOy = y; openReaction(reacts![mp]);
    mouseInputs[mp].jump = false;
  }
  function rightUp(cancel = false): void {
    if (rightOwner < 0) return;
    if (cancel) cancelReaction(reacts![rightOwner]); else releaseReaction(reacts![rightOwner]);   // the aim stays: the app reads it at this release
    rightOwner = -1;
  }
  function mouseJump(si: number, x: number, y: number): void {
    if (!mouseInputs[si].jump) mouseInputs[si].jumpPressed = true;
    mouseInputs[si].jump = true; st.jumpFx(x, y);
  }
  core.resetSource.mouse = () => { rightUp(true); for (const side of mouseSides) { side.extra.clear(); side.dragId = null; } };
  core.resetSource.tilt = () => { for (const side of tiltSides) side.extra.clear(); };
  const { canvas } = host;
  const { stickMove, beginStick, stickRelease, pressJump, jumpFx } = st;
  const twoHumans = () => host.env.twoHumans();
  const mp0 = () => mousePlayer(host.env);

  addEventListener('pointerdown', e => {
    const tg = e.target as HTMLElement;
    // Non-menu overlays own their whole target area, including blank space around controls.
    if (tg.closest('#app-controls, #tour, #gameover, #online-end, #online-quick-bar, [data-over-match], #online-pause, #tilthud, #rotate-hint')) return;
    const point = clientToCanvas(canvas, e.clientX, e.clientY);
    if (tg.closest(UI_AREAS) || host.menuOpen()) {
      // Free menu: a click on the scene (not on a control) triggers the small effects
      if (e.button !== 2 && host.tourHidden() && !tg.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip')) host.sceneClick(point.x, point.y, { ground: true, pointerType: e.pointerType, menu: true });
      return;
    }
    e.preventDefault();
    // A tap dismisses the help line, but not while it still waits behind another hint (#3158).
    const help = document.getElementById('help')!;
    if (getComputedStyle(help).visibility !== 'hidden') help.style.opacity = '0';
    // Beside Crouch or Reactions the tap lands on the court: it is handed to the button, which has no rim of its own here.
    const owner = core.places?.owner(e.clientX, e.clientY);
    if (owner === 'crouch' || owner === 'react') {
      const { pointerId, pointerType, clientX, clientY } = e;
      document.getElementById(owner === 'crouch' ? 'crouchbtn' : 'react-btn')!.dispatchEvent(new PointerEvent('pointerdown', { pointerId, pointerType, clientX, clientY }));
      return;
    }
    const press = pointerPress(host.env, sides, e, point.x < point.width / 2, mouseLocked, host.touchJump(), core.places?.hit(e.clientX, e.clientY));
    const answer = e.button === 2 ? undefined : host.sceneClick(point.x, point.y, { ground: host.phase() === 'over' || host.phase() === 'tourney' || host.mode() === 'bots' || !pointerControlled(host.env), pointerType: e.pointerType, figure: mayTapFigure(press, mouseLocked, host.phase(), twoHumans()) });
    if (answer) figureTap = { id: e.pointerId, downX: e.clientX, downY: e.clientY, downT: performance.now(), moved: false, answer };
    if (press.kind === 'ignore') return;
    const si = press.side;
    switch (press.kind) {
      case 'reaction': rightDown(si, e.clientX, e.clientY); return;
      case 'mouse-jump': {
        const rect = canvas.getBoundingClientRect();
        mouseJump(si, rect.left + rect.width / 2, rect.top + rect.height / 2); mouseSides[si].extra.add('lock'); return;
      }
      case 'mouse-drag':
        // Keep the fallback even when the browser refuses pointer lock.
        try { const r = canvas.requestPointerLock(); if (r && (r as Promise<void>).catch) (r as Promise<void>).catch(() => {}); } catch (err) {}
        Object.assign(mouseSides[si], { dragId: e.pointerId, downT: performance.now(), downX: e.clientX, downY: e.clientY, moved: false });
        mouseInputs[si].dragX = (point.x - view.ox) / view.s;
        return;
      case 'tilt-jump':
        tiltSides[si].extra.add(e.pointerId); if (!tiltInputs[si].jump) tiltInputs[si].jumpPressed = true;
        tiltInputs[si].jump = true; jumpFx(e.clientX, e.clientY); return;
      case 'stick': beginStick(si, e); return;
      case 'touch-jump': sides[si].extra.add(e.pointerId); pressJump(si, e.clientX, e.clientY); return;
    }
  }, { passive: false });

  // Pointer lock: mouse captured
  let mouseLocked = false, lockX = 200;
  document.addEventListener('pointerlockchange', () => {
    mouseLocked = document.pointerLockElement === canvas;
    rightUp(true);
    const mp = Math.max(0, mp0());
    if (mouseLocked) {
      lockX = host.blobX(mp); mouseInputs[mp].dragX = lockX;
      for (const sd of mouseSides) { sd.dragId = null; }
      document.getElementById('help')!.style.opacity = '';
      document.getElementById('helpkb')!.textContent = t('hud.mouseLocked');
    } else {
      for (let i = 0; i < 2; i++) { mouseInputs[i].dragX = null; mouseSides[i].extra.delete('lock'); if (mouseSides[i].extra.size === 0) mouseInputs[i].jump = false; }
      if (pauseAfterPointerUnlock(host.menuOpen(), host.phase())) host.pauseGame();
    }
  });
  addEventListener('mousemove', e => {
    if (!mouseLocked) return;
    const mp = Math.max(0, mp0());
    if (rightOwner >= 0) { const a = reacts![rightOwner].aim; aimTo(a.x + e.movementX / AIM_PX, a.y + e.movementY / AIM_PX); return; }   // the wobble stands still while the menu is open
    const edge = BLOB_R_LOW * (host.blobSize?.() ?? 1);
    lockX = Math.max(edge, Math.min(W - edge, lockX + e.movementX / view.s));
    mouseInputs[mp].dragX = lockX;
  });
  addEventListener('mouseup', e => { if (mouseLocked && e.button !== 2) { const mp = Math.max(0, mp0()); mouseSides[mp].extra.delete('lock'); if (mouseSides[mp].extra.size === 0) mouseInputs[mp].jump = false; } });
  addEventListener('pointermove', e => {
    const point = clientToCanvas(canvas, e.clientX, e.clientY);
    look.x = (point.x - view.ox) / view.s; look.y = (point.y - view.oy) / view.s;
    if (figureTap?.id === e.pointerId) figureTap.moved = mouseDragMoved(figureTap, e.clientX, e.clientY);
    for (let si = 0; si < 2; si++) {
      if (e.pointerId === sides[si].stickId) { e.preventDefault(); stickMove(si, e); }
      if (e.pointerId === mouseSides[si].dragId) {
        const sd = mouseSides[si];
        sd.moved = mouseDragMoved(sd, e.clientX, e.clientY);
        // Right button while the left is held: arrives as pointermove with the button bit set
        const rightNow = (e.buttons & 2) !== 0;
        if (rightNow && rightOwner < 0) rightDown(si, e.clientX, e.clientY);
        if (!rightNow && rightOwner === si) rightUp();
        if (rightOwner === si) mouseInputs[si].dragX = null;   // neutral input while the menu is open
        else mouseInputs[si].dragX = (point.x - view.ox) / view.s;
      }
    }
    if (rightOwner >= 0 && !mouseLocked && e.pointerType === 'mouse') {
      if ((e.buttons & 2) === 0) rightUp();
      else aimTo((e.clientX - rightOx) / AIM_PX, (e.clientY - rightOy) / AIM_PX);
    }
  }, { passive: false });
  function pointerEnd(e: PointerEvent): void {
    const reactionEnd = pointerReactionEnd(e);
    if (reactionEnd) rightUp(reactionEnd === 'cancel');
    if (figureTap?.id === e.pointerId) {
      if (e.type === 'pointerup' && !figureTap.moved && performance.now() - figureTap.downT < TAP_MS) figureTap.answer();
      figureTap = null;
    }
    for (let si = 0; si < 2; si++) {
      const sd = sides[si];
      if (e.pointerId === sd.stickId) {
        // a short tap without dragging = jump (in 2-player mode); a cancelled contact only releases the stick
        if (stickTapJump(sd, e, twoHumans(), performance.now())) { inputs[si].jumpPressed = true; jumpFx(e.clientX, e.clientY); }
        stickRelease(si);
      }
      const touchJump = jumpAfterPointerRelease(sd.extra, e.pointerId, sd.stickHeld);
      sd.extra.delete(e.pointerId);
      if (touchJump !== null) inputs[si].jump = touchJump;
      for (const [pair, state] of [[mouseInputs, mouseSides], [tiltInputs, tiltSides]] as const) {
        const side = state[si];
        const jump = jumpAfterPointerRelease(side.extra, e.pointerId, false);
        side.extra.delete(e.pointerId);
        if (jump !== null) pair[si].jump = jump;
        if (e.pointerId === side.dragId) {
          // Fallback without pointer lock: a quick left tap jumps; holding or dragging follows the cursor.
          if (pair === mouseInputs && mouseTapJump(side, e, performance.now(), rightOwner)) { pair[si].jumpPressed = true; jumpFx(e.clientX, e.clientY); }
          side.dragId = null; pair[si].dragX = null;
        }
      }
    }
  }
  addEventListener('pointerup', pointerEnd);
  addEventListener('pointercancel', pointerEnd);
  addEventListener('blur', e => {
    if (e.target === window) host.autoPause();   // blur of INPUT fields does not bubble; still count only window
    core.resetAll?.(); figureTap = null;
    for (let si = 0; si < 2; si++) { stickRelease(si); sides[si].extra.clear(); sides[si].dragId = null; inputs[si].dragX = null; inputs[si].jump = false; }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { core.resetAll?.(); host.autoPause(); } });

  // a double tap must not select or zoom
  addEventListener('dblclick', e => e.preventDefault(), { passive: false });
  addEventListener('selectstart', e => e.preventDefault());
  addEventListener('touchstart', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); }, { passive: false });
  addEventListener('touchend', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); }, { passive: false });
  // iOS ignores the viewport meta tag, so this handler is what blocks pinch there; menus keep zoom (#831).
  addEventListener('gesturestart', e => { if (!(e.target as HTMLElement).closest?.(UI_AREAS)) e.preventDefault(); });
  addEventListener('contextmenu', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); });
}
