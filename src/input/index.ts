import { withPads } from './devices';
import { createGamepad } from './gamepad';
import { attachKeyboard } from './keyboard';
import { attachPointer, look } from './pointer';
import { sample } from './sample';
import { createSticks } from './stick';
import { mkSide, newPlayerInput, type InputApi, type InputCore, type InputHost } from './types';

import type { PlayerInput } from './types';

export type { InputApi, InputHost, PlayerInput } from './types';

// Registriert alle Listener in der Reihenfolge der Legacy-App (Tastatur vor Zeiger)
export function attachInput(rawHost: InputHost): InputApi {
  const sticks = [document.getElementById('stick')!, document.getElementById('stick2')!] as [HTMLElement, HTMLElement];
  const knobs = sticks.map(el => el.querySelector('.knob') as HTMLElement) as [HTMLElement, HTMLElement];
  const inputs: [PlayerInput, PlayerInput] = [newPlayerInput(), newPlayerInput()];
  const pad = createGamepad({ host: rawHost, inputs }, () => navigator.getGamepads?.() ?? [], a => rawHost.gamepadActive?.(a));
  const host: InputHost = { ...rawHost, env: withPads(rawHost.env, pad.has) };   // Tastatur/Zeiger sehen Pad-Seiten als 'gamepad'
  const core: InputCore = { host, inputs, sides: [mkSide(), mkSide()], sticks, knobs };
  const st = createSticks(core);
  attachKeyboard(core);
  attachPointer(core, st);
  return {
    sample: () => sample(core.inputs),
    look,
    // Pro Frame/Tick aus der Game-Loop: Gamepads abfragen (kein Timer)
    poll: pad.poll,
    // Alle Eingaben zurücksetzen (z. B. beim Öffnen des Menüs)
    resetAll() {
      for (let i = 0; i < 2; i++) {
        const inp = core.inputs[i];
        inp.jump = false; inp.left = inp.right = false; inp.axis = 0; inp.dragX = null; st.stickRelease(i); core.sides[i].extra.clear(); core.sides[i].dragId = null;
      }
    },
  };
}
