import { emptyInputPreferences } from '../../../src/profile/input-selection';
import { describe, expect, it, vi } from 'vitest';
import { applyModeDefaults, controlHelpText } from '../../../src/ui/mode-defaults';
import { setLang, t } from '../../../src/i18n';
import { DEFAULT_BINDINGS, cloneBindings } from '../../../src/config/bindings';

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
  it('Einzelspieler mit Profil übernimmt das Profil auf Spieler 1 und frischt den Hinweis auf', () => {
    const { e, calls, refreshHelp } = env({ profile: { id: 'a' } });
    applyModeDefaults(e);
    expect(calls).toEqual(['p1', 'colors']);
    expect(refreshHelp).toHaveBeenCalledOnce();
  });

  it('löst die Farben nach dem Profil neu auf, ohne neu zu würfeln (#511)', () => {
    const { e, calls } = env({ profile: { id: 'a' } });
    applyModeDefaults(e);
    expect(calls.indexOf('colors')).toBeGreaterThan(calls.indexOf('p1'));
    expect(calls).not.toContain('colors!');
  });
  it('lässt die Farben im Turnier, bei Bot gegen Bot und online unangetastet (#511)', () => {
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
  const base = { mode: 'bot', two: false, touchJump: 'tap', device0: 'auto', tiltDenied: false, bindings: DEFAULT_BINDINGS };
  it('keeps the default lines while the keyboard sets are unchanged, names rebound keys otherwise (#838)', () => {
    expect(controlHelpText(base).kb).toBe(t('menu.help.kb.solo'));
    expect(controlHelpText({ ...base, two: true }).kb).toBe(t('menu.help.kb.two'));
    const b = cloneBindings(DEFAULT_BINDINGS); b.wasd.jump = 'KeyJ';
    const keys = { wasdMove: 'A D', wasdJump: `J ${t('menu.ctrl.space')}`, arrowsMove: '← →', arrowsJump: '↑' };
    expect(controlHelpText({ ...base, bindings: b }).kb).toBe(t('menu.help.kb.solo.custom', keys));
    expect(controlHelpText({ ...base, two: true, bindings: b }).kb).toBe(t('menu.help.kb.two.custom', keys));
    expect(controlHelpText({ ...base, two: true, bindings: b }).kb).toContain('J');
    // A rebound gamepad changes no keyboard line.
    const pad = cloneBindings(DEFAULT_BINDINGS); pad.pad.jump = 2;
    expect(controlHelpText({ ...base, bindings: pad }).kb).toBe(t('menu.help.kb.solo'));
  });
  it('Turnier und Bot gegen Bot', () => {
    expect(controlHelpText({ ...base, mode: 'tournament' }).kb).toContain('Turnier');
    expect(controlHelpText({ ...base, mode: 'bots' }).touch).toBe('Bot gegen Bot – Menü-Button pausiert.');
  });
  it('Neigung nur, solange nicht verweigert', () => {
    expect(controlHelpText({ ...base, device0: 'tilt' }).touch).toContain('kippen');
    expect(controlHelpText({ ...base, device0: 'tilt', tiltDenied: true }).touch).toContain('Linke Hälfte');
  });
  it('zwei Menschen und Stick-Sprung', () => {
    expect(controlHelpText({ ...base, two: true }).kb).toContain('P1');
    expect(controlHelpText({ ...base, two: true, touchJump: 'stick' }).touch).toContain('nach oben ziehen');
    expect(controlHelpText({ ...base, touchJump: 'tap', touchFixed: false }).touch).toContain('Rechte Hälfte');
  });
  it.each(['de', 'en'] as const)('explains whole-screen solo stick starts and stick-only jumps in %s (#429)', lang => {
    setLang(lang);
    try {
      for (const touchFixed of [true, false]) {
        const help = controlHelpText({ ...base, touchJump: 'stick', touchFixed }).touch;
        expect(help).toContain(lang === 'de' ? 'Überall auf dem Bildschirm' : 'Anywhere on the screen');
        expect(help).toContain(lang === 'de' ? 'Nur Stick nach oben' : 'Only stick up');
        expect(help).not.toMatch(/Tippen|tap|Zweiter Finger|Second finger/);
      }
    } finally { setLang('de'); }
  });
});
