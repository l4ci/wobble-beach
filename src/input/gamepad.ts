import { buttonAim } from './button-aim';
import { usesSource } from './devices';
import { cancelReaction, openReaction, releaseReaction, sourceInputs, type InputHost, type MenuAction, type ReactionIntents, type SourceInputs } from './types';
import { isMatchLive, isMatchRunning } from '../sim/phase-class';
import { DEFAULT_BINDINGS } from '../config/bindings';
import type { PadFallbackFacts, PadLossState } from '../profile/player-slots';

export type PadList = () => ArrayLike<Gamepad | null>;
export interface PadAdapter {
  /** Once per frame/tick: update connections and set the inputs of the pad sides. */
  poll(): void;
  /** Is side `side` currently steered by a gamepad? */
  has(side: number): boolean;
  /**
   * Rebinding (#838): waits until every button of every live standard pad is up, then reports the first fresh press
   * once: B (1) cancels, any other index goes to `onButton`. Losing the last standard pad cancels. While active, no
   * menu action, pause or play input. The returned function ends capture silently.
   */
  capture(onButton: (index: number) => void, onCancel: () => void): () => void;
  /**
   * Side claim (#2571): like `capture`, but every live pad counts (also non-standard ones) and `onPad` names the pad
   * that pressed. B (1) cancels. Presses count only while two pads are live. The returned function ends it silently,
   * and so does the first poll where `live` is false (the claiming screen left).
   */
  claim(onPad: (pad: PadInfo) => void, onCancel: () => void, live?: () => boolean): () => void;
  /**
   * Match start (#2572): which side's saved pad is not connected, and the connected pads no present side owns. Null
   * when the session claim holds, no saved claim exists, or no saved pad is missing. Reads, never changes, the claim.
   */
  fallback(): PadFallbackFacts | null;
  /**
   * Local two-player match (#2573): per side, what became of the pad it lost. Null: no loss (or the match went on).
   * missing: no pad of that model is back. back: a pad of that model took the side again. unsure: pads of that model
   * are connected but the adapter cannot tell which one belongs to this side, so none got it. A loss ends with the pause.
   */
  lost(): readonly [PadLossState | null, PadLossState | null];
  /** Session claim: pad `index` steers `side`, the other live pad the other side, until a new claim. */
  assign(side: 0 | 1, index: number): void;
  state(): PadState;
}
export interface PadInfo { index: number; id: string }
/**
 * connected: any live pad; standard: any live pad with the standard mapping. claimNeeded: a local two-player match
 * with both humans on pads and two live pads, but no live session claim and no usable saved claim. sides: the model
 * name of the pad that steers each side (null: none).
 */
export interface PadState { connected: boolean; standard: boolean; claimNeeded: boolean; sides: [string | null, string | null] }

const DEAD = 0.15;              // dead zone of the left axis (as on the touch stick)
const FULL = 0.7;               // full deflection from here on
const BTN_BACK = 1;
const BTN_LEFT = 14, BTN_RIGHT = 15, BTN_UP = 12, BTN_DOWN = 13;   // D-Pad
/** Menu navigation stays fixed; play reads the rebindable table (standard pads) or the defaults (other pads). */
const MENU_BUTTONS = [[9, 'pause'], [BTN_BACK, 'back'], [0, 'confirm'], [BTN_LEFT, 'left'], [BTN_RIGHT, 'right'], [BTN_UP, 'up'], [BTN_DOWN, 'down']] as const;
const REPEAT_DELAY = 350, REPEAT_INTERVAL = 100;
type MenuHeld = { held: Set<MenuAction>; repeat: Map<MenuAction, number> };
/** `claim`: a side claim, open to every live pad and only with two of them. */
interface Capture { onPress(pad: Gamepad, index: number): void; onCancel(): void; armed: boolean; ready: Set<number>; claim: boolean; live?: () => boolean }
const anyDown = (p: Gamepad): boolean => Array.prototype.some.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed);

/** The one deflection curve of a stick axis (-1 to 1), for the gamepad and the touch stick: dead zone, then linear up to full. */
export function stickAxis(x: number): number {
  const a = Math.abs(x);
  return a < DEAD ? 0 : Math.sign(x) * Math.min(1, (a - DEAD) / (FULL - DEAD));
}

// New assignments use connection order. With two humans, surviving physical owners stay on their side.
export function createGamepad(
  core: { host: InputHost; sources: SourceInputs; reactions?: ReactionIntents },
  getPads: PadList,
  onActive: (active: boolean) => void = () => {},
  onLost: () => void = () => {},
  steered: (side: number, pad: Gamepad) => void = () => {},
): PadAdapter {
  const { host } = core;
  const inputs = sourceInputs(core, 'gamepad');
  let order: number[] = [];                               // pad indices, oldest connection first
  let owner: [number | null, number | null] = [null, null];   // pad index per side
  let active = false;
  const menuHeld = new Map<number, MenuHeld>();
  /** Buttons held per pad at the last poll, for `host.padPress`. */
  const buttonsHeld = new Map<number, boolean[]>();
  /** Buttons per pad that were down while a menu or a capture owned the pads: none jumps until it was up once (#2711). */
  let spent = new Map<number, boolean[]>();
  /** Sides whose menu this pad holds open. */
  const padHeld = [false, false];
  let capture: Capture | null = null;
  /** Session claim (#2571): pad index per side. It steers while both pads are live. */
  let claimed: [number | null, number | null] = [null, null];
  /** Pads lost in a local match (#2573): per side the model name of the pad that dropped, and what became of it. */
  const lost: [{ id: string; state: PadLossState } | null, { id: string; state: PadLossState } | null] = [null, null];
  const modelOf = new Map<number, string>();              // model name per pad index seen, to name a pad that just dropped
  let lostAt = 0, polls = 0, lostKey = '-,-';
  function livePads(): Map<number, Gamepad> {
    const list = getPads(), live = new Map<number, Gamepad>();
    for (let k = 0; k < list.length; k++) { const p = list[k]; if (p) live.set(p.index, p); }
    return live;
  }
  /** One capture step. The press that opened capture is ignored: nothing counts until all buttons were up once. */
  function pollCapture(c: Capture, live: Map<number, Gamepad>): void {
    if (c.live && !c.live()) { capture = null; return; }
    const pads = c.claim ? [...live.values()] : [...live.values()].filter(p => p.mapping === 'standard');
    for (const ix of c.ready) if (!pads.some(p => p.index === ix)) c.ready.delete(ix);
    if (pads.length === 0 && !c.claim) { capture = null; c.onCancel(); return; }
    if (!c.armed) {
      if (pads.some(anyDown)) return;
      c.armed = true;
    }
    // A claim needs a second pad for the other side: until then a press counts for nothing, and a held one waits for its release.
    if (c.claim && pads.length < 2) { for (const p of pads) if (anyDown(p)) c.ready.delete(p.index); return; }
    for (const p of pads) {
      // A pad seen with a button down (it connected during capture) counts only after all its buttons were up.
      if (!c.ready.has(p.index)) { if (!anyDown(p)) c.ready.add(p.index); continue; }
      const ix = Array.prototype.findIndex.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed);
      if (ix < 0) continue;
      capture = null;   // readMenu already saw this press as held: it is no menu edge on the next poll
      if (ix === BTN_BACK) c.onCancel(); else c.onPress(p, ix);
      return;
    }
  }
  /** True when any button of any live pad went down since the last poll. A pad first seen with a button down counts: browsers reveal a pad on a press. */
  function freshPress(live: Map<number, Gamepad>): boolean {
    let fresh = false;
    for (const ix of buttonsHeld.keys()) if (!live.has(ix)) buttonsHeld.delete(ix);
    for (const p of live.values()) {
      const now = Array.prototype.map.call(p.buttons, (b: GamepadButton | null) => !!b?.pressed) as boolean[], before = buttonsHeld.get(p.index);
      if (now.some((down, i) => down && !before?.[i])) fresh = true;
      buttonsHeld.set(p.index, now);
    }
    return fresh;
  }
  /**
   * The two pads a claim pins to the sides, or null when no claim holds. The session claim needs both of its pads live.
   * The saved claim needs two different model names, each on exactly one live pad.
   */
  function pinned(live: Map<number, Gamepad>): [number, number] | null {
    const [a, b] = claimed;
    if (a !== null && b !== null && live.has(a) && live.has(b)) return [a, b];
    const [left, right] = savedPins(live);
    return left !== null && right !== null ? [left, right] : null;
  }
  /** The saved claim as a stored pair of two model names, or null. */
  function savedIds(): [string, string] | null {
    const saved = host.padClaims?.();
    return saved && saved[0] !== saved[1] ? [saved[0], saved[1]] : null;
  }
  /** Per side the one live pad of its saved model name; null where that model is absent or twice connected (#2572: a side may stay unpinned). */
  function savedPins(live: Map<number, Gamepad>): [number | null, number | null] {
    const ids = savedIds();
    if (!ids) return [null, null];
    const one = (id: string): number | null => { const m = [...live.values()].filter(p => p.id === id); return m.length === 1 ? m[0].index : null; };
    return [one(ids[0]), one(ids[1])];
  }
  /** Sides steered by a pad in the assignment (overlay off): two entries when both humans play on pads. */
  function padSides(): number[] { return [0, 1].filter(i => usesSource({ ...host.env, pad: undefined }, i, 'gamepad')); }
  function dropMenu(i: number, cancel: boolean): void {
    if (!padHeld[i]) return;
    padHeld[i] = false;
    if (cancel) cancelReaction(core.reactions![i]); else releaseReaction(core.reactions![i]);
  }

  function release(i: number): void { dropMenu(i, true); inputs[i].axis = 0; inputs[i].jump = false; inputs[i].jumpPressed = false; }
  /** A menu or a capture owns this poll: neutral input, and every button that is down is spent. */
  function releaseAll(): void { release(0); release(1); spent = new Map(buttonsHeld); }

  function readMenu(live: Map<number, Gamepad>, menuOpen: boolean): MenuAction | undefined {
    const now = performance.now();
    let action: MenuAction | undefined;
    for (const ix of menuHeld.keys()) if (!live.has(ix)) menuHeld.delete(ix);
    // Observe every physical pad, including pads not selected for play. Save all holds
    // before dispatch: opening pause must not turn a held jump into a menu confirm.
    for (const p of live.values()) {
      if (p.mapping !== 'standard') { menuHeld.delete(p.index); continue; }
      const held = new Set<MenuAction>();
      for (const [button, name] of MENU_BUTTONS) if (p.buttons[button]?.pressed) held.add(name);
      if (!held.has('left') && !held.has('right')) {
        const x = stickAxis(p.axes[0] ?? 0); if (x) held.add(x < 0 ? 'left' : 'right');
      }
      if (!held.has('up') && !held.has('down')) {
        const y = stickAxis(p.axes[1] ?? 0); if (y) held.add(y < 0 ? 'up' : 'down');
      }
      const previous = menuHeld.get(p.index);
      const repeat = new Map<MenuAction, number>();
      for (const name of held) {
        const edge = !previous?.held.has(name);
        const direction = name !== 'confirm' && name !== 'back' && name !== 'pause';
        const due = previous?.repeat.get(name);
        if (menuOpen && direction) {
          if (edge) repeat.set(name, now + REPEAT_DELAY);
          else if (due !== undefined) repeat.set(name, now >= due ? now + REPEAT_INTERVAL : due);
        }
        if ((menuOpen || name === 'pause') && (edge || (menuOpen && due !== undefined && now >= due))
          && !(menuOpen && edge && name === 'confirm' && host.padJump?.(p.index + 1))) action ??= name;
      }
      menuHeld.set(p.index, { held, repeat });
    }
    return action;
  }

  function poll(): void {
    const live = livePads();
    const menuOpen = host.menuOpen(), board = !menuOpen && (host.resultBoard?.() ?? false);
    const action = readMenu(live, menuOpen || board);
    if (freshPress(live)) host.padPress?.();
    const gone = order.filter(ix => !live.has(ix));
    order = order.filter(ix => live.has(ix));
    for (const ix of live.keys()) if (!order.includes(ix)) order.push(ix);

    const humans = padSides();
    for (const p of live.values()) modelOf.set(p.index, p.id);
    polls++;
    const two = host.env.twoHumans() && humans.length === 2, local = two && host.mode() !== 'online';
    // A pad that was a side's owner drops in a live local match: the side waits for that model until the match goes on (#2573).
    // The session claim names pad indices, which a browser may give to another model: it drops for that side.
    if (local) for (const side of humans) if (owner[side] !== null && gone.includes(owner[side]!) && isMatchLive(host.phase())) {
      lost[side] = { id: modelOf.get(owner[side]!) ?? '', state: 'missing' }; claimed[side] = null; lostAt = polls;
    }
    if (!isMatchLive(host.phase()) || (isMatchRunning(host.phase()) && polls > lostAt)) { lost[0] = null; lost[1] = null; }
    const holding = lost[0] !== null || lost[1] !== null;
    const pin = two && !holding ? pinned(live) : null;
    // Without a full claim, a side whose saved pad is connected keeps it; the other side takes a pad no side owns (#2572).
    // While a loss holds, only surviving owners and the restore below assign: a saved claim must not move the surviving pad.
    const next: [number | null, number | null] = pin ?? (two && !holding ? savedPins(live) : [null, null]);
    if (!pin && host.env.twoHumans()) {
      for (const side of humans) if (next[side] === null && owner[side] !== null && live.has(owner[side]!) && !next.includes(owner[side])) next[side] = owner[side];
    }
    if (holding) restoreLost(live, next);
    for (const side of humans) if (next[side] === null && !lost[side]) next[side] = order.find(ix => !next.includes(ix)) ?? null;

    let lostPad = false;
    for (let i = 0; i < 2; i++) {
      if (owner[i] !== null && next[i] !== owner[i]) release(i);
      if (owner[i] !== null && gone.includes(owner[i]!)) lostPad = true;
    }
    owner = next;
    if (lost.every(l => l === null || l.state === 'back') && next[0] !== null && next[1] !== null && holding) claimed = [next[0], next[1]];
    const key = lost.map(l => l?.state ?? '-').join();
    if (key !== lostKey) { lostKey = key; onLost(); }
    const capturing = capture !== null;
    if (capture) pollCapture(capture, live);
    if (capturing) { releaseAll(); setActive(); return; }   // capture owns this poll, also the one it ends in
    if (lostPad && !host.menuOpen() && isMatchRunning(host.phase())) host.pauseGame();

    let paused = false;
    if (menuOpen) { if (action && host.menuOpen()) host.menuAction?.(action); }
    else if (board) { if (action && action !== 'pause' && action !== 'back') host.resultBoard!(action); }
    else if (action === 'pause' && !host.menuOpen() && isMatchRunning(host.phase())) { (host.padPause ?? host.pauseGame)(); paused = true; }
    // The menu owns this entire poll, even when its action starts/resumes play.
    if (menuOpen || host.menuOpen() || paused || board && action === 'confirm') releaseAll();
    else {
      for (const [ix, down] of spent) spent.set(ix, down.map((d, b) => d && !!buttonsHeld.get(ix)?.[b]));
      for (let i = 0; i < 2; i++) {
        const ix = owner[i]; if (ix === null) continue;
        const p = live.get(ix)!, inp = inputs[i];
        const b = p.mapping === 'standard' ? host.bindings().pad : DEFAULT_BINDINGS.pad;   // other pads: fixed indices
        const pressed = (btn: number | null) => btn !== null && !!p.buttons[btn]?.pressed;
        const react = core.reactions?.[i];
        if (react && (host.reactionsOn?.() ?? true) && pressed(b.trigger)) {
          // Menu open: stick or D-pad aim, the wobble gets neutral input.
          if (!padHeld[i]) { padHeld[i] = true; openReaction(react); }
          const dpad = { up: pressed(b.aimUp), down: pressed(b.aimDown), left: pressed(b.aimLeft), right: pressed(b.aimRight) };
          const aim = dpad.up !== dpad.down || dpad.left !== dpad.right ? buttonAim(dpad) : { x: p.axes[0] ?? 0, y: p.axes[1] ?? 0 };
          react.aim.x = aim.x; react.aim.y = aim.y;
          inp.axis = 0; inp.jump = false; inp.jumpPressed = false;
          continue;
        }
        dropMenu(i, false);
        const dpad = (pressed(b.right) ? 1 : 0) - (pressed(b.left) ? 1 : 0);
        inp.axis = dpad !== 0 ? dpad : stickAxis(p.axes[0] ?? 0);
        const jumps = (btn: number | null) => btn !== null && pressed(btn) && !spent.get(ix)?.[btn];
        const jump = jumps(b.jump) || jumps(b.jump2);
        if (jump && !inp.jump) inp.jumpPressed = true;
        inp.jump = jump;
        steered(i, p);
      }
    }
    setActive();
  }
  /**
   * #2573: gives a lost side the one connected pad of its model that no side has. It never guesses: with two such pads,
   * or when both sides lost the same model, no side gets a pad (`unsure`). Distinct models restore in any order.
   */
  function restoreLost(live: Map<number, Gamepad>, next: [number | null, number | null]): void {
    for (const side of [0, 1] as const) {
      const l = lost[side];
      if (!l || l.state === 'back' && next[side] !== null) continue;
      const other = lost[1 - side], twin = other !== null && other.state !== 'back' && other.id === l.id;
      const candidates = [...live.values()].filter(p => p.id === l.id && !next.includes(p.index));
      if (candidates.length === 1 && !twin) { next[side] = candidates[0].index; l.state = 'back'; }
      else l.state = candidates.length > 0 ? 'unsure' : 'missing';
    }
  }
  function startCapture(c: Capture): () => void {
    capture = c;
    return () => { if (capture === c) capture = null; };
  }
  function setActive(): void {
    const now = owner[0] !== null || owner[1] !== null;
    if (now !== active) { active = now; onActive(now); }
  }
  return {
    poll,
    has: side => owner[side] !== null,
    capture(onButton, onCancel) { return startCapture({ onPress: (_p, ix) => onButton(ix), onCancel, armed: false, ready: new Set(), claim: false }); },
    claim(onPad, onCancel, live) { return startCapture({ onPress: p => onPad({ index: p.index, id: p.id }), onCancel, armed: false, ready: new Set(), claim: true, live }); },
    assign(side, index) {
      const live = livePads();
      const other = [...order, ...live.keys()].find(ix => ix !== index && live.has(ix)) ?? null;
      claimed = side === 0 ? [index, other] : [other, index];
    },
    fallback() {
      const live = livePads(), ids = savedIds(), [a, b] = claimed;
      if (!ids || (a !== null && b !== null && live.has(a) && live.has(b))) return null;
      const pins = savedPins(live), absent: [boolean, boolean] = [0, 1].map(i => ![...live.values()].some(p => p.id === ids[i])) as [boolean, boolean];
      if (!absent[0] && !absent[1]) return null;
      const free = order.filter(ix => live.has(ix) && !pins.includes(ix)).map(ix => live.get(ix)!.id);
      return { absent, free };
    },
    lost: () => [lost[0]?.state ?? null, lost[1]?.state ?? null],
    state() {
      const live = livePads(), pads = [...live.values()];
      const own = pinned(live) ?? owner;
      const claimNeeded = host.mode() === '2p' && padSides().length === 2 && live.size >= 2 && !pinned(live);
      const sides = own.map(ix => ix === null ? null : live.get(ix)?.id ?? null) as [string | null, string | null];
      return { connected: pads.length > 0, standard: pads.some(p => p.mapping === 'standard'), claimNeeded, sides };
    },
  };
}
