import { usesKeys } from './devices';
import { sourceInputs, type InputCore, type PlayerInput } from './types';

// Solo: nur der gewählte Tastensatz (WASD oder Pfeile) steuert dich. 2 Spieler: P1 = A/D/W (+ Leertaste), P2 = Pfeiltasten
const KEYS1: Record<string, 'left' | 'right' | 'jump'> = { KeyA: 'left', KeyD: 'right', KeyW: 'jump', Space: 'jump' };
const KEYS2: Record<string, 'left' | 'right' | 'jump'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump' };

export function attachKeyboard(core: InputCore): void {
  const { host } = core;
  const held = { wasd: new Set<string>(), arrows: new Set<string>() };
  for (const set of ['wasd', 'arrows'] as const) if (core.resetSource) core.resetSource[set] = () => held[set].clear();
  function keyTarget(code: string): [PlayerInput, 'left' | 'right' | 'jump', 'wasd' | 'arrows'] | null {
    const set = KEYS1[code] ? 'wasd' : KEYS2[code] ? 'arrows' : null; if (!set) return null;
    const k = set === 'wasd' ? KEYS1[code] : KEYS2[code];
    for (let i = 0; i < 2; i++) if (usesKeys(host.env, i, set)) return [sourceInputs(core, set)[i], k, set];
    return null;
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
    const t = keyTarget(e.code); if (!t) return; e.preventDefault();
    const [inp, k, set] = t; held[set].add(e.code);
    if (k === 'jump' && !inp.jump) inp.jumpPressed = true;
    inp[k] = true;
  });
  addEventListener('keyup', e => {
    for (const set of ['wasd', 'arrows'] as const) held[set].delete(e.code);
    const t = keyTarget(e.code); if (!t) return;
    const [inp, k, set] = t, mapping = set === 'wasd' ? KEYS1 : KEYS2;
    inp[k] = [...held[set]].some(code => mapping[code] === k);
  });
  // Escape in Eingabefeldern: Feld verlassen statt Menü zu schließen
  addEventListener('keydown', e => { const tg = e.target as HTMLElement | null; if (e.code === 'Escape' && tg && tg.tagName === 'INPUT') { e.preventDefault(); tg.blur(); } });
}
