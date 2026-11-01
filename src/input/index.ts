import { attachKeyboard } from './keyboard';
import { attachPointer, look } from './pointer';
import { createSticks } from './stick';
import { mkSide, newPlayerInput, type InputApi, type InputCore, type InputHost } from './types';

export type { InputApi, InputHost, PlayerInput } from './types';

// Registriert alle Listener in der Reihenfolge der Legacy-App (Tastatur vor Zeiger)
export function attachInput(host: InputHost): InputApi {
  const sticks = [document.getElementById('stick')!, document.getElementById('stick2')!] as [HTMLElement, HTMLElement];
  const knobs = sticks.map(el => el.querySelector('.knob') as HTMLElement) as [HTMLElement, HTMLElement];
  const core: InputCore = { host, inputs: [newPlayerInput(), newPlayerInput()], sides: [mkSide(), mkSide()], sticks, knobs };
  const st = createSticks(core);
  attachKeyboard(core);
  attachPointer(core, st);
  return {
    controls: core.inputs,
    look,
    // Alle Eingaben zurücksetzen (z. B. beim Öffnen des Menüs)
    resetAll() {
      for (let i = 0; i < 2; i++) {
        const inp = core.inputs[i];
        inp.jump = false; inp.left = inp.right = false; inp.axis = 0; inp.dragX = null; st.stickRelease(i); core.sides[i].extra.clear(); core.sides[i].dragId = null;
      }
    },
  };
}
