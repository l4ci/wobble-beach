import { buttonAim } from './button-aim';
import { usesKeys } from './devices';
import { cancelReaction, openReaction, releaseReaction, sourceInputs, type InputCore } from './types';
import type { KeyBindings } from '../config/bindings';

// Solo: only the chosen key set (WASD or arrows) steers you. 2 players: P1 = WASD set, P2 = arrow set.
// Keys come live from `host.bindings()` (#838): play = left/right/jump/jump2, the reaction menu = trigger +
// the four aim directions, which apply only while the menu is open.
type KeySet = 'wasd' | 'arrows';
const SETS: readonly KeySet[] = ['wasd', 'arrows'];
type Move = 'left' | 'right' | 'jump';
const AIM_KEYS = ['aimUp', 'aimDown', 'aimLeft', 'aimRight'] as const;
function moveOf(b: Readonly<KeyBindings>, code: string): Move | null {
  return code === b.left ? 'left' : code === b.right ? 'right' : code === b.jump || code === b.jump2 ? 'jump' : null;
}
const isAim = (b: Readonly<KeyBindings>, code: string): boolean => AIM_KEYS.some(a => b[a] === code);

export function attachKeyboard(core: InputCore): void {
  const { host } = core;
  const held = { wasd: new Set<string>(), arrows: new Set<string>() };
  /** Player whose menu a set has open, or -1. */
  const open: Record<KeySet, number> = { wasd: -1, arrows: -1 };
  const owner = (set: KeySet): number => { for (let i = 0; i < 2; i++) if (usesKeys(host.env, i, set)) return i; return -1; };
  const reactionsOn = () => !!core.reactions && (host.reactionsOn?.() ?? true);
  const keys = (set: KeySet): Readonly<KeyBindings> => host.bindings()[set];
  /** Movement flags follow the held keys, except while the menu is open: then the wobble gets neutral input and the keys aim. */
  function sync(set: KeySet): void {
    const i = open[set] >= 0 ? open[set] : owner(set); if (i < 0) return;
    const inp = sourceInputs(core, set)[i], b = keys(set);
    for (const k of ['left', 'right', 'jump'] as const) inp[k] = open[set] < 0 && [...held[set]].some(code => moveOf(b, code) === k);
    if (open[set] >= 0 && core.reactions) {
      const has = (code: string | null) => code !== null && held[set].has(code);
      core.reactions[open[set]].aim = buttonAim({ up: has(b.aimUp), down: has(b.aimDown), left: has(b.aimLeft), right: has(b.aimRight) });
    }
  }
  function release(set: KeySet): void {
    if (open[set] < 0) return;
    if (core.reactions) releaseReaction(core.reactions[open[set]]);   // the aim stays: the app reads it at this release
    open[set] = -1; sync(set);
  }
  for (const set of SETS) core.resetSource[set] = () => {
    held[set].clear();
    if (open[set] >= 0 && core.reactions) cancelReaction(core.reactions[open[set]]);
    open[set] = -1;
  };
  /** The set a key belongs to: a play key of either set, or an aim key of a set whose menu is open. The two sets share no key. */
  function keyTarget(code: string): KeySet | null {
    const set = SETS.find(s => moveOf(keys(s), code) !== null || (open[s] >= 0 && isAim(keys(s), code)));
    return set && owner(set) >= 0 ? set : null;
  }
  addEventListener('keydown', e => {
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA')) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      host.escape();
      return;
    }
    if (host.menuOpen()) { host.menuKey(e); return; }
    // Native toolbar and search-indicator buttons own their keys even when no menu panel is open.
    if (tg?.closest?.('#app-controls, #online-quick-bar, [data-over-match]')) return;
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') {
      // A focused button of a result board does only its own click (#3259): no new match, and no game key that would swallow the press.
      if (tg?.closest?.('#gameover button, #online-end button')) return;
      host.startOrRestart();   // new round after game over
    }
    for (const set of SETS) {
      if (e.code === keys(set).trigger && reactionsOn() && owner(set) >= 0) {
        e.preventDefault();
        if (open[set] < 0) { open[set] = owner(set); openReaction(core.reactions![open[set]]); sync(set); }
        return;
      }
      // Menu open: the aim keys aim, also those that are no movement keys.
      if (open[set] >= 0 && isAim(keys(set), e.code)) { e.preventDefault(); held[set].add(e.code); sync(set); return; }
    }
    const set = keyTarget(e.code); if (!set) return; e.preventDefault();
    const i = open[set] >= 0 ? open[set] : owner(set), inp = sourceInputs(core, set)[i];
    held[set].add(e.code);
    if (moveOf(keys(set), e.code) === 'jump' && !inp.jump && open[set] < 0) inp.jumpPressed = true;
    sync(set);
  });
  addEventListener('keyup', e => {
    for (const set of SETS) {
      held[set].delete(e.code);
      if (e.code === keys(set).trigger) release(set); else if (open[set] >= 0 || SETS.some(s => moveOf(keys(s), e.code) !== null)) sync(set);
    }
  });
  // Escape in input fields: leave the field instead of closing the menu
  addEventListener('keydown', e => { const tg = e.target as HTMLElement | null; if (e.code === 'Escape' && tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) { e.preventDefault(); tg.blur(); } });
}
