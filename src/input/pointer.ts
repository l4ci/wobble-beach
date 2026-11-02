import { BLOB_R_LOW, W } from '../config/constants';
import { view } from '../render/view';
import { beep } from '../audio/context';
import { mousePlayer, pointerControlled, tiltTapSide, usesTouch } from './devices';
import type { Sticks } from './stick';
import type { InputCore } from './types';

/** Overlays and menus the page handles itself: no gameplay pointer input, no touch-default suppression. */
const UI_AREAS = '#menu, #menubtn, #tour, #gameover, #online-end, #tilthud';

export const look = { x: 400, y: 200 };

export function attachPointer(core: InputCore, st: Sticks): void {
  const { host, inputs, sides } = core;
  const { canvas } = host;
  const { stickMove, beginStick, stickRelease, pressJump, jumpFx } = st;
  const twoHumans = () => host.env.twoHumans();
  const mp0 = () => mousePlayer(host.env);

  canvas.addEventListener('pointerdown', () => { beep(0.001, 0.01); });   // Audio-Unlock

  addEventListener('pointerdown', e => {
    const tg = e.target as HTMLElement;
    if (tg.closest(UI_AREAS) || host.menuOpen()) {
      // Freies Menü: Klick auf die Szene (nicht auf ein Bedienelement) löst die kleinen Effekte aus
      if (e.button !== 2 && host.tourHidden() && !tg.closest('button, input, select, .cardwrap, .modebtn, .slot, .chip, .pfchip, .setup .row')) host.sceneFxAt(e.clientX, e.clientY, true);
      return;
    }
    e.preventDefault();
    document.getElementById('help')!.style.opacity = '0';
    if (e.button !== 2) { host.sceneClick(e.clientX, e.clientY); host.sceneFxAt(e.clientX, e.clientY, host.phase() === 'over' || host.phase() === 'tourney' || host.mode() === 'bots' || !pointerControlled(host.env)); }
    const leftHalf = e.clientX < innerWidth / 2;
    if (e.pointerType === 'mouse') {
      const mp = mp0(); if (mp < 0) return;   // kein Spieler auf Maus
      if (e.button === 2) { sides[mp].extra.add(e.pointerId); pressJump(mp, e.clientX, e.clientY); return; }   // Rechtsklick = Springen
      if (mouseLocked) { pressJump(mp, innerWidth / 2, innerHeight / 2); sides[mp].extra.add('lock'); return; }   // gecaptured: jeder Klick = Sprung
      // Maus einfangen: Cursor verschwindet, Figur folgt der Mausbewegung, Klick = Sprung, Esc = freigeben
      try { const r = canvas.requestPointerLock(); if (r && (r as Promise<void>).catch) (r as Promise<void>).catch(() => {}); } catch (err) {}
      // Fallback (falls der Lock verweigert wird): linke Taste halten = Figur folgt dem Cursor
      sides[mp].dragId = e.pointerId; inputs[mp].dragX = (e.clientX - view.ox) / view.s;
      return;
    }
    // Neigung (#132): kein Stick, jeder Tipp auf die eigene Feldhälfte springt (Turnier: nur die Tilt-Seite; lokaler Coop kennt kein 'tilt')
    const tiltSide = tiltTapSide(host.env, leftHalf);
    if (e.pointerType !== 'mouse' && tiltSide >= 0) { sides[tiltSide].extra.add(e.pointerId); pressJump(tiltSide, e.clientX, e.clientY); return; }
    if (e.pointerType !== 'mouse' && !usesTouch(host.env, twoHumans() ? (leftHalf ? 0 : 1) : 0)) return;
    if (!twoHumans()) {
      if (leftHalf) { if (sides[0].stickId !== null) return; beginStick(0, e); }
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
      lockX = host.blobX(mp); inputs[mp].dragX = lockX;
      for (const sd of sides) { sd.dragId = null; }
      document.getElementById('help')!.style.opacity = '';
      document.getElementById('helpkb')!.textContent = 'Maus gecaptured: bewegen = laufen, Klick = springen · Esc gibt die Maus frei';
    } else {
      for (let i = 0; i < 2; i++) { inputs[i].dragX = null; sides[i].extra.delete('lock'); if (sides[i].extra.size === 0) inputs[i].jump = false; }
      if (!host.menuOpen() && ['countdown', 'serve', 'play', 'point', 'setend'].includes(host.phase())) host.pauseGame();
    }
  });
  addEventListener('mousemove', e => {
    if (!mouseLocked) return;
    const mp = Math.max(0, mp0());
    lockX = Math.max(BLOB_R_LOW, Math.min(W - BLOB_R_LOW, lockX + e.movementX / view.s));
    inputs[mp].dragX = lockX;
  });
  addEventListener('mouseup', () => { if (mouseLocked) { const mp = Math.max(0, mp0()); sides[mp].extra.delete('lock'); if (sides[mp].extra.size === 0) inputs[mp].jump = false; } });
  addEventListener('pointermove', e => {
    look.x = (e.clientX - view.ox) / view.s; look.y = (e.clientY - view.oy) / view.s;
    for (let si = 0; si < 2; si++) {
      if (e.pointerId === sides[si].stickId) { e.preventDefault(); stickMove(si, e); }
      if (e.pointerId === sides[si].dragId) {
        inputs[si].dragX = (e.clientX - view.ox) / view.s;
        // Rechte Taste während gehaltener linker Taste: kommt als pointermove mit gesetztem Button-Bit
        const rightNow = (e.buttons & 2) !== 0;
        if (rightNow && !lockRightDown) { sides[si].extra.add('r'); pressJump(si, e.clientX, e.clientY); }
        if (!rightNow && lockRightDown) { sides[si].extra.delete('r'); if (sides[si].extra.size === 0) inputs[si].jump = false; }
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
      if (sd.extra.delete(e.pointerId) && sd.extra.size === 0) inputs[si].jump = false;
      if (e.pointerId === sd.dragId) { sd.dragId = null; inputs[si].dragX = null; }
    }
  }
  addEventListener('pointerup', pointerEnd);
  addEventListener('pointercancel', pointerEnd);
  addEventListener('blur', e => {
    if (e.target === window) host.autoPause();   // blur von INPUT-Feldern bubbelt nicht, trotzdem nur window zählen
    for (let si = 0; si < 2; si++) { stickRelease(si); sides[si].extra.clear(); sides[si].dragId = null; inputs[si].dragX = null; inputs[si].jump = false; }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) host.autoPause(); });

  // Doppeltippen soll nichts markieren oder zoomen
  addEventListener('dblclick', e => e.preventDefault(), { passive: false });
  addEventListener('selectstart', e => e.preventDefault());
  addEventListener('touchstart', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); }, { passive: false });
  addEventListener('touchend', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); }, { passive: false });
  addEventListener('gesturestart', e => e.preventDefault());
  addEventListener('contextmenu', e => { if (!(e.target as HTMLElement).closest(UI_AREAS)) e.preventDefault(); });
}
