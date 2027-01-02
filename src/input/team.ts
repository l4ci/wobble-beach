import { PAD_CROUCH } from '../config/moves';
import type { TeamControl, TeamSeats } from '../config/team';
import { IDLE } from '../sim/input-frame';
import { quantAxis } from '../sim/input-grid';
import type { InputFrame, PerPlace } from '../sim/types';
import type { KeySet } from './devices';
import { stickAxis } from './gamepad';
import { CROUCH_KEYS, PAD_DOWN_OFF, PAD_DOWN_ON, PAD_SPIKE, TAP_TICKS } from './moves';
import type { TeamInput, TeamInputHost } from './team-port';


interface Hand { left: boolean; right: boolean; jump: boolean; crouch: boolean; /** The second jump button of a gamepad. */ spike: boolean; axis: number; /** Presses since the last tick. */ jumps: number; crouches: number; /** Ticks left for the second crouch press. */ tap: number }
const newHand = (): Hand => ({ left: false, right: false, jump: false, crouch: false, spike: false, axis: 0, jumps: 0, crouches: 0, tap: 0 });

/** The input of a match of two against two on one device (#3000): each half of the keyboard and each gamepad steers its own place. */
export function createTeamInput(host: TeamInputHost): TeamInput {
  let hands = new Map<TeamControl, Hand>(), known: TeamSeats | null = null;
  /** The gamepad of each person: its slot in the browser and its model, kept for the whole match and its rematches. */
  let bound = new Map<TeamControl, { index: number; id?: string }>(), boundFor: TeamSeats | null = null;
  /** Jump buttons held since the menu: they count after they were up once. */
  let held = new Set<TeamControl>(), gone = new Set<TeamControl>();
  const keysDown = new Set<string>();
  const hand = (c: TeamControl): Hand => { let h = hands.get(c); if (!h) hands.set(c, h = newHand()); return h; };
  const clear = (): void => { hands = new Map(); keysDown.clear(); held = new Set(known?.filter((c): c is TeamControl => !!c?.startsWith('pad')) ?? []); };
  function seats(): TeamSeats | null {
    const now = host.seats();
    if (now !== known) { known = now; clear(); }
    if (now && now !== boundFor) { boundFor = now; gone = new Set(); bound = new Map(now.flatMap(c => c?.startsWith('pad') ? [[c, { index: Number(c.slice(3)) - 1 }] as const] : [])); }
    return now;
  }
  const setOf = (line: TeamSeats, code: string): KeySet | undefined => (['wasd', 'arrows'] as const).find(s => {
    const b = host.bindings()[s]; return line.includes(s) && [b.left, b.right, b.jump, b.jump2, ...(host.moves() ? [CROUCH_KEYS[s]] : [])].includes(code);
  });

  /**
   * The gamepad of a person, also in another slot after a reconnect. Two of one model look the same: when both were gone, nobody gets
   * one before both are back.
   */
  function padOf(c: TeamControl): Gamepad | undefined {
    const own = bound.get(c)!, pads = Array.from(host.pads()).filter(p => p !== null);
    const here = pads.find(p => p.index === own.index && (own.id === undefined || p.id === own.id));
    if (here && !gone.has(c)) { own.id = here.id; return here; }
    const others = [...bound].filter(([o]) => o !== c), id = own.id ?? here?.id;
    const free = pads.filter(p => p.id === id && !others.some(([o, b]) => !gone.has(o) && b.index === p.index && b.id === p.id));
    if (free.length <= others.filter(([o, b]) => gone.has(o) && b.id === id).length) return undefined;
    const back = free.find(p => p === here) ?? free[0]!;
    Object.assign(own, { index: back.index, id: back.id });
    return back;
  }
  function readPad(c: TeamControl): void {
    const h = hand(c), pad = padOf(c);
    if (!pad) {
      Object.assign(h, newHand()); held.add(c);
      if (!gone.has(c)) { gone.add(c); host.padLost(); }
      return;
    }
    gone.delete(c);
    const b = host.bindings().pad, own = [b.jump, b.jump2, b.left, b.right], down = (n: number | null): boolean => n !== null && !!pad.buttons[n]?.pressed;
    const free = (n: number): boolean => host.moves() && !own.includes(n) && down(n);
    const way = (down(b.right) ? 1 : 0) - (down(b.left) ? 1 : 0), spike = free(PAD_SPIKE), pressed = down(b.jump) || down(b.jump2) || spike;
    h.axis = way || stickAxis(pad.axes[0] ?? 0);
    if (!pressed) held.delete(c);
    const jump = pressed && !held.has(c);
    // The second button is a press of its own while the first is held: hold A, spike with X.
    if (jump && (!h.jump || (spike && !h.spike))) h.jumps++;
    h.jump = jump; h.spike = spike;
    const crouch = PAD_CROUCH.some(free) || host.moves() && (pad.axes[1] ?? 0) > (h.crouch ? PAD_DOWN_OFF : PAD_DOWN_ON);
    if (crouch && !h.crouch) h.crouches++;
    h.crouch = crouch;
  }
  function frame(c: TeamControl): InputFrame {
    if (c.startsWith('pad')) readPad(c);
    const h = hand(c), presses = h.crouches, crouch = h.crouch || presses > 0, dive = presses > 1 || (presses === 1 && h.tap > 0), jumpPressed = h.jumps > 0;
    h.tap = dive ? 0 : presses > 0 ? TAP_TICKS : Math.max(0, h.tap - 1);
    h.crouches = h.jumps = 0;
    return Object.freeze({ left: h.left, right: h.right, jump: h.jump, jumpPressed, dragX: null, axis: quantAxis(h.axis), ...(crouch ? { crouch } : {}), ...(dive ? { dive } : {}) });
  }

  return {
    key(code, down) {
      const line = seats(), set = line && setOf(line, code);
      if (!set) return false;
      if (down && keysDown.has(code)) return true;   // key repeat
      if (down) keysDown.add(code); else keysDown.delete(code);
      const h = hand(set), b = host.bindings()[set], has = (k: string | null): boolean => k !== null && keysDown.has(k);
      const low = host.moves() ? CROUCH_KEYS[set] : null;   // without the moves the key can be a jump key, and the recording takes no crouch
      if (down && (code === b.jump || code === b.jump2)) h.jumps++;
      if (down && code === low) h.crouches++;
      h.left = has(b.left); h.right = has(b.right); h.jump = has(b.jump) || has(b.jump2); h.crouch = has(low);
      return true;
    },
    sample(pair) {
      const line = seats();
      if (!line) return pair;
      return line.map(c => c === null ? IDLE : c === 'touch' || c === 'tilt' ? pair[0] : frame(c)) as unknown as Readonly<PerPlace<InputFrame>>;
    },
    clear,
  };
}
