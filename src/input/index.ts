import { usesTilt, withPads } from './devices';
import { createGamepad } from './gamepad';
import { attachKeyboard } from './keyboard';
import { attachPointer, look } from './pointer';
import { sample } from './sample';
import { createSticks } from './stick';
import { browserTiltSource, createTilt, type TiltAdapter } from './tilt';
import { mkSide, newPlayerInput, type InputApi, type InputCore, type InputHost } from './types';

import type { PlayerInput } from './types';

export type { InputApi, InputHost, PlayerInput } from './types';

// Registriert alle Listener in der Reihenfolge der Legacy-App (Tastatur vor Zeiger)
export function attachInput(rawHost: InputHost): InputApi {
  const sticks = [document.getElementById('stick')!, document.getElementById('stick2')!] as [HTMLElement, HTMLElement];
  const knobs = sticks.map(el => el.querySelector('.knob') as HTMLElement) as [HTMLElement, HTMLElement];
  const inputs: [PlayerInput, PlayerInput] = [newPlayerInput(), newPlayerInput()];
  const pad = createGamepad({ host: rawHost, inputs }, () => navigator.getGamepads?.() ?? [], a => rawHost.gamepadActive?.(a));
  let tilt: TiltAdapter;
  // Tastatur/Zeiger sehen Pad-Seiten als 'gamepad'; verweigerte Neigung gilt als Touch
  const host: InputHost = { ...rawHost, env: { ...withPads(rawHost.env, pad.has), tiltDenied: () => tilt.denied() } };
  const core: InputCore = { host, inputs, sides: [mkSide(), mkSide()], sticks, knobs };
  tilt = createTilt(core, browserTiltSource(), s => rawHost.tiltPermission?.(s));
  const st = createSticks(core);
  attachKeyboard(core);
  attachPointer(core, st);
  return {
    sample: () => sample(core.inputs),
    look,
    // Pro Frame/Tick aus der Game-Loop: Gamepads und Neigung abfragen (kein Timer)
    poll() { pad.poll(); tilt.poll(); },
    tilt: {
      wanted: () => usesTilt(host.env, 0) || usesTilt(host.env, 1),
      permission: tilt.permission, request: tilt.request, recalibrate: tilt.recalibrate,
    },
    // Alle Eingaben zurücksetzen (z. B. beim Öffnen des Menüs)
    resetAll() {
      for (let i = 0; i < 2; i++) {
        const inp = core.inputs[i];
        inp.jump = false; inp.left = inp.right = false; inp.axis = 0; inp.dragX = null; st.stickRelease(i); core.sides[i].extra.clear(); core.sides[i].dragId = null;
      }
    },
  };
}
