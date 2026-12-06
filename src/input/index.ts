import { usesSource, usesTilt, withPads } from './devices';
import { createGamepad } from './gamepad';
import { attachKeyboard } from './keyboard';
import { attachPointer, look } from './pointer';
import { sampleSources } from './sample';
import { createSticks } from './stick';
import { browserTiltSource, createTilt, type TiltAdapter } from './tilt';
import { clearInput, mkSide, newPlayerInput, newReactionIntent, newSourceInputs, type InputApi, type InputCore, type InputHost } from './types';

import type { PlayerInput, ReactionIntents } from './types';

export type { InputApi, InputHost, PlayerInput, MenuAction } from './types';

// Registriert alle Listener in der Reihenfolge der Legacy-App (Tastatur vor Zeiger)
export function attachInput(rawHost: InputHost): InputApi {
  const sticks = [document.getElementById('stick')!, document.getElementById('stick2')!] as [HTMLElement, HTMLElement];
  const knobs = sticks.map(el => el.querySelector('.knob') as HTMLElement) as [HTMLElement, HTMLElement];
  const inputs: [PlayerInput, PlayerInput] = [newPlayerInput(), newPlayerInput()];
  const sources = newSourceInputs();
  const reactions: ReactionIntents = [newReactionIntent(), newReactionIntent()];
  const pad = createGamepad({ host: rawHost, inputs, sources, reactions }, () => navigator.getGamepads?.() ?? [], a => rawHost.gamepadActive?.(a));
  let tilt: TiltAdapter;
  // Legacy hosts retain the pad overlay; selections keep their independent sources.
  const host: InputHost = { ...rawHost, env: { ...withPads(rawHost.env, pad.has), tiltDenied: () => tilt.denied() } };
  const core: InputCore = { host, inputs, sources, reactions, resetSource: {}, sides: [mkSide(), mkSide()], sticks, knobs, jumpBtn: document.getElementById('jumpbtn') };
  tilt = createTilt(core, browserTiltSource(), s => rawHost.tiltPermission?.(s));
  const st = createSticks(core);
  attachKeyboard(core);
  attachPointer(core, st);
  function resetSource(source: keyof typeof sources): void {
    for (const input of sources[source]) clearInput(input);
    core.resetSource?.[source]?.();
    if (source === 'touch') for (let i = 0; i < 2; i++) { st.stickRelease(i); core.sides[i].extra.clear(); }
  }
  function resetAll(): void { for (const source of Object.keys(sources) as (keyof typeof sources)[]) resetSource(source); }
  core.resetAll = resetAll;
  function refresh(): void {
    if (host.menuOpen()) { resetAll(); st.syncLayout(false); return; }
    // Match over (#580): players cannot move any more, so only the touch controls go; other sources stay armed for rematch keys.
    const over = host.phase() === 'over';
    if (over) resetSource('touch');
    for (const source of Object.keys(sources) as (keyof typeof sources)[]) {
      for (let i = 0; i < 2; i++) if (!usesSource(host.env, i, source)) {
        clearInput(sources[source][i]);
        if (source === 'touch') { st.stickRelease(i); core.sides[i].extra.clear(); }
      }
      if (!usesSource(host.env, 0, source) && !usesSource(host.env, 1, source)) core.resetSource?.[source]?.();
    }
    st.syncLayout(!over && usesSource(host.env, 0, 'touch') && !host.env.twoHumans());
  }
  return {
    sample() { refresh(); return sampleSources(sources); },
    look, reactions,
    // Pro Frame/Tick aus der Game-Loop: Gamepads und Neigung abfragen (kein Timer)
    poll() { refresh(); pad.poll(); tilt.poll(); },
    tilt: {
      wanted: () => usesTilt(host.env, 0) || usesTilt(host.env, 1),
      permission: tilt.permission, request: tilt.request, recalibrate: tilt.recalibrate,
    },
    // Alle Eingaben zurücksetzen (z. B. beim Öffnen des Menüs)
    resetAll,
    pad: { pollMenu: () => { if (host.menuOpen()) pad.poll(); }, capture: pad.capture, state: pad.state },
  };
}
