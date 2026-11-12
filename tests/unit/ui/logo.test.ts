import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOGO_HTML, LOGO_CLICK_GOAL, createClickCounter, SPIN, bindLogoSpin, kickSpin, letterTilt, logoHtml, spinStep } from '../../../src/ui/components/logo';

describe('logoHtml', () => {
  it('gives a second logo its own ball and clip ids', () => {
    const html = logoHtml('ob-logo-ball', 'wb-ob');
    expect(html).toContain('id="ob-logo-ball"');
    expect(html).not.toContain('m-logo-ball');
    expect(html).not.toContain('wb-logo-');
    expect(html).toContain('role="img" aria-label="Wobble Beach"');
  });
});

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
    const frames: ((now: number) => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => frames.push(f));
    let onDown: ((e: { stopPropagation(): void }) => void) | undefined;
    let upHandler: (() => void) | undefined, upOnce = false, upAdds = 0;
    const spin = { style: {} as Record<string, string> };
    const ball = {
      style: {} as Record<string, string>, querySelector: () => spin,
      addEventListener: (t: string, h: never, o?: { once?: boolean }) => {
        if (t === 'pointerdown') onDown = h;
        if (t === 'pointerup') { upAdds++; upOnce = !!o?.once; upHandler = h; }
      },
    };
    const root = { querySelector: () => ball } as unknown as HTMLElement;
    const onRelease = vi.fn();
    bindLogoSpin(root, onKick, onRelease);
    // Loslassen: ein once-Listener feuert höchstens einmal, dann entfernt ihn der Browser.
    const release = () => { if (upHandler) { const h = upHandler; if (upOnce) upHandler = undefined; h(); } };
    return { onKick, onRelease, frames, ball, spin, upAdds: () => upAdds, release, tap: () => onDown!({ stopPropagation() {} }) };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('jeder Tap ruft den Ton-Rückruf auf', () => {
    const { onKick, tap } = setup();
    tap(); tap();
    expect(onKick).toHaveBeenCalledTimes(2);
  });

  it('Spin und Pop bleiben: Tap startet die Frame-Schleife, Drehung und Skalierung ändern sich', () => {
    const { ball, spin, frames, tap } = setup();
    tap();
    expect(frames).toHaveLength(1);
    frames[0](performance.now() + 16);
    expect(spin.style.transform).toMatch(/^rotate\(/);
    expect(Number(ball.style.scale)).toBeGreaterThan(1);
  });

  it('Loslassen entsperrt einmalig; weitere Taps fügen keinen Listener hinzu', () => {
    const { onRelease, upAdds, release, tap } = setup();
    tap(); release();
    expect(onRelease).toHaveBeenCalledTimes(1);
    tap(); release();
    expect(onRelease).toHaveBeenCalledTimes(1);
    expect(upAdds()).toBe(1);
  });
});

describe('Logo-Ball-Klickzähler (#938)', () => {
  it('meldet genau einmal beim 12. Klick und zählt danach nicht weiter', () => {
    const reached = vi.fn(), c = createClickCounter(LOGO_CLICK_GOAL, reached);
    expect(LOGO_CLICK_GOAL).toBe(12);
    for (let i = 0; i < 11; i++) c.hit();
    expect(reached).not.toHaveBeenCalled();
    c.hit(); c.hit(); c.hit();
    expect(reached).toHaveBeenCalledTimes(1);
  });
  it('reset beginnt einen neuen Menübesuch', () => {
    const reached = vi.fn(), c = createClickCounter(12, reached);
    for (let i = 0; i < 11; i++) c.hit();
    c.reset();
    for (let i = 0; i < 11; i++) c.hit();
    expect(reached).not.toHaveBeenCalled();
  });
});
