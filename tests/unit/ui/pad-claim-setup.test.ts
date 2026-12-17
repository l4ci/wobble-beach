import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { twoHumans } from '../../../src/game/session';
import { applySettings, collectSettings, type MuteFlag } from '../../../src/game/settings-store';
import { createGamepad } from '../../../src/input/gamepad';
import { newReactionIntent, newSourceInputs, type InputHost } from '../../../src/input/types';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';
import { decodeSettings, encodeSettings } from '../../../src/storage/settings-codec';
import { seededRng } from '../../../src/sim/rng';
import { t } from '../../../src/i18n';
import { mountMatchSetup, type MatchSetupPorts } from '../../../src/ui/screens/match-setup';
import type { PadClaimPort } from '../../../src/ui/contracts/device';
import { ElementFake, elementDom } from './fake-dom';
import { fakePorts } from './fake-ports';

afterEach(() => { vi.unstubAllGlobals(); });

/**
 * The setup path of the pad side claim (#2571) without a seam in the middle: the real pad adapter behind the real port
 * wiring (as `app/wire/ui-context.ts` builds it), the real setup screen, the real settings collect/encode/decode/apply.
 * Only the browser (pad hardware, DOM) is doubled.
 */
interface IdPad { index: number; id: string; mapping: string; axes: number[]; buttons: { pressed: boolean }[] }
const idPad = (index: number, id: string, pressed: number[] = []): IdPad =>
  ({ index, id, mapping: 'standard', axes: [0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })) });
const audio = (): MuteFlag => ({ muted: false, volume: 10, uiVolume: 10, musicVolume: 10 });

/** One session of the game: app state, its pad adapter, the port the screens use. */
function session(stored: string | null) {
  const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session, mute = audio();
  if (stored) applySettings(app, decodeSettings(stored, collectSettings(app, mute)), mute);
  s.mode = '2p'; s.devs = ['gamepad', 'gamepad']; s.profile = null; s.coopProf = [null, null];
  let pads: IdPad[] = [];
  const host = {
    env: { devs: s.devs, isBot: () => false, twoHumans: () => twoHumans(app) },
    menuOpen: () => true, phase: () => 'menu', mode: () => s.mode, padClaims: () => s.padClaims,
    pauseGame: vi.fn(), menuAction: vi.fn(), padPress: vi.fn(), bindings: () => cloneBindings(DEFAULT_BINDINGS),
  } as unknown as InputHost;
  const pad = createGamepad({ host, sources: newSourceInputs(), reactions: [newReactionIntent(), newReactionIntent()] }, () => pads as unknown as Gamepad[]);
  const padClaim: PadClaimPort = {
    state: () => { const st = pad.state(); return { needed: st.claimNeeded, sides: st.sides }; },
    claim: (side, onClaimed, onCancel, live) => pad.claim(p => { pad.assign(side, p.index); onClaimed(pad.state().sides); }, onCancel, live),
  };
  let stored2: string | null = stored;
  const saveSettings = vi.fn(() => { stored2 = encodeSettings(collectSettings(app, mute)); });
  const connect = (next: IdPad[]): void => { pads = next; pad.poll(); };
  /** The pads sit idle, then `index` presses button 0 and lets go. */
  const press = (index: number, button = 0): void => {
    const all = pads;
    pad.poll();
    pads = all.map(p => p.index === index ? idPad(p.index, p.id, [button]) : p); pad.poll();
    pads = all; pad.poll();
  };
  return { app, s, pad, padClaim, saveSettings, connect, press, saved: () => stored2 };
}
type World = ReturnType<typeof session>;

function mountSetup(w: World) {
  const dom = elementDom({ ids: ['m-title'] });
  const startButton = new ElementFake();
  const ctx = fakePorts<MatchSetupPorts>({
    session: w.s, hasFine: true, hasCoarse: false, hasTilt: false, deviceEnv: () => ({ coarseOnly: false, shortSide: 900, gamepads: 2 }), padClaim: w.padClaim,
    query: { twoHumans: () => twoHumans(w.app), menuMode: 'start', phase: 'menu', tiltDenied: false, profileAt: () => null, inputSelection: () => ['gamepad', 'gamepad'], botName: (i: number) => `BOT ${i + 1}`, blobColor: () => '#000' },
    actions: { applyCoopProfiles() {}, applyColors() {}, saveSettings: w.saveSettings, startMatch: vi.fn() },
  });
  const screen = mountMatchSetup(dom.root, ctx);
  dom.get('m-pad-claim').querySelector = ((sel: string) => sel === '.pad-claim-start' ? startButton : null) as never;
  screen.prepare(); screen.render();
  return { dom, screen, start: () => startButton.click(), conflictText: () => dom.get('m-input-conflict').innerHTML, claimHtml: () => dom.get('m-pad-claim').innerHTML };
}

const PADS = [idPad(0, 'Pad A'), idPad(1, 'Pad B')];

describe('pad side claim in the local two-player setup (#2571)', () => {
  it('starts no claim by itself: the row is idle, Play waits and the conflict points to "Choose sides"', () => {
    const w = session(null), claim = vi.spyOn(w.padClaim, 'claim');
    w.connect(PADS);
    const m = mountSetup(w);
    expect(claim).not.toHaveBeenCalled();
    expect(m.dom.get('m-pad-claim').dataset.phase).toBe('idle');
    expect(m.dom.get('m-play').disabled).toBe(true);
    expect(m.conflictText()).toContain(t('screens.input.conflict.pad-claim-idle'));
    expect(m.conflictText()).not.toContain(t('screens.input.conflict.pad-claim'));
  });
  it('the control starts the claim; B ends it and the setup is idle again with the same text', () => {
    const w = session(null);
    w.connect(PADS);
    const m = mountSetup(w);
    m.start();
    expect(m.dom.get('m-pad-claim').dataset.phase).toBe('capture');
    expect(m.claimHtml()).toContain(t('screens.padClaim.prompt'));
    expect(m.conflictText()).toContain(t('screens.input.conflict.pad-claim'));
    expect(m.conflictText()).not.toContain(t('screens.input.conflict.pad-claim-idle'));
    w.connect(PADS); w.press(0, 1);   // B on pad 0
    expect(m.dom.get('m-pad-claim').dataset.phase).toBe('idle');
    expect(m.dom.get('m-play').disabled).toBe(true);
    expect(m.conflictText()).toContain(t('screens.input.conflict.pad-claim-idle'));
    expect(w.s.padClaims).toBeUndefined();
    expect(w.saveSettings).not.toHaveBeenCalled();
  });
  it('a claim writes padClaims, saves the settings, and a later session with the same two models skips the prompt', () => {
    const first = session(null);
    first.connect(PADS);
    const m1 = mountSetup(first);
    m1.start();
    first.press(1);   // the left player is on pad 1 ("Pad B")
    expect(first.s.padClaims).toEqual(['Pad B', 'Pad A']);
    expect(first.saveSettings).toHaveBeenCalledTimes(1);
    expect(m1.dom.get('m-play').disabled).toBe(false);
    expect(m1.dom.get('m-input-conflict').hidden).toBe(true);
    const stored = first.saved()!;
    expect(JSON.parse(stored).padClaims).toEqual(['Pad B', 'Pad A']);

    // A new session reads the stored text through the real codec; the pads connect in the other order.
    const later = session(stored);
    later.connect([idPad(0, 'Pad B'), idPad(1, 'Pad A')]);
    expect(later.s.padClaims).toEqual(['Pad B', 'Pad A']);
    const claim = vi.spyOn(later.padClaim, 'claim');
    const m2 = mountSetup(later);
    expect(claim).not.toHaveBeenCalled();
    expect(later.padClaim.state()).toEqual({ needed: false, sides: ['Pad B', 'Pad A'] });
    expect(m2.dom.get('m-play').disabled).toBe(false);
    expect(m2.dom.get('m-input-conflict').hidden).toBe(true);
    expect(m2.claimHtml()).toContain('Pad B');
    // The same model names in the other connection order still keep the saved sides.
    later.connect([idPad(0, 'Pad A'), idPad(1, 'Pad B')]);
    expect(later.padClaim.state().sides).toEqual(['Pad B', 'Pad A']);
  });
  it('two pads of one model: the claim is not saved and the prompt stays needed', () => {
    const w = session(null);
    w.connect([idPad(0, 'Pad A'), idPad(1, 'Pad A')]);
    const m = mountSetup(w);
    m.start();
    w.press(0);
    expect(w.s.padClaims).toBeUndefined();
    expect(w.saveSettings).not.toHaveBeenCalled();
  });
});
