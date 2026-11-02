import { emptyInputPreferences } from '../../../src/profile/input-selection';
import { describe, expect, it, vi } from 'vitest';
import { applyModeDefaults, controlHelpText } from '../../../src/ui/mode-defaults';

function env(over: { mode?: string; two?: boolean; profile?: { id: string } | null; devs?: string[]; hasFine?: boolean; coop0?: unknown } = {}) {
  const session = { inputPreferences: emptyInputPreferences(), mode: over.mode ?? 'bot', profile: over.profile ?? null, coopProf: [over.coop0 ?? undefined, undefined], devs: over.devs ?? ['auto', 'auto'] };
  const calls: string[] = [];
  const e = {
    session, hasFine: over.hasFine ?? true, twoHumans: () => over.two ?? false,
    applyProfileToPlayer1: () => { calls.push('p1'); }, applyCoopProfiles: () => { calls.push('coop'); }, refreshHelp: vi.fn(),
  };
  return { e: e as never, session, calls, refreshHelp: e.refreshHelp };
}

describe('applyModeDefaults (#162 AC-2)', () => {
  it('Einzelspieler mit Profil übernimmt das Profil auf Spieler 1 und frischt den Hinweis auf', () => {
    const { e, calls, refreshHelp } = env({ profile: { id: 'a' } });
    applyModeDefaults(e);
    expect(calls).toEqual(['p1']);
    expect(refreshHelp).toHaveBeenCalledOnce();
  });
  it('two people keep the same first input until they explicitly resolve it', () => {
    const { e, calls, session } = env({ mode: '2p', two: true, hasFine: true, devs: ['auto', 'auto'] });
    applyModeDefaults(e);
    expect(calls).toEqual(['coop']);
    expect(session.devs).toEqual(['mouse', 'mouse']);
  });
  it('mobile defaults to Touch while explicit solo preferences survive mode changes', () => {
    const a = env({ hasFine: false }); applyModeDefaults(a.e); expect(a.session.devs[0]).toBe('touch');
    const b = env({ hasFine: false }); b.session.inputPreferences.choices.guest = ['tilt'];
    applyModeDefaults(b.e); expect(b.session.devs[0]).toBe('tilt');
    expect(b.session.inputPreferences.choices.guest).toEqual(['tilt']);
  });
});

describe('controlHelpText', () => {
  const base = { mode: 'bot', two: false, touchJump: 'tap', device0: 'auto', tiltDenied: false };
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
  });
});
