import { DEFAULT_TILT_SENSITIVITY, TILT_DEAD_DEG, TILT_FULL_DEG } from '../config/constants';
import { usesTilt } from './devices';
import { sourceInputs, type InputCore, type TiltPermission } from './types';

export type { TiltPermission } from './types';

export interface TiltEvent { beta: number | null; gamma: number | null }
/** Event source of the adapter; in the browser `deviceorientation`/`visibilitychange`/`screen.orientation`, in tests a fake. */
export interface TiltSource {
  onOrientation(cb: (e: TiltEvent) => void): void;
  onVisible(cb: () => void): void;
  /** The window loses or gains focus (also without visibilitychange) */
  onFocus(cb: () => void): void;
  orientation(): string;
  /** iOS only (`DeviceOrientationEvent.requestPermission`); if absent, permission counts as granted */
  requestPermission?: () => Promise<'granted' | 'denied'>;
}
export interface TiltAdapter {
  /** Once per tick: sets `axis` of the tilt sides from the last reported angle. */
  poll(): void;
  /** Is side `side` currently steered by tilt (device chosen and permission granted)? */
  has(side: number): boolean;
  permission(): TiltPermission;
  /** Must run from a click handler (iOS). Returns whether tilt is now usable. */
  request(): Promise<boolean>;
  /** The current holding angle becomes neutral. */
  recalibrate(): void;
  /** Tilt was denied: the side falls back to touch. */
  denied(): boolean;
}

/**
 * Tilt angle by screen orientation. In landscape beta tilts the figure left/right, in portrait gamma;
 * `*-secondary` is rotated by 180°, so the sign flips. (Sign table from the spec, not checked on a device.)
 */
export function tiltAngle(e: TiltEvent, orientation: string): number | null {
  const landscape = orientation.startsWith('landscape');
  const v = landscape ? e.beta : e.gamma;
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  return orientation.endsWith('secondary') ? -v : v;
}

/** Higher sensitivity shortens the travel after the unchanged dead zone; 5 gives exactly 15°. */
export function tiltFullDeg(sensitivity: number): number {
  return TILT_DEAD_DEG + (TILT_FULL_DEG - TILT_DEAD_DEG) * DEFAULT_TILT_SENSITIVITY / sensitivity;
}

/** Axis value [-1, 1] from angle and neutral: dead zone, then linear up to full deflection. */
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
  let angle: number | null = null;     // last angle in the current orientation, since the last neutral reset
  let neutral: number | null = null;   // null = the next event is the neutral
  let perm: TiltPermission = source.requestPermission ? 'needed' : 'granted';
  let lastPhase = host.phase(), lastOrientation = source.orientation();

  function reset(): void { angle = null; neutral = null; }
  // 'denied' is reported every time: a retry must show the hint too
  function setPerm(p: TiltPermission): void { if (p !== perm || p === 'denied') { perm = p; onPermission(p); } }

  // A rotated orientation voids angle and neutral (different reading, different axis): the next event is the zero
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
    else if (lastPhase === 'paused' && phase !== 'paused') reset();   // back from pause: the current holding angle counts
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

/** Browser source: `deviceorientation`, visibility, `screen.orientation`; iOS permission only when the API exists. */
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
