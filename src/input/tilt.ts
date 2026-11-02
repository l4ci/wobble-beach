import { DEFAULT_TILT_SENSITIVITY, TILT_DEAD_DEG, TILT_FULL_DEG } from '../config/constants';
import { usesTilt } from './devices';
import { sourceInputs, type InputCore, type TiltPermission } from './types';

export type { TiltPermission } from './types';

export interface TiltEvent { beta: number | null; gamma: number | null }
/** Ereignisquelle des Adapters; im Browser `deviceorientation`/`visibilitychange`/`screen.orientation`, im Test ein Fake. */
export interface TiltSource {
  onOrientation(cb: (e: TiltEvent) => void): void;
  onVisible(cb: () => void): void;
  /** Fenster verliert oder gewinnt den Fokus (auch ohne visibilitychange) */
  onFocus(cb: () => void): void;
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

/** Höhere Sensibilität verkürzt den Weg nach der unveränderten Totzone; 5 ergibt exakt 15°. */
export function tiltFullDeg(sensitivity: number): number {
  return TILT_DEAD_DEG + (TILT_FULL_DEG - TILT_DEAD_DEG) * DEFAULT_TILT_SENSITIVITY / sensitivity;
}

/** Achsenwert [-1, 1] aus Winkel und Neutrallage: Totzone, dann linear bis zum Vollausschlag. */
export function tiltAxis(angleDeg: number, neutralDeg: number, fullDeg = TILT_FULL_DEG): number {
  const d = angleDeg - neutralDeg, a = Math.abs(d);
  return a < TILT_DEAD_DEG ? 0 : Math.sign(d) * Math.min(1, (a - TILT_DEAD_DEG) / (fullDeg - TILT_DEAD_DEG));
}

export function createTilt(
  core: Pick<InputCore, 'host' | 'inputs' | 'sources'>,
  source: TiltSource,
  onPermission: (s: TiltPermission) => void = () => {},
): TiltAdapter {
  const { host } = core;
  const inputs = sourceInputs(core, 'tilt');
  let angle: number | null = null;     // letzter Winkel in der aktuellen Ausrichtung, seit der letzten Neutrallagen-Rücksetzung
  let neutral: number | null = null;   // null = das nächste Ereignis ist die Neutrallage
  let perm: TiltPermission = source.requestPermission ? 'needed' : 'granted';
  let lastPhase = host.phase(), lastOrientation = source.orientation();

  function reset(): void { angle = null; neutral = null; }
  // 'denied' wird jedes Mal gemeldet: auch ein erneuter Versuch soll den Hinweis zeigen
  function setPerm(p: TiltPermission): void { if (p !== perm || p === 'denied') { perm = p; onPermission(p); } }

  // Eine gedrehte Ausrichtung entwertet Winkel und Neutrallage (anderer Messwert, andere Achse): das nächste Ereignis ist die Null
  function checkRotation(): void { const o = source.orientation(); if (o !== lastOrientation) { lastOrientation = o; reset(); } }

  source.onOrientation(e => {
    checkRotation();
    const a = tiltAngle(e, lastOrientation);
    if (a === null) return;
    angle = a;
    if (neutral === null) neutral = a;
  });
  source.onVisible(reset);
  source.onFocus(reset);

  function poll(): void {
    const phase = host.phase();
    checkRotation();
    if (phase === 'countdown' && lastPhase !== 'countdown') neutral = angle;
    else if (lastPhase === 'paused' && phase !== 'paused') reset();   // Rückkehr aus der Pause: die Haltung von jetzt zählt
    lastPhase = phase;
    if (perm !== 'granted' || host.menuOpen()) return;
    for (let i = 0; i < 2; i++) {
      if (!usesTilt(host.env, i)) { if (core.sources) inputs[i].axis = 0; continue; }
      inputs[i].axis = angle === null || neutral === null ? 0 : tiltAxis(angle, neutral, tiltFullDeg(host.tiltSensitivity()));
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
    onFocus: cb => { addEventListener('focus', cb); addEventListener('blur', cb); },
    orientation: () => screen.orientation?.type ?? (innerWidth > innerHeight ? 'landscape-primary' : 'portrait-primary'),
    requestPermission: typeof doe?.requestPermission === 'function' ? async () => ((await doe.requestPermission!()) === 'granted' ? 'granted' : 'denied') : undefined,
  };
}
