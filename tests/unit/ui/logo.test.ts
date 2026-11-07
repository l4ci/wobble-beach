import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOGO_HTML, SPIN, bindLogoSpin, kickSpin, letterTilt, spinStep } from '../../../src/ui/components/logo';

describe('Menü-Logo', () => {
  it('nennt den Namen nur einmal für Screenreader, Buchstaben sind dekorativ', () => {
    expect(LOGO_HTML).toContain('role="img" aria-label="Wobble Beach"');
    expect(LOGO_HTML.match(/class="w /g)).toHaveLength(2);
    expect(LOGO_HTML.match(/aria-hidden="true"/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it('ersetzt das O in WOBBLE durch den Ball, ohne Tagline', () => {
    const letters = [...LOGO_HTML.matchAll(/data-t="(.)"/g)].map(m => m[1]).join('');
    expect(letters).toBe('WBBLEBEACH');
    expect(LOGO_HTML.match(/id="m-logo-ball"/g)).toHaveLength(1);
    expect(LOGO_HTML).not.toContain('<small');
  });

  it('verdreht Buchstaben dezent (höchstens ±3,5°)', () => {
    const tilts = [0, 1, 2, 3, 4, 5].map(letterTilt);
    expect(tilts).toEqual([-3.5, -0.7, 2.1, -2.8, 0, 2.8]);
    expect(Math.max(...tilts.map(Math.abs))).toBeLessThanOrEqual(3.5);
  });
});

describe('Ball-Drall', () => {
  it('jeder Klick addiert Tempo bis zur Obergrenze', () => {
    expect(kickSpin(0)).toBe(SPIN.kick);
    expect(kickSpin(kickSpin(0))).toBe(2 * SPIN.kick);
    expect(kickSpin(SPIN.max)).toBe(SPIN.max);
  });

  it('Reibung bremst bis zum Stillstand', () => {
    let v = kickSpin(0), steps = 0;
    while (v > 0 && steps < 10_000) { const next = spinStep(v, 1 / 60); expect(next).toBeLessThan(v); v = next; steps++; }
    expect(v).toBe(0);
    expect(steps / 60).toBeLessThan(8);   // ein Klick dreht nur wenige Sekunden nach
  });
});

describe('Ball-Tap-Sound (#462)', () => {
  const setup = () => {
    const onKick = vi.fn();
    vi.stubGlobal('requestAnimationFrame', () => 0);
    let onDown: ((e: { stopPropagation(): void }) => void) | undefined;
    const spin = { style: {} };
    const ball = { style: {}, querySelector: () => spin, addEventListener: (t: string, h: typeof onDown) => { if (t === 'pointerdown') onDown = h; } };
    const root = { querySelector: () => ball } as unknown as HTMLElement;
    bindLogoSpin(root, onKick);
    return { onKick, tap: () => onDown!({ stopPropagation() {} }) };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('jeder Tap ruft den Ton-Rückruf auf', () => {
    const { onKick, tap } = setup();
    tap(); tap();
    expect(onKick).toHaveBeenCalledTimes(2);
  });
});
