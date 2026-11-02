import { TILT_DEAD_DEG, TILT_FULL_DEG } from '../config/constants';
import { usesTilt } from './devices';
import type { InputCore, TiltPermission } from './types';

export type { TiltPermission } from './types';

export interface TiltEvent { beta: number | null; gamma: number | null }
/** Ereignisquelle des Adapters; im Browser `deviceorientation`/`visibilitychange`/`screen.orientation`, im Test ein Fake. */
export interface TiltSource {
  onOrientation(cb: (e: TiltEvent) => void): void;
  onVisible(cb: () => void): void;
  orientation(): string;
  /** nur iOS (`DeviceOrientationEvent.requestPermission`); fehlt es, gilt die Berechtigung als erteilt */
  requestPermission?: () => Promise<'granted' | 'denied'>;
}
export interface TiltAdapter {
  /** Einmal pro Tick: setzt `axis` der Tilt-Seiten aus dem zuletzt gemeldeten Winkel. */
  poll(): void;
  /** Wird Seite `side` gerade per Neigung gesteuert (Gerät gewählt und Berechtigung erteilt)? */
  has(side: number): boolean;
  permission(): TiltPermission;
  /** Muss aus einem Klick-Handler laufen (iOS). Liefert, ob die Neigung nun nutzbar ist. */
  request(): Promise<boolean>;
  /** Aktuelle Haltung wird zur Neutrallage. */
  recalibrate(): void;
  /** Tilt wurde abgelehnt: die Seite fällt auf Touch zurück. */
  denied(): boolean;
}

const PLAYING = ['countdown', 'serve', 'play', 'point', 'setend'];

/**
 * Neigungswinkel nach Bildschirmausrichtung. Im Querformat kippt beta die Figur nach links/rechts, im Hochformat gamma;
 * `*-secondary` ist um 180° gedreht, das Vorzeichen kehrt sich um. (Vorzeichentabelle aus der Spezifikation, nicht am Gerät geprüft.)
 */
export function tiltAngle(e: TiltEvent, orientation: string): number | null {
  const landscape = orientation.startsWith('landscape');
  const v = landscape ? e.beta : e.gamma;
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  return orientation.endsWith('secondary') ? -v : v;
}

/** Achsenwert [-1, 1] aus Winkel und Neutrallage: Totzone, dann linear bis zum Vollausschlag. */
export function tiltAxis(angleDeg: number, neutralDeg: number): number {
  const d = angleDeg - neutralDeg, a = Math.abs(d);
  return a < TILT_DEAD_DEG ? 0 : Math.sign(d) * Math.min(1, (a - TILT_DEAD_DEG) / (TILT_FULL_DEG - TILT_DEAD_DEG));
}

export function createTilt(
  core: Pick<InputCore, 'host' | 'inputs'>,
  source: TiltSource,
  onPermission: (s: TiltPermission) => void = () => {},
): TiltAdapter {
  const { host, inputs } = core;
  let angle: number | null = null;     // letzter Rohwinkel seit der letzten Neutrallagen-Rücksetzung
  let neutral: number | null = null;   // null = das nächste Ereignis ist die Neutrallage
  let perm: TiltPermission = source.requestPermission ? 'needed' : 'granted';
  let lastPhase = host.phase(), lastOrientation = source.orientation();

  function reset(): void { angle = null; neutral = null; }
  function setPerm(p: TiltPermission): void { if (p !== perm) { perm = p; onPermission(p); } }

  source.onOrientation(e => {
    const a = tiltAngle(e, source.orientation());
    if (a === null) return;
    angle = a;
    if (neutral === null) neutral = a;
  });
  source.onVisible(reset);

  function poll(): void {
    const phase = host.phase(), o = source.orientation();
    if ((phase === 'countdown' && lastPhase !== 'countdown') || o !== lastOrientation) { neutral = angle; }
    lastPhase = phase; lastOrientation = o;
    if (perm !== 'granted' || host.menuOpen()) return;
    for (let i = 0; i < 2; i++) {
      if (!usesTilt(host.env, i)) continue;
      inputs[i].axis = angle === null || neutral === null ? 0 : tiltAxis(angle, neutral);
    }
  }
  async function request(): Promise<boolean> {
    if (perm === 'granted') return true;
    if (!source.requestPermission) { setPerm('granted'); return true; }
    let r: 'granted' | 'denied' = 'denied';
    try { r = await source.requestPermission(); } catch { r = 'denied'; }
    setPerm(r);
    return r === 'granted';
  }
  return {
    poll,
    has: side => perm === 'granted' && usesTilt(host.env, side),
    permission: () => perm,
    request,
    recalibrate() { neutral = angle; },
    denied: () => perm === 'denied',
  };
}

/** Browser-Quelle: `deviceorientation`, Sichtbarkeit, `screen.orientation`; iOS-Berechtigung nur, wenn die API existiert. */
export function browserTiltSource(): TiltSource {
  const doe = (typeof DeviceOrientationEvent === 'undefined' ? undefined : DeviceOrientationEvent) as unknown as { requestPermission?: () => Promise<'granted' | 'denied' | 'default'> } | undefined;
  return {
    onOrientation: cb => addEventListener('deviceorientation', e => cb({ beta: e.beta, gamma: e.gamma })),
    onVisible: cb => document.addEventListener('visibilitychange', () => { if (!document.hidden) cb(); }),
    orientation: () => screen.orientation?.type ?? (innerWidth > innerHeight ? 'landscape-primary' : 'portrait-primary'),
    requestPermission: typeof doe?.requestPermission === 'function' ? async () => ((await doe.requestPermission!()) === 'granted' ? 'granted' : 'denied') : undefined,
  };
}
