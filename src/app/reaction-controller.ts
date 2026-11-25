import { REACTION_IDS } from '../config/reactions';
import { aimToSlot } from '../game/reactions';
import { localSide, reactionsAvailable, sendLocalReaction } from '../game/reaction-actions';
import type { AppState } from '../game/state';
import { cancelReaction, openReaction, releaseReaction, type ReactionIntents } from '../input/types';
import { requestReactionBubbles } from '../render/reaction-bubble';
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
  /** Two local humans share the screen (left half player 1, right half player 2): the button keeps the centre line and the picker opens around the own wobble. */
  twoHumans(): boolean;
  /** Client-pixel centre of the wheel for a match side (keyboard, mouse and gamepad: around the blob). */
  anchor(side: 0 | 1): { x: number; y: number };
  now(): number;
  /** A local reaction was accepted (not blocked by the cooldown or the match state). */
  onSent?(): void;
}

type Point = { pointerId: number; clientX: number; clientY: number };

/**
 * Turns the input layer's reaction intents into wheel state and sends. Owns the touch button flow: the picker opens at
 * the button; tap a reaction, or press the button, slide onto a reaction and let go, to send; tap outside to cancel.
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
  // A press opens at once, so the same finger can slide on. A click from a pointer (detail ≥ 1) was that press; a click
  // without one (detail 0: keyboard, screen reader) toggles on its own.
  d.button.addEventListener('pointerdown', e => toggle(e.pointerId));
  d.button.addEventListener('click', e => { if (e.detail === 0) toggle(null); });
  const locked = (i: number): boolean => d.app.session.reactions.lockedFor(localSide(d.app, i), d.now()) > 0;
  const dragged = (e: Point): { i: number; slot: number | null } | null =>
    drag && e.pointerId === drag.pointerId && touch[drag.i] ? { i: drag.i, slot: d.wheels[drag.i].slotAt(e.clientX, e.clientY) } : null;
  addEventListener('pointermove', e => { const g = dragged(e); if (g) d.intents[g.i].pick = g.slot; });
  addEventListener('pointerup', e => {
    const g = dragged(e);
    if (!g) return;
    drag = null;
    // In the cooldown a release on a reaction does what a tap on it does: nothing; the picker keeps showing the wait.
    if (g.slot !== null && locked(g.i)) { d.intents[g.i].pick = null; return; }
    if (g.slot !== null) { pick(g.i, g.slot); return; }
    const r = d.button.getBoundingClientRect();
    // Let go on the button: a tap, the picker stays open for a second tap. Anywhere else: the slide was abandoned.
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) d.intents[g.i].pick = null;
    else cancelReaction(d.intents[g.i]);
  });
  addEventListener('pointercancel', e => { const g = dragged(e); if (g) { drag = null; d.intents[g.i].pick = null; } });
  // A tap outside the wheel and the button cancels a touch-opened menu.
  addEventListener('pointerdown', e => {
    const tg = e.target as HTMLElement | null;
    if (tg?.closest?.('.reaction-wheel, #react-btn')) return;
    for (let i = 0; i < 2; i++) if (touch[i]) cancelReaction(d.intents[i]);
  }, true);
  const close = (i: number): void => { open[i] = false; touch[i] = false; if (drag?.i === i) drag = null; d.wheels[i].render({ open: false, slot: null, waitMs: 0, x: 0, y: 0, touch: false, grid: false }); };
  return {
    pick,
    update() {
      const available = reactionsAvailable(d.app), online = d.app.session.mode === 'online', now = d.now();
      const ts = d.touchSide(), two = d.twoHumans();
      d.button.hidden = !(available && ts >= 0);
      d.button.classList.toggle('two', two);
      for (let i = 0; i < 2; i++) {
        const r = d.intents[i];
        if (!available || (online && i > 0)) { if (open[i]) close(i); if (r.held) cancelReaction(r); r.released = false; continue; }
        const side = localSide(d.app, i);
        if (r.held) {
          // The open wheel offers all six: decode their drawings now, so the bubble of the pick is ready on release (#1460).
          if (!open[i]) requestReactionBubbles(REACTION_IDS);
          open[i] = true;
          const grid = touch[i] && !two;
          const { x, y } = grid ? centreOf(d.button) : d.anchor(side);
          d.wheels[i].render({ open: true, slot: r.pick ?? aimToSlot(r.aim.x, r.aim.y), waitMs: d.app.session.reactions.lockedFor(side, now), x, y, touch: touch[i], grid });
        } else if (open[i] || r.released) {
          const slot = r.pick ?? aimToSlot(r.aim.x, r.aim.y);
          close(i); r.aim.x = 0; r.aim.y = 0; r.pick = null; r.released = false;
          if (slot !== null && sendLocalReaction(d.app, i, REACTION_IDS[slot], now)) d.onSent?.();
        }
      }
    },
  };
}
