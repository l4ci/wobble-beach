import { BLOB_R_LOW, W } from '../config/constants';
import { clientToCanvas, view } from '../render/view';
import { t } from '../i18n';
import { beep } from '../audio/context';
import { mousePlayer, pointerControlled, tiltTapSide, usesTouch } from './devices';
import type { Sticks } from './stick';
import { mkSide, sourceInputs, type InputCore } from './types';

/** Overlays and menus the page handles itself: no gameplay pointer input, no touch-default suppression. */
const UI_AREAS = '#navigation-leave, #app-controls, #menu, #menubtn, #tour, #gameover, #online-end, #online-quick-bar, #online-pause, #tilthud';

export const look = { x: 400, y: 200 };

export function attachPointer(core: InputCore, st: Sticks): void {
  const { host, sides } = core;
  const inputs = sourceInputs(core, 'touch'), mouseInputs = sourceInputs(core, 'mouse'), tiltInputs = sourceInputs(core, 'tilt');
  const mouseSides = core.sources ? [mkSide(), mkSide()] : sides;
  const tiltSides = core.sources ? [mkSide(), mkSide()] : sides;
  function mouseJump(si: number, x: number, y: number): void {
    if (!mouseInputs[si].jump) mouseInputs[si].jumpPressed = true;
    mouseInputs[si].jump = true; st.jumpFx(x, y);
  }
  if (core.resetSource) {
    core.resetSource.mouse = () => { lockRightDown = false; for (const side of mouseSides) { side.extra.clear(); side.dragId = null; } };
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
      if (e.button === 2) { mouseSides[mp].extra.add(e.pointerId); mouseJump(mp, e.clientX, e.clientY); return; }   // Rechtsklick = Springen
      if (mouseLocked) { const rect = canvas.getBoundingClientRect(); mouseJump(mp, rect.left + rect.width / 2, rect.top + rect.height / 2); mouseSides[mp].extra.add('lock'); return; }   // gecaptured: jeder Klick = Sprung
      // Maus einfangen: Cursor verschwindet, Figur folgt der Mausbewegung, Klick = Sprung, Esc = freigeben
      try { const r = canvas.requestPointerLock(); if (r && (r as Promise<void>).catch) (r as Promise<void>).catch(() => {}); } catch (err) {}
      // Fallback (falls der Lock verweigert wird): linke Taste halten = Figur folgt dem Cursor
      mouseSides[mp].dragId = e.pointerId; mouseInputs[mp].dragX = (point.x - view.ox) / view.s;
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
  let mouseLocked = false, lockX = 200, lockRightDown = false;
  document.addEventListener('pointerlockchange', () => {
    mouseLocked = document.pointerLockElement === canvas;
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
    lockX = Math.max(BLOB_R_LOW, Math.min(W - BLOB_R_LOW, lockX + e.movementX / view.s));
    mouseInputs[mp].dragX = lockX;
  });
  addEventListener('mouseup', () => { if (mouseLocked) { const mp = Math.max(0, mp0()); mouseSides[mp].extra.delete('lock'); if (mouseSides[mp].extra.size === 0) mouseInputs[mp].jump = false; } });
  addEventListener('pointermove', e => {
    const point = clientToCanvas(canvas, e.clientX, e.clientY);
    look.x = (point.x - view.ox) / view.s; look.y = (point.y - view.oy) / view.s;
    for (let si = 0; si < 2; si++) {
      if (e.pointerId === sides[si].stickId) { e.preventDefault(); stickMove(si, e); }
      if (e.pointerId === mouseSides[si].dragId) {
        mouseInputs[si].dragX = (point.x - view.ox) / view.s;
        // Rechte Taste während gehaltener linker Taste: kommt als pointermove mit gesetztem Button-Bit
        const rightNow = (e.buttons & 2) !== 0;
        if (rightNow && !lockRightDown) { mouseSides[si].extra.add('r'); mouseJump(si, e.clientX, e.clientY); }
        if (!rightNow && lockRightDown) { mouseSides[si].extra.delete('r'); if (mouseSides[si].extra.size === 0) mouseInputs[si].jump = false; }
        lockRightDown = rightNow;
      }
    }
  }, { passive: false });
  function pointerEnd(e: PointerEvent): void {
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
        if (e.pointerId === side.dragId) { side.dragId = null; pair[si].dragX = null; }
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
