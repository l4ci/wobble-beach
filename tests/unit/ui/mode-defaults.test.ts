import { emptyInputPreferences } from '../../../src/profile/input-selection';
import { describe, expect, it, vi } from 'vitest';
import { applyModeDefaults, controlHelpText, type HelpEnv } from '../../../src/ui/mode-defaults';
import { loadLang, setLang, t } from '../../../src/i18n';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';
import type { Device } from '../../../src/config/types';

function env(over: { mode?: string; two?: boolean; profile?: { id: string } | null; devs?: string[]; hasFine?: boolean; coop0?: unknown } = {}) {
  const session = { inputPreferences: emptyInputPreferences(), mode: over.mode ?? 'bot', profile: over.profile ?? null, coopProf: [over.coop0 ?? undefined, undefined], devs: over.devs ?? ['auto', 'auto'] };
  const calls: string[] = [];
  const e = {
    session, hasFine: over.hasFine ?? true, twoHumans: () => over.two ?? false,
    applyProfileToPlayer1: () => { calls.push('p1'); }, applyCoopProfiles: () => { calls.push('coop'); }, applyColors: (reroll: boolean) => { calls.push(reroll ? 'colors!' : 'colors'); }, refreshHelp: vi.fn(),
  };
  return { e: e as never, session, calls, refreshHelp: e.refreshHelp };
}

describe('applyModeDefaults (#162 AC-2)', () => {
  it('single player with a profile puts the profile on player 1 and refreshes the hint', () => {
    const { e, calls, refreshHelp } = env({ profile: { id: 'a' } });
    applyModeDefaults(e);
    expect(calls).toEqual(['p1', 'colors']);
    expect(refreshHelp).toHaveBeenCalledOnce();
  });

  it('resolves the colours again after the profile, without rerolling (#511)', () => {
    const { e, calls } = env({ profile: { id: 'a' } });
    applyModeDefaults(e);
    expect(calls.indexOf('colors')).toBeGreaterThan(calls.indexOf('p1'));
    expect(calls).not.toContain('colors!');
  });
  it('leaves the colours untouched in a tournament, bot vs bot and online (#511)', () => {
    for (const mode of ['tournament', 'bots', 'online']) {
      const { e, calls } = env({ mode });
      applyModeDefaults(e);
      expect(calls).not.toContain('colors');
    }
  });
  it('allocates a deterministic valid split without changing solo preferences', () => {
    const { e, calls, session } = env({ mode: '2p', two: true, hasFine: true, devs: ['auto', 'auto'] });
    applyModeDefaults(e);
    expect(calls).toEqual(['coop', 'colors']);
    expect(session.devs).toEqual(['wasd', 'mouse']);
    expect(session.inputPreferences.choices).toEqual({});
  });
  it('keeps a valid session split and saved preferences across local entry', () => {
    const { e, session } = env({ mode: '2p', two: true, devs: ['arrows', 'wasd'] });
    session.inputPreferences.choices.guest = ['mouse', 'gamepad'];
    applyModeDefaults(e);
    expect(session.devs).toEqual(['arrows', 'wasd']);
    expect(session.inputPreferences.choices.guest).toEqual(['mouse', 'gamepad']);
  });
  it('mobile defaults to Touch while explicit solo preferences survive mode changes', () => {
    const a = env({ hasFine: false }); applyModeDefaults(a.e); expect(a.session.devs[0]).toBe('touch');
    const b = env({ hasFine: false }); b.session.inputPreferences.choices.guest = ['tilt'];
    applyModeDefaults(b.e); expect(b.session.devs[0]).toBe('tilt');
    expect(b.session.inputPreferences.choices.guest).toEqual(['tilt']);
  });
});

describe('controlHelpText', () => {
  type Dev = Device | null;
  const base: HelpEnv = { mode: 'bot', two: false, touchJump: 'tap', devices: ['auto', null], tiltDenied: false, bindings: DEFAULT_BINDINGS };
  const solo = (device: Device, over: Partial<HelpEnv> = {}) => controlHelpText({ ...base, devices: [device, null], ...over });
  const local = (a: Dev, b: Dev, over: Partial<HelpEnv> = {}) => controlHelpText({ ...base, mode: '2p', two: true, devices: [a, b], ...over });
  const pause = (key: string): string => t('menu.help.pause', { key });
  const space = (): string => t('menu.ctrl.space');

  it('a side on auto keeps the lines that name every device, with rebound keys named (#838)', () => {
    expect(controlHelpText(base).kb).toBe(t('menu.help.kb.solo'));
    expect(local('auto', 'auto').kb).toBe(t('menu.help.kb.two'));
    const b = cloneBindings(DEFAULT_BINDINGS); b.wasd.jump = 'KeyJ';
    const keys = { wasdMove: 'A D', wasdJump: `J ${space()}`, arrowsMove: '← →', arrowsJump: '↑' };
    expect(controlHelpText({ ...base, bindings: b }).kb).toBe(t('menu.help.kb.solo.custom', keys));
    expect(local('auto', 'auto', { bindings: b }).kb).toBe(t('menu.help.kb.two.custom', keys));
    // A rebound gamepad changes no keyboard line.
    const pad = cloneBindings(DEFAULT_BINDINGS); pad.pad.jump = 2;
    expect(controlHelpText({ ...base, bindings: pad }).kb).toBe(t('menu.help.kb.solo'));
    expect(controlHelpText({ ...base, touchJump: 'tap', touchFixed: false }).touch).toContain('Rechte Hälfte');
  });
  it('tournament overview and bot vs bot name no device', () => {
    expect(controlHelpText({ ...base, mode: 'tournament', two: true, devices: [null, null] }).kb).toContain('Turnier');
    expect(controlHelpText({ ...base, mode: 'bots', devices: ['wasd', 'arrows'] }).touch).toBe('Bot gegen Bot – Menü-Button pausiert.');
    expect(controlHelpText({ ...base, mode: 'bots', devices: ['wasd', 'arrows'] }).kb).toBe(t('menu.help.kb.bots'));
  });
  it('a single player reads only the controls of the chosen device, on both surfaces (#2645)', () => {
    const wasd = solo('wasd');
    expect(wasd.kb).toBe(`${t('menu.help.keys', { move: 'A D', jump: `W ${space()}` })} · ${pause('Esc')}`);
    expect(wasd.touch).toBe(wasd.kb);
    expect(wasd.kb).not.toMatch(/←|→|↑|Maus/);
    const arrows = solo('arrows').kb;
    expect(arrows).toBe(`${t('menu.help.keys', { move: '← →', jump: '↑' })} · ${pause('Esc')}`);
    expect(arrows).not.toMatch(/A D|Maus/);
    const mouse = solo('mouse').kb;
    expect(mouse).toBe(`${t('menu.help.mouse')} · ${pause('Esc')}`);
    expect(mouse).not.toMatch(/A D|←/);
    const pad = solo('gamepad').kb;
    expect(pad).toBe(`${t('menu.help.keys', { move: t('menu.ctrl.stickPad'), jump: 'A' })} · ${pause('Start')}`);
    expect(pad).not.toMatch(/Esc|A D|←|Maus/);
  });
  it('names remapped keys and pad buttons of the chosen device (#2645)', () => {
    const b = cloneBindings(DEFAULT_BINDINGS); b.wasd.left = 'KeyJ'; b.wasd.jump2 = null; b.pad.jump = 2; b.pad.jump2 = 5;
    expect(solo('wasd', { bindings: b }).kb).toBe(`${t('menu.help.keys', { move: 'J D', jump: 'W' })} · ${pause('Esc')}`);
    expect(solo('gamepad', { bindings: b }).kb).toContain(t('menu.help.keys', { move: t('menu.ctrl.stickPad'), jump: 'X RB' }));
    // The other keyboard set is not part of a WASD line, so its change shows nowhere.
    const other = cloneBindings(DEFAULT_BINDINGS); other.arrows.jump = 'KeyK';
    expect(solo('wasd', { bindings: other }).kb).toBe(solo('wasd').kb);
  });
  it('tilt only while not denied; after denial the touch line, on both surfaces', () => {
    expect(solo('tilt').touch).toContain('kippen');
    expect(solo('tilt').kb).toBe(solo('tilt').touch);
    const denied = solo('tilt', { tiltDenied: true });
    expect(denied.touch).toBe(t('menu.help.touch.solo'));
    expect(denied.kb).toBe(denied.touch);
    expect(denied.touch).not.toContain('kippen');
  });
  it('two local players each read the controls of their own side (#2645)', () => {
    const keys = local('wasd', 'arrows').kb;
    expect(keys).toBe(`${t('menu.help.two', { p1: t('menu.help.keys', { move: 'A D', jump: `W ${space()}` }), p2: t('menu.help.keys', { move: '← →', jump: '↑' }) })} · ${pause('Esc')}`);
    expect(keys).not.toContain('Maus');
    expect(local('wasd', 'arrows').touch).toBe(keys);
    // Swapped sides swap the texts: the line follows the assignment, not the player number.
    expect(local('arrows', 'wasd').kb).toMatch(/P1: ← →.*P2: A D/);
    const mixed = local('mouse', 'wasd').kb;
    expect(mixed).toBe(`${t('menu.help.two', { p1: t('menu.help.mousePart'), p2: t('menu.help.keys', { move: 'A D', jump: `W ${space()}` }) })} · ${pause('Esc')}`);
    expect(mixed).not.toMatch(/←|↑/);
  });
  it('mixed pairs without a keyboard name the pad pause, touch pairs keep the two-halves line (#2645)', () => {
    const padTouch = local('gamepad', 'touch').kb;
    expect(padTouch).toBe(`${t('menu.help.two', { p1: t('menu.help.keys', { move: t('menu.ctrl.stickPad'), jump: 'A' }), p2: t('menu.help.touchPart') })} · ${pause('Start')}`);
    expect(padTouch).not.toContain('Esc');
    expect(local('gamepad', 'gamepad').kb).toContain(pause('Start'));
    expect(local('touch', 'touch').kb).toBe(t('menu.help.touch.two'));
    expect(local('touch', 'touch').touch).toBe(t('menu.help.touch.two'));
    expect(local('touch', 'touch', { touchJump: 'stick' }).touch).toContain('nach oben ziehen');
    expect(local('touch', 'wasd').kb).toContain(`P1: ${t('menu.help.touchPart')}`);
  });
  it('a tournament match names the devices of its two players', () => {
    const line = controlHelpText({ ...base, mode: 'tournament', two: true, devices: ['arrows', 'gamepad'] }).kb;
    expect(line).not.toContain('Turnier');
    expect(line).toMatch(/P1: ← →.*P2: Stick/);
  });
  it.each(['de', 'en'] as const)('explains whole-screen solo stick starts and stick-only jumps in %s (#429)', lang => {
    setLang(lang);
    try {
      for (const layout of [{ touchFixed: true, touchAutoHide: true }, { touchFixed: false }]) {
        const help = solo('touch', { touchJump: 'stick', ...layout }).touch;
        expect(help).toContain(lang === 'de' ? 'Überall auf dem Bildschirm' : 'Anywhere on the screen');
        expect(help).toContain(lang === 'de' ? 'nach oben ziehen = springen' : 'drag up = jump');
        expect(help).not.toMatch(/Tippen|tap|Zweiter Finger|Second finger/);
      }
    } finally { setLang('de'); }
  });
  it('names only the controls where only they take taps: fixed and not hidden (#3247)', () => {
    expect(solo('touch', { touchJump: 'button', touchFixed: true }).touch).toBe(t('menu.help.touch.soloFixed'));
    expect(solo('touch', { touchJump: 'stick', touchFixed: true }).touch).toBe(t('menu.help.touch.crossFixed'));
    expect(solo('touch', { touchJump: 'button', touchFixed: true, touchAutoHide: true }).touch).toBe(t('menu.help.touch.solo'));
  });
  it.each(['de', 'en', 'fr', 'es', 'it', 'pl', 'da', 'tr'] as const)('fills every placeholder of the composed lines in %s (#2645)', async lang => {
    await loadLang(lang);
    setLang(lang);
    try {
      for (const line of [solo('wasd').kb, solo('gamepad').kb, solo('mouse').kb, local('wasd', 'arrows').kb, local('gamepad', 'touch').kb, local('mouse', 'touch').kb]) {
        expect(line).not.toMatch(/[{}]|menu\./);
        // One line of the 12 px help text on a 844 px phone holds about 130 characters; the longest pair may wrap once.
        expect(line.length).toBeLessThanOrEqual(190);
      }
      // Each player's part has one colon, the one after the player label; the pause part has none.
      for (const line of [local('mouse', 'touch').kb, local('touch', 'mouse').kb, local('mouse', 'gamepad').kb]) expect(line.match(/:/g)).toHaveLength(2);
      expect(solo('wasd').kb.length).toBeLessThanOrEqual(70);
    } finally { setLang('de'); }
  });
});
