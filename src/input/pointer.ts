import { BLOB_R_LOW, W } from '../config/constants';
import { clientToCanvas, view } from '../render/view';
import { t } from '../i18n';
import { beep } from '../audio/context';
import { mousePlayer, pointerControlled, tiltTapSide, usesTouch } from './devices';
import type { Sticks } from './stick';
import { cancelReaction, mkSide, openReaction, releaseReaction, sourceInputs, type InputCore } from './types';

/** Overlays and menus the page handles itself: no gameplay pointer input, no touch-default suppression. */
const UI_AREAS = '#navigation-leave, #save-conflict, #app-controls, #menu, #menubtn, #tour, #gameover, #online-end, #online-quick-bar, #online-pause, #tilthud, #react-btn, .reaction-wheel';

export const look = { x: 400, y: 200 };
/** Fallback tap-to-jump: a left press shorter than this and moving less than this counts as a tap. */
export const TAP_MS = 200, TAP_PX = 8;

export function attachPointer(core: InputCore, st: Sticks): void {
  const { host, sides } = core;
  const inputs = sourceInputs(core, 'touch'), mouseInputs = sourceInputs(core, 'mouse'), tiltInputs = sourceInputs(core, 'tilt');
  const mouseSides = core.sources ? [mkSide(), mkSide()] : sides;
  const tiltSides = core.sources ? [mkSide(), mkSide()] : sides;
  /** Mouse reaction menu: the right button holds it open, the movement aims it (pointer-lock deltas, else the offset from the press). */
  const reacts = core.reactions, AIM_PX = 60;
  let rightOwner = -1, rightOx = 0, rightOy = 0;
  const reactOn = () => !!reacts && (host.reactionsOn?.() ?? true);
  function aimTo(x: number, y: number): void {
    const a = reacts![rightOwner].aim, len = Math.hypot(x, y);
    a.x = len > 1 ? x / len : x; a.y = len > 1 ? y / len : y;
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
  if (core.resetSource) {
    core.resetSource.mouse = () => { rightUp(true); for (const side of mouseSides) { side.extra.clear(); side.dragId = null; } };
    core.resetSource.tilt = () => { for (const side of tiltSides) side.extra.clear(); };
  }
  const { canvas } = host;
  const { stickMove, beginStick, stickRelease, pressJump, jumpFx } = st;
  const twoHumans = () => host.env.twoHumans();
  const mp0 = () => mousePlayer(host.env);

  canvas.addEventListener('pointerdown', () => { beep(0.001, 0.01); });   // Audio-Unlock

  addEventListener('pointerdown', e => {
    const tg = e.target as HTMLElement;
    // Non-menu overlays own their whole target area, including blank space around controls.
    if (tg.closest('#app-controls, #tour, #gameover, #online-end, #online-quick-bar, #online-pause, #tilthud')) return;
    const point = clientToCanvas(canvas, e.clientX, e.clientY);
    if (tg.closest(UI_AREAS) || host.menuOpen()) {
      // Freies Menü: Klick auf die Szene (nicht auf ein Bedienelement) löst die kleinen Effekte aus
      if (e.button !== 2 && host.tourHidden() && !tg.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip, .setup .row')) { host.menuSceneClick?.(point.x, point.y); host.sceneFxAt(point.x, point.y, true, e.pointerType); }
      return;
    }
    e.preventDefault();
    document.getElementById('help')!.style.opacity = '0';
    if (e.button !== 2) { host.sceneClick(point.x, point.y); host.sceneFxAt(point.x, point.y, host.phase() === 'over' || host.phase() === 'tourney' || host.mode() === 'bots' || !pointerControlled(host.env), e.pointerType); }
    const leftHalf = point.x < point.width / 2;
    if (e.pointerType === 'mouse') {
      const mp = mp0(); if (mp < 0) return;   // kein Spieler auf Maus
      if (e.button === 2) { rightDown(mp, e.clientX, e.clientY); return; }   // Rechtsklick = Reaktionsmenü (Springen ist die linke Taste)
      if (mouseLocked) { const rect = canvas.getBoundingClientRect(); mouseJump(mp, rect.left + rect.width / 2, rect.top + rect.height / 2); mouseSides[mp].extra.add('lock'); return; }   // gecaptured: jeder Klick = Sprung
      // Maus einfangen: Cursor verschwindet, Figur folgt der Mausbewegung, Klick = Sprung, Esc = freigeben
      try { const r = canvas.requestPointerLock(); if (r && (r as Promise<void>).catch) (r as Promise<void>).catch(() => {}); } catch (err) {}
      // Fallback (falls der Lock verweigert wird): linke Taste halten = Figur folgt dem Cursor
      Object.assign(mouseSides[mp], { dragId: e.pointerId, downT: performance.now(), downX: e.clientX, downY: e.clientY, moved: false });
      mouseInputs[mp].dragX = (point.x - view.ox) / view.s;
      return;
    }
    // Neigung (#132): kein Stick, jeder Tipp auf die eigene Feldhälfte springt (Turnier: nur die Tilt-Seite; lokaler Coop kennt kein 'tilt')
    const tiltSide = tiltTapSide(host.env, leftHalf);
    if (e.pointerType !== 'mouse' && tiltSide >= 0) { tiltSides[tiltSide].extra.add(e.pointerId); if (!tiltInputs[tiltSide].jump) tiltInputs[tiltSide].jumpPressed = true; tiltInputs[tiltSide].jump = true; jumpFx(e.clientX, e.clientY); return; }
    if (e.pointerType !== 'mouse' && !usesTouch(host.env, twoHumans() ? (leftHalf ? 0 : 1) : 0)) return;
    if (!twoHumans()) {
      // Solo-Stick-Sprung (#429): überall starten, unabhängig vom Layout; nur Hochziehen springt.
      const wholeScreen = host.touchJump() === 'stick';
      if (wholeScreen) {
        if (sides[0].stickId === null) beginStick(0, e);
      }
      else if (leftHalf) { if (sides[0].stickId !== null) return; beginStick(0, e); }
      else { sides[0].extra.add(e.pointerId); pressJump(0, e.clientX, e.clientY); }
    } else {
      const si = leftHalf ? 0 : 1;
      if (sides[si].stickId === null) { beginStick(si, e); }
      else { sides[si].extra.add(e.pointerId); pressJump(si, e.clientX, e.clientY); }
    }
  }, { passive: false });

  // Pointer-Lock: Maus gecaptured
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
      if (!host.menuOpen() && ['countdown', 'serve', 'play', 'point', 'setend'].includes(host.phase())) host.pauseGame();
    }
  });
  addEventListener('mousemove', e => {
    if (!mouseLocked) return;
    const mp = Math.max(0, mp0());
    if (rightOwner >= 0) { const a = reacts![rightOwner].aim; aimTo(a.x + e.movementX / AIM_PX, a.y + e.movementY / AIM_PX); return; }   // the wobble stands still while the menu is open
    lockX = Math.max(BLOB_R_LOW, Math.min(W - BLOB_R_LOW, lockX + e.movementX / view.s));
    mouseInputs[mp].dragX = lockX;
  });
  addEventListener('mouseup', e => { if (mouseLocked && e.button !== 2) { const mp = Math.max(0, mp0()); mouseSides[mp].extra.delete('lock'); if (mouseSides[mp].extra.size === 0) mouseInputs[mp].jump = false; } });
  addEventListener('pointermove', e => {
    const point = clientToCanvas(canvas, e.clientX, e.clientY);
    look.x = (point.x - view.ox) / view.s; look.y = (point.y - view.oy) / view.s;
    for (let si = 0; si < 2; si++) {
      if (e.pointerId === sides[si].stickId) { e.preventDefault(); stickMove(si, e); }
      if (e.pointerId === mouseSides[si].dragId) {
        const sd = mouseSides[si];
        if (Math.hypot(e.clientX - sd.downX, e.clientY - sd.downY) > TAP_PX) sd.moved = true;
        // Rechte Taste während gehaltener linker Taste: kommt als pointermove mit gesetztem Button-Bit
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
    if (e.pointerType === 'mouse' && (e.button === 2 || e.type === 'pointercancel')) rightUp(e.type === 'pointercancel');
    for (let si = 0; si < 2; si++) {
      const sd = sides[si];
      if (e.pointerId === sd.stickId) {
        // kurzes Tippen ohne Ziehen = Sprung (im 2-Spieler-Modus)
        if (twoHumans() && !sd.moved && performance.now() - sd.downT < 180) { inputs[si].jumpPressed = true; jumpFx(e.clientX, e.clientY); }
        stickRelease(si);
      }
      if (sd.extra.delete(e.pointerId) && sd.extra.size === 0) inputs[si].jump = sd.stickHeld;
      for (const [pair, state] of [[mouseInputs, mouseSides], [tiltInputs, tiltSides]] as const) {
        const side = state[si];
        if (side.extra.delete(e.pointerId) && side.extra.size === 0) pair[si].jump = false;
        if (e.pointerId === side.dragId) {
          // Fallback without pointer lock: a quick left tap jumps; holding or dragging follows the cursor.
          if (pair === mouseInputs && e.type === 'pointerup' && e.button === 0 && !side.moved && performance.now() - side.downT < TAP_MS && rightOwner < 0) { pair[si].jumpPressed = true; jumpFx(e.clientX, e.clientY); }
          side.dragId = null; pair[si].dragX = null;
        }
      }
    }
  }
  addEventListener('pointerup', pointerEnd);
  addEventListener('pointercancel', pointerEnd);
  addEventListener('blur', e => {
    if (e.target === window) host.autoPause();   // blur von INPUT-Feldern bubbelt nicht, trotzdem nur window zählen
    core.resetAll?.();
    for (let si = 0; si < 2; si++) { stickRelease(si); sides[si].extra.clear(); sides[si].dragId = null; inputs[si].dragX = null; inputs[si].jump = false; }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { core.resetAll?.(); host.autoPause(); } });

  // Doppeltippen soll nichts markieren oder zoomen
  addEventListener('dblclick', e => e.preventDefault(), { passive: false });
  addEventListener('selectstart', e => e.preventDefault());
  addEventListener('touchstart', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); }, { passive: false });
  addEventListener('touchend', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); }, { passive: false });
  // iOS ignores the viewport meta tag, so this handler is what blocks pinch there; menus keep zoom (#831).
  addEventListener('gesturestart', e => { if (!(e.target as HTMLElement).closest?.(UI_AREAS)) e.preventDefault(); });
  addEventListener('contextmenu', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); });
}
