import { usesKeys } from './devices';
import { cancelReaction, openReaction, releaseReaction, sourceInputs, type InputCore } from './types';

// Solo: nur der gewählte Tastensatz (WASD oder Pfeile) steuert dich. 2 Spieler: P1 = A/D/W (+ Leertaste), P2 = Pfeiltasten
const KEYS1: Record<string, 'left' | 'right' | 'jump'> = { KeyA: 'left', KeyD: 'right', KeyW: 'jump', Space: 'jump' };
const KEYS2: Record<string, 'left' | 'right' | 'jump'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump' };
const MOVE = { wasd: KEYS1, arrows: KEYS2 } as const;
/** Reaction menu: trigger key per set, and the direction keys that aim it. Down is bound only while the menu is open. */
export const TRIGGER = { wasd: 'KeyQ', arrows: 'Period' } as const;
const AIM = { wasd: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' }, arrows: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' } } as const;
type KeySet = 'wasd' | 'arrows';
const SETS: readonly KeySet[] = ['wasd', 'arrows'];

export function attachKeyboard(core: InputCore): void {
  const { host } = core;
  const held = { wasd: new Set<string>(), arrows: new Set<string>() };
  /** Player whose menu a set has open, or -1. */
  const open: Record<KeySet, number> = { wasd: -1, arrows: -1 };
  const owner = (set: KeySet): number => { for (let i = 0; i < 2; i++) if (usesKeys(host.env, i, set)) return i; return -1; };
  const reactionsOn = () => !!core.reactions && (host.reactionsOn?.() ?? true);
  /** Movement flags follow the held keys, except while the menu is open: then the wobble gets neutral input and the keys aim. */
  function sync(set: KeySet): void {
    const i = open[set] >= 0 ? open[set] : owner(set); if (i < 0) return;
    const inp = sourceInputs(core, set)[i], map = MOVE[set];
    for (const k of ['left', 'right', 'jump'] as const) inp[k] = open[set] < 0 && [...held[set]].some(code => map[code] === k);
    if (open[set] >= 0 && core.reactions) {
      const a = AIM[set], has = (code: string) => held[set].has(code) ? 1 : 0;
      const x = has(a.right) - has(a.left), y = has(a.down) - has(a.up);
      // Left or right alone points at the seam between two slots: no aim.
      core.reactions[open[set]].aim = y === 0 ? { x: 0, y: 0 } : { x: x * Math.SQRT1_2, y: y * (x === 0 ? 1 : Math.SQRT1_2) };
    }
  }
  function release(set: KeySet): void {
    if (open[set] < 0) return;
    if (core.reactions) releaseReaction(core.reactions[open[set]]);   // the aim stays: the app reads it at this release
    open[set] = -1; sync(set);
  }
  for (const set of SETS) if (core.resetSource) core.resetSource[set] = () => {
    held[set].clear();
    if (open[set] >= 0 && core.reactions) cancelReaction(core.reactions[open[set]]);
    open[set] = -1;
  };
  function keyTarget(code: string): KeySet | null {
    const set = KEYS1[code] ? 'wasd' : KEYS2[code] ? 'arrows' : null;
    return set && owner(set) >= 0 ? set : null;
  }
  addEventListener('keydown', e => {
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'SELECT')) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      host.escape();
      return;
    }
    if (host.menuOpen()) { host.menuKey(e); return; }
    // Native toolbar buttons own their keys even when no menu panel is open.
    if (tg?.closest?.('#app-controls')) return;
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') host.startOrRestart();   // Leertaste/Enter: nach Spielende neue Runde
    for (const set of SETS) {
      if (e.code === TRIGGER[set] && reactionsOn() && owner(set) >= 0) {
        e.preventDefault();
        if (open[set] < 0) { open[set] = owner(set); openReaction(core.reactions![open[set]]); sync(set); }
        return;
      }
      if (open[set] >= 0 && e.code === AIM[set].down) { e.preventDefault(); held[set].add(e.code); sync(set); return; }
    }
    const set = keyTarget(e.code); if (!set) return; e.preventDefault();
    const i = open[set] >= 0 ? open[set] : owner(set), inp = sourceInputs(core, set)[i];
    held[set].add(e.code);
    if (MOVE[set][e.code] === 'jump' && !inp.jump && open[set] < 0) inp.jumpPressed = true;
    sync(set);
  });
  addEventListener('keyup', e => {
    for (const set of SETS) {
      held[set].delete(e.code);
      if (e.code === TRIGGER[set]) release(set); else if (open[set] >= 0 || KEYS1[e.code] || KEYS2[e.code]) sync(set);
    }
  });
  // Escape in Eingabefeldern: Feld verlassen statt Menü zu schließen
  addEventListener('keydown', e => { const tg = e.target as HTMLElement | null; if (e.code === 'Escape' && tg && tg.tagName === 'INPUT') { e.preventDefault(); tg.blur(); } });
}
