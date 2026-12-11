import { usesSource, usesTilt, withPads } from './devices';
import { createGamepad } from './gamepad';
import { unlockOnPadPress } from '../audio/unlock';
import { attachKeyboard } from './keyboard';
import { attachPointer, look } from './pointer';
import { sampleSources } from './sample';
import { createSticks } from './stick';
import { browserTiltSource, createTilt, type TiltAdapter } from './tilt';
import { clearInput, mkSide, newPlayerInput, newReactionIntent, newSourceInputs, type InputApi, type InputCore, type InputHost } from './types';

import type { PlayerInput, ReactionIntents } from './types';

export type { InputApi, InputHost, PlayerInput, MenuAction } from './types';

// Registers all listeners in the legacy app's order (keyboard before pointer)
export function attachInput(rawHost: InputHost): InputApi {
  const sticks = [document.getElementById('stick')!, document.getElementById('stick2')!] as [HTMLElement, HTMLElement];
  const knobs = sticks.map(el => el.querySelector('.knob') as HTMLElement) as [HTMLElement, HTMLElement];
  const inputs: [PlayerInput, PlayerInput] = [newPlayerInput(), newPlayerInput()];
  const sources = newSourceInputs();
  const reactions: ReactionIntents = [newReactionIntent(), newReactionIntent()];
  // Each poll also offers a pad press as the first gesture (#2304): a pad has no DOM event the page-wide unlock could hear.
  const pads = (): ArrayLike<Gamepad | null> => { const list = navigator.getGamepads?.() ?? []; unlockOnPadPress(list); return list; };
  const pad = createGamepad({ host: rawHost, inputs, sources, reactions }, pads, a => rawHost.gamepadActive?.(a));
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
    // Per frame/tick from the game loop: poll gamepads and tilt (no timer)
    poll() { refresh(); pad.poll(); tilt.poll(); },
    tilt: {
      wanted: () => usesTilt(host.env, 0) || usesTilt(host.env, 1),
      permission: tilt.permission, request: tilt.request, recalibrate: tilt.recalibrate,
    },
    // Reset all inputs (e.g. when the menu opens)
    resetAll,
    pad: { pollMenu: () => { if (host.menuOpen()) pad.poll(); }, capture: pad.capture, state: pad.state },
  };
}
