import { usesKeys } from './devices';
import type { InputCore, PlayerInput } from './types';

// Solo: Pfeile, WASD und Leertaste steuern dich. 2 Spieler: P1 = A/D/W (+ Leertaste), P2 = Pfeiltasten
const KEYS1: Record<string, 'left' | 'right' | 'jump'> = { KeyA: 'left', KeyD: 'right', KeyW: 'jump', Space: 'jump' };
const KEYS2: Record<string, 'left' | 'right' | 'jump'> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump' };

export function attachKeyboard(core: InputCore): void {
  const { host, inputs } = core;
  function keyTarget(code: string): [PlayerInput, 'left' | 'right' | 'jump'] | null {
    const set = KEYS1[code] ? 'wasd' : KEYS2[code] ? 'arrows' : null; if (!set) return null;
    const k = set === 'wasd' ? KEYS1[code] : KEYS2[code];
    for (let i = 0; i < 2; i++) if (usesKeys(host.env, i, set)) return [inputs[i], k];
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
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') host.startOrRestart();   // Leertaste/Enter: nach Spielende neue Runde
    const t = keyTarget(e.code); if (!t) return; e.preventDefault();
    const [inp, k] = t;
    if (k === 'jump' && !inp.jump) inp.jumpPressed = true;
    inp[k] = true;
  });
  addEventListener('keyup', e => { const t = keyTarget(e.code); if (t) t[0][t[1]] = false; });
  // Escape in Eingabefeldern: Feld verlassen statt Menü zu schließen
  addEventListener('keydown', e => { const tg = e.target as HTMLElement | null; if (e.code === 'Escape' && tg && tg.tagName === 'INPUT') { e.preventDefault(); tg.blur(); } });
}
