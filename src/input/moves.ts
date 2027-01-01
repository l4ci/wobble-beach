import { PAD_CROUCH } from '../config/moves';
import '../styles/moves.css';
import type { InputFrame } from '../sim/types';
import { usesKeys, usesSource, type KeySet } from './devices';
import { sourceInputs, type InputCore } from './types';
import type { MovesInput } from './moves-port';
import { newStickDown, stickDownStep, type StickDown } from './stick-down';

/** Ticks in which the second crouch press must follow the first to ask for a dive (0.3 s). */
export const TAP_TICKS = 18;
/** Sideways px of the stick that still count as straight down: a thumb is never exact, and a crouch must not creep. */
const MIDDLE = 18, STICK_HALF = 51;
/** S and arrow down crouch while they are the reaction menu's down keys: a player who bound them to something else keeps that. */
export const CROUCH_KEYS: Record<KeySet, string> = { wasd: 'KeyS', arrows: 'ArrowDown' };
/** Standard-mapping pad button X is a second jump button (hold A, spike with X). */
export const PAD_SPIKE = 2;
export const PAD_DOWN_ON = 0.78, PAD_DOWN_OFF = 0.55;
/** One more source crouches the side; only the first one is a press. */
function press(s: SideState, by: By): void { if (s.spent.has(by)) return; if (s.down.size === 0) s.hits++; s.down.add(by); }
function release(s: SideState, by: By): void { s.down.delete(by); s.spent.delete(by); }
/** What crouches a side at the moment; one entry per source, so letting go of one does not end the other. */
type By = 'wasd' | 'arrows' | 'pad' | 'button' | 'stick' | 'cross';
interface SideState { down: Set<By>; /** Sources held since before the reaction menu: they press again only after they were let go. */ spent: Set<By>; /** Presses since the last tick: a tap shorter than a frame still counts. */ hits: number; tap: number; push: boolean; stick: { id: number; oy: number; step: StickDown } | null; straight: boolean; padSpike: boolean }
const newSide = (): SideState => ({ down: new Set(), spent: new Set(), hits: 0, tap: 0, push: false, stick: null, straight: false, padSpike: false });

export const CROUCH_ICON = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 6v13m-7-6 7 7 7-7" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="20" cy="30" rx="15" ry="5.5" fill="#fff"/></svg>';

/**
 * Controls of crouch, spike and dive (#2982). Keyboard: S or arrow down, twice with a direction dives. Pad: B, D-pad down or the stick
 * down. Touch follows the jump setting: with the jump button there is a crouch button, with the stick alone its lower half does both.
 * It only adds to what the input layer already samples, and does nothing while the running match has no moves.
 */
export function attachMoves(core: InputCore, on: () => boolean): MovesInput {
  const { host, sources } = core;
  const sides: [SideState, SideState] = [newSide(), newSide()];
  const clear = (): void => { sides[0] = newSide(); sides[1] = newSide(); };
  const live = (): boolean => on() && !host.menuOpen();

  // ---------- Keyboard ----------
  const ownerOf = (set: KeySet): number => [0, 1].find(i => usesKeys(host.env, i, set)) ?? -1;
  /** One person at the keyboard or the mouse crouches with either key: a mouse has no key set, and no other hand needs it. */
  const croucher = (set: KeySet): number => {
    const alone = !host.env.twoHumans() && (['wasd', 'arrows', 'mouse'] as const).some(d => usesSource(host.env, 0, d));
    return alone ? 0 : ownerOf(set);
  };
  function keyOf(code: string): { set: KeySet; side: number; crouch: boolean; jump: boolean } | null {
    for (const set of ['wasd', 'arrows'] as const) {
      const b = host.bindings()[set], crouch = code === CROUCH_KEYS[set] && b.aimDown === code && ![b.left, b.right, b.jump, b.jump2].includes(code);
      const jump = code === b.jump || code === b.jump2, side = crouch ? croucher(set) : ownerOf(set);
      if ((crouch || jump) && side >= 0) return { set, side, crouch, jump };
    }
    return null;
  }
  addEventListener('keydown', e => {
    if (!live() || e.repeat || (e.target as Element | null)?.closest?.('input,select,textarea')) return;
    const k = keyOf(e.code); if (!k) return;
    e.preventDefault();
    if (k.crouch && !core.reactions?.[k.side as 0 | 1].held) press(sides[k.side]!, k.set);
    // The second jump key is a press of its own while the first is held (hold W, spike with Space).
    if (k.jump && sourceInputs(core, k.set)[k.side]!.jump) sourceInputs(core, k.set)[k.side]!.jumpPressed = true;
  });
  addEventListener('keyup', e => { const k = keyOf(e.code); if (k?.crouch) release(sides[k.side]!, k.set); });
  addEventListener('blur', clear);

  // ---------- Touch: the down arrow of the cross (#3247), or the lower half of the stick of two people ----------
  /** Follows what the cross holds. Only a press the cross counts (`crossDownStep`) can be the second one of a dive. */
  const counted = [0, 0];
  const crossDown = (): void => {
    core.sides.forEach((from, i) => {
      const s = sides[i]!;
      if (!from.down) { release(s, 'cross'); return; }
      if (from.downs !== counted[i] && !s.spent.has('cross')) { counted[i] = from.downs!; s.hits++; }
      if (!s.spent.has('cross')) s.down.add('cross');
    });
  };
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, crossDown);
  const stickMode = (): boolean => host.touchJump() === 'stick';
  addEventListener('pointerdown', e => {
    if (!live() || e.pointerType !== 'touch') return;
    // The clock of a push starts with the finger, not with its first move.
    const steers = core.sides.findIndex(s => s.stickId === e.pointerId);
    if (steers >= 0) {
      if (core.sides[steers]!.cross) crossDown();
      else sides[steers]!.stick = { id: e.pointerId, oy: core.sides[steers]!.oy, step: newStickDown(e.timeStamp) };
      return;
    }
    if ((e.target as Element | null)?.closest?.('.crouchbtn,button,dialog')) return;
    if (core.places?.hit(e.clientX, e.clientY) === null) return;   // free court does nothing (#3247)
    // One finger holds the jump: a second one beside it is the second press, the spike.
    const side = host.env.twoHumans() && e.clientX > innerWidth / 2 ? 1 : 0;
    if (sources.touch[side].jump) sources.touch[side].jumpPressed = true;
    if (!stickMode() || host.env.twoHumans()) return;
    const held = core.sides[0].stickId;
    // The stick is held and up jumps: a tap of a second finger is the spike.
    if (held !== null && held !== e.pointerId && usesSource(host.env, 0, 'touch')) sources.touch[0].jumpPressed = true;
  });
  addEventListener('pointermove', e => {
    if (!live() || !stickMode()) return;
    const i = core.sides.findIndex(s => s.stickId === e.pointerId); if (i < 0) return;
    const s = sides[i]!, from = core.sides[i]!;
    if (from.cross) { crossDown(); return; }
    if (s.stick?.id !== e.pointerId) s.stick = { id: e.pointerId, oy: from.oy, step: newStickDown(e.timeStamp) };
    const x = Math.max(-STICK_HALF, Math.min(STICK_HALF, e.clientX - from.ox)), y = e.clientY - from.oy;
    if (stickDownStep(s.stick.step, x, y, e.timeStamp)) { s.push = true; sources.touch[i]!.axis = Math.sign(x); }
    s.straight = s.stick.step.on && !s.push && Math.abs(x) < MIDDLE;
    if (s.stick.step.on) press(s, 'stick'); else release(s, 'stick');
    if (y > 0) core.knobs[i]!.style.top = `calc(50% + ${Math.min(STICK_HALF, y)}px)`;
  });

  // ---------- Touch: the button ----------
  let buttons: HTMLElement[] | null = null;
  const build = (): HTMLElement[] => [0, 1].map(i => {
    const el = document.createElement('div');
    el.className = 'crouchbtn'; el.id = i ? 'crouchbtn2' : 'crouchbtn'; el.innerHTML = CROUCH_ICON;
    const ids = new Set<number>();
    const set = (): void => { el.classList.toggle('pressed', ids.size > 0); if (ids.size) press(sides[i]!, 'button'); else release(sides[i]!, 'button'); };
    el.addEventListener('pointerdown', e => { e.preventDefault(); ids.add(e.pointerId); set(); });
    el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    const up = (e: PointerEvent): void => { if (ids.delete(e.pointerId)) set(); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    addEventListener('blur', () => { ids.clear(); set(); });
    document.body.appendChild(el);
    return el;
  });

  return {
    sample(frames) {
      if (!on()) return frames;
      return frames.map((frame, i): InputFrame => {
        const s = sides[i]!;
        // The reaction menu has the hand now, and its own aim down: the crouch ends and needs a new press.
        if (core.reactions?.[i as 0 | 1].held) { s.down.forEach(by => s.spent.add(by)); s.down.clear(); s.hits = s.tap = 0; s.push = false; return frame; }
        if (!core.sides[i]!.down) release(s, 'cross');
        if (core.sides[i]!.stickId === null && s.stick) { s.stick = null; s.straight = false; release(s, 'stick'); }
        const presses = s.hits, crouch = s.down.size > 0 || presses > 0; s.hits = 0;
        // A stick asks for its dive with the push into a corner; crouching twice with it is just that.
        const twice = (presses > 1 || (presses === 1 && s.tap > 0)) && !s.down.has('stick');
        s.tap = twice ? 0 : presses > 0 ? TAP_TICKS : Math.max(0, s.tap - 1);
        const dive = twice || s.push; s.push = false;
        if (!crouch && !dive) return frame;
        return Object.freeze({ ...frame, ...(s.straight ? { axis: 0 } : {}), ...(crouch ? { crouch: true } : {}), ...(dive ? { dive: true } : {}) });
      }) as [InputFrame, InputFrame];
    },
    pad(side, pad) {
      const s = sides[side]!, b = host.bindings().pad, inp = sources.gamepad[side]!;
      const used = [b.jump, b.jump2, b.trigger, b.left, b.right];
      const free = (n: number): boolean => !used.includes(n) && !!pad.buttons[n]?.pressed;
      if (!on()) { s.padSpike = free(PAD_SPIKE); return; }
      const spike = free(PAD_SPIKE);
      if (spike && !s.padSpike) inp.jumpPressed = true;
      if (spike) inp.jump = true;
      s.padSpike = spike;
      if (PAD_CROUCH.some(free) || (pad.axes[1] ?? 0) > (s.down.has('pad') || s.spent.has('pad') ? PAD_DOWN_OFF : PAD_DOWN_ON)) press(s, 'pad'); else release(s, 'pad');
    },
    sync(visible) {
      const show = visible && on();
      // The cross shows its down arrow wherever crouch is allowed, as the crouch button shows (#3247).
      document.documentElement.classList.toggle('crouch-move', show);
      if (!show && !buttons) return;
      buttons ??= build();
      if (!show) clear();
      const two = host.env.twoHumans();
      let any = false;
      buttons.forEach((el, i) => {
        // Tilt has no stick and jumps with every tap, so it keeps the button in both layouts.
        const mine = show && (i === 0 || two) && (usesSource(host.env, i, 'tilt') || (usesSource(host.env, i, 'touch') && !stickMode()));
        el.classList.toggle('show', mine); el.classList.toggle('left', two && i === 0); el.classList.toggle('two', two);
        if (!mine) release(sides[i]!, 'button');
        any ||= mine;
      });
      document.documentElement.classList.toggle('crouch-button', any);
    },
  };
}
