import { describe, expect, it, vi } from 'vitest';
import { applyModeDefaults, controlHelpText } from '../../../src/ui/mode-defaults';

function env(over: { mode?: string; two?: boolean; profile?: { id: string } | null; devs?: string[]; hasFine?: boolean; coop0?: unknown } = {}) {
  const session = { mode: over.mode ?? 'bot', profile: over.profile ?? null, coopProf: [over.coop0 ?? undefined, undefined], devs: over.devs ?? ['auto', 'auto'] };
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
  it('zwei Menschen: Coop-Profile und getrennte Geräte', () => {
    const { e, calls, session } = env({ mode: 'coop', two: true, hasFine: true, devs: ['auto', 'auto'] });
    applyModeDefaults(e);
    expect(calls).toEqual(['coop']);
    expect(new Set(session.devs).size).toBe(2);
  });
  it('ohne Maus/Tastatur fällt Gerät 1 auf auto zurück, Touch und Neigung bleiben', () => {
    const a = env({ hasFine: false, devs: ['keys', 'auto'] }); applyModeDefaults(a.e); expect(a.session.devs[0]).toBe('auto');
    const b = env({ hasFine: false, devs: ['touch', 'auto'] }); applyModeDefaults(b.e); expect(b.session.devs[0]).toBe('touch');
    const c = env({ hasFine: false, devs: ['tilt', 'auto'] }); applyModeDefaults(c.e); expect(c.session.devs[0]).toBe('tilt');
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
