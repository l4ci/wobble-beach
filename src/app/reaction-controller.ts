import { REACTIONS } from '../config/reactions';
import { aimToSlot } from '../game/reactions';
import { localSide, reactionsAvailable, sendLocalReaction } from '../game/reaction-actions';
import type { AppState } from '../game/state';
import { cancelReaction, openReaction, releaseReaction, type ReactionIntents } from '../input/types';
import { centreOf, type ReactionWheel } from '../ui/components/reaction-wheel';

export interface ReactionControllerDeps {
  app: AppState;
  intents: ReactionIntents;
  /** Wheel per local player. */
  wheels: readonly [ReactionWheel, ReactionWheel];
  /** The small touch button; a touch-opened picker opens around it. */
  button: HTMLElement;
  /** Local player the touch button belongs to, or -1 without touch or tilt control. */
  touchSide(): number;
  /** Client-pixel centre of the wheel for a match side (keyboard, mouse and gamepad: around the blob). */
  anchor(side: 0 | 1): { x: number; y: number };
  now(): number;
  /** A local reaction was accepted (not blocked by the cooldown or the match state). */
  onSent?(): void;
}

type Point = { pointerId: number; clientX: number; clientY: number };

/**
 * Turns the input layer's reaction intents into wheel state and sends. Owns the touch button flow: the picker opens at
 * the button; tap an emoji, or press the button, slide onto an emoji and let go, to send; tap outside to cancel.
 * Runs once per frame; the sim never sees any of it.
 */
export function createReactionController(d: ReactionControllerDeps): { update(): void; pick(i: number, slot: number): void } {
  const open = [false, false], touch = [false, false];
  /** The press that opened a touch picker, while the finger is still down. */
  let drag: { pointerId: number; i: number } | null = null;
  const pick = (i: number, slot: number): void => { if (touch[i]) { d.intents[i].pick = slot; releaseReaction(d.intents[i]); } };
  const toggle = (pointerId: number | null): void => {
    const i = d.touchSide();
    if (i < 0 || !reactionsAvailable(d.app)) return;
    if (touch[i]) { cancelReaction(d.intents[i]); drag = null; return; }
    openReaction(d.intents[i]); touch[i] = true; drag = pointerId === null ? null : { pointerId, i };
  };
  // A press opens at once, so the same finger can slide on; a click without a press (keyboard, screen reader) still toggles.
  let pressed = false;
  d.button.addEventListener('pointerdown', e => { pressed = true; toggle(e.pointerId); });
  d.button.addEventListener('click', () => { if (pressed) pressed = false; else toggle(null); });
  const dragged = (e: Point): { i: number; slot: number | null } | null =>
    drag && e.pointerId === drag.pointerId && touch[drag.i] ? { i: drag.i, slot: d.wheels[drag.i].slotAt(e.clientX, e.clientY) } : null;
  addEventListener('pointermove', e => { const g = dragged(e); if (g) d.intents[g.i].pick = g.slot; });
  addEventListener('pointerup', e => {
    const g = dragged(e);
    if (!g) return;
    drag = null;
    if (g.slot !== null) { pick(g.i, g.slot); return; }
    const r = d.button.getBoundingClientRect();
    // Let go on the button: a tap, the picker stays open for a second tap. Anywhere else: the slide was abandoned.
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) d.intents[g.i].pick = null;
    else cancelReaction(d.intents[g.i]);
  });
  addEventListener('pointercancel', e => { if (dragged(e)) drag = null; });
  // A tap outside the wheel and the button cancels a touch-opened menu.
  addEventListener('pointerdown', e => {
    const tg = e.target as HTMLElement | null;
    if (tg?.closest?.('.reaction-wheel, #react-btn')) return;
    for (let i = 0; i < 2; i++) if (touch[i]) cancelReaction(d.intents[i]);
  }, true);
  const close = (i: number): void => { open[i] = false; touch[i] = false; if (drag?.i === i) drag = null; d.wheels[i].render({ open: false, slot: null, waitMs: 0, x: 0, y: 0, touch: false }); };
  return {
    pick,
    update() {
      const available = reactionsAvailable(d.app), online = d.app.session.mode === 'online', now = d.now();
      const ts = d.touchSide();
      d.button.hidden = !(available && ts >= 0);
      for (let i = 0; i < 2; i++) {
        const r = d.intents[i];
        if (!available || (online && i > 0)) { if (open[i]) close(i); if (r.held) cancelReaction(r); r.released = false; continue; }
        const side = localSide(d.app, i);
        if (r.held) {
          open[i] = true;
          const { x, y } = touch[i] ? centreOf(d.button) : d.anchor(side);
          d.wheels[i].render({ open: true, slot: r.pick ?? aimToSlot(r.aim.x, r.aim.y), waitMs: d.app.session.reactions.lockedFor(side, now), x, y, touch: touch[i] });
        } else if (open[i] || r.released) {
          const slot = r.pick ?? aimToSlot(r.aim.x, r.aim.y);
          close(i); r.aim.x = 0; r.aim.y = 0; r.pick = null; r.released = false;
          if (slot !== null && sendLocalReaction(d.app, i, REACTIONS[slot].id, now)) d.onSent?.();
        }
      }
    },
  };
}
