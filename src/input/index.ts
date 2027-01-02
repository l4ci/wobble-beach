import { usesSource, usesTilt, withPads } from './devices';
import { createGamepad } from './gamepad';
import { unlockOnPadPress } from '../audio/unlock';
import { attachKeyboard } from './keyboard';
import { attachPointer, look } from './pointer';
import { sampleSources } from './sample';
import { createSticks } from './stick';
import { createTouchPlaces } from './touch-places';
import { browserTiltSource, createTilt, type TiltAdapter } from './tilt';
import { clearInput, mkSide, newReactionIntent, newSourceInputs, type InputApi, type InputCore, type InputHost } from './types';

import type { TeamInput } from './team-port';
import type { ReactionIntents } from './types';

export type { InputApi, InputHost, PlayerInput, MenuAction } from './types';

// Registers all listeners in the legacy app's order (keyboard before pointer)
export function attachInput(rawHost: InputHost): InputApi {
  const sticks = [document.getElementById('stick')!, document.getElementById('stick2')!] as [HTMLElement, HTMLElement];
  const knobs = sticks.map(el => el.querySelector('.knob') as HTMLElement) as [HTMLElement, HTMLElement];
  const sources = newSourceInputs();
  const reactions: ReactionIntents = [newReactionIntent(), newReactionIntent()];
  // Each poll also offers a pad press as the first gesture (#2304): a pad has no DOM event the page-wide unlock could hear.
  const pads = (): ArrayLike<Gamepad | null> => { const list = navigator.getGamepads?.() ?? []; unlockOnPadPress(list); return list; };
  const pad = createGamepad({ host: rawHost, sources, reactions }, pads, a => rawHost.gamepadActive?.(a), () => rawHost.padLostChanged?.(), (side, p) => core.moves?.pad(side, p));
  let tilt: TiltAdapter, team: TeamInput | null = null;
  // The pad overlay applies to two humans; solo selections keep their independent sources.
  const host: InputHost = { ...rawHost, env: { ...withPads(rawHost.env, pad.has), tiltDenied: () => tilt.denied() } };
  const core: InputCore = { host, sources, reactions, resetSource: {}, sides: [mkSide(), mkSide()], sticks, knobs, jumpBtn: document.getElementById('jumpbtn') };
  core.places = createTouchPlaces(host);
  tilt = createTilt(core, browserTiltSource(), s => rawHost.tiltPermission?.(s));
  const st = createSticks(core);
  attachKeyboard(core);
  attachPointer(core, st);
  function resetSource(source: keyof typeof sources): void {
    for (const input of sources[source]) clearInput(input);
    core.resetSource[source]?.();
    if (source === 'touch') for (let i = 0; i < 2; i++) { st.stickRelease(i); core.sides[i].extra.clear(); }
  }
  function resetAll(): void { for (const source of Object.keys(sources) as (keyof typeof sources)[]) resetSource(source); }
  core.resetAll = resetAll;
  function refresh(): void {
    if (host.menuOpen()) { resetAll(); team?.clear(); st.syncLayout(false); core.moves?.sync(false); core.places!.sync(); return; }
    // Match over (#580): players cannot move any more, so only the touch controls go; other sources stay armed for rematch keys.
    const over = host.phase() === 'over';
    if (over) resetSource('touch');
    for (const source of Object.keys(sources) as (keyof typeof sources)[]) {
      for (let i = 0; i < 2; i++) if (!usesSource(host.env, i, source)) {
        clearInput(sources[source][i]);
        if (source === 'touch') { st.stickRelease(i); core.sides[i].extra.clear(); }
      }
      if (!usesSource(host.env, 0, source) && !usesSource(host.env, 1, source)) core.resetSource[source]?.();
    }
    st.syncLayout(!over && usesSource(host.env, 0, 'touch') && !host.env.twoHumans());
    core.moves?.sync(!over);
    core.places!.sync();
  }
  return {
    sample() { refresh(); const frames = sampleSources(sources); const pair = core.moves?.sample(frames) ?? frames; return team?.sample(pair) ?? pair; },
    installMoves(attach, on) { core.moves ??= attach(core, on); },
    installTeam(create, seats, moves) {
      if (team) return;
      team = create({ seats, moves, bindings: host.bindings, pads, padLost: () => { if (!host.menuOpen()) host.pauseGame(); } });
      const onKey = (down: boolean) => (e: KeyboardEvent): void => { if (!host.menuOpen() && !(e.target as Element | null)?.closest?.('input,select,textarea,#app-controls') && team!.key(e.code, down)) e.preventDefault(); };
      addEventListener('keydown', onKey(true)); addEventListener('keyup', onKey(false)); addEventListener('blur', () => team!.clear());
    },
    look, reactions,
    // Per frame/tick from the game loop: poll gamepads and tilt (no timer)
    poll() { refresh(); pad.poll(); tilt.poll(); },
    tilt: {
      wanted: () => usesTilt(host.env, 0) || usesTilt(host.env, 1),
      permission: tilt.permission, request: tilt.request, recalibrate: tilt.recalibrate,
    },
    // Reset all inputs (e.g. when the menu opens)
    resetAll,
    pad: { pollMenu: () => { if (host.menuOpen()) pad.poll(); }, capture: pad.capture, claim: pad.claim, assign: pad.assign, fallback: pad.fallback, lost: pad.lost, state: pad.state },
  };
}
