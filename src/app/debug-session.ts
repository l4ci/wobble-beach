import { BUILD_ID } from '../config/build';
import type { DebugApi } from './debug-hook';
import { profileChannel, type ChannelProfile } from '../net/channel-profile';

declare global {
  interface Window { __wbDebug?: DebugApi }
}

type Fixture = 'flight' | 'set-break';

/**
 * Everything the visual and engine harnesses change through `?wbdebug=1`: the build id, the simulated link and
 * the online match fixture, plus the signaling and ICE overrides of the engine app harness. Outside debug mode
 * (always, in a build made without `WB_DEBUG_HOOK=1`) every value is inert, so bootstrap reads the query in one place instead of at each use.
 */
export function createDebugSession(search: string, dev: boolean = import.meta.env.DEV, hook: boolean = dev || __WB_DEBUG_HOOK__) {
  const query = new URLSearchParams(search);
  // `hook` is a build-time constant: a production build is made without it, so no URL can turn the hook on.
  const on = hook && query.get('wbdebug') === '1';
  const signal = on ? query.get('wbsignal') : null;
  // Release builds honour the override only for a loopback target, so a shared link cannot redirect signaling.
  const signalOk = signal !== null && signal !== '' && (dev || isLoopbackWs(signal));
  const watch = on ? query.get('wbwatch') : null;
  let build: string | null = null;
  let fixture: Fixture | null = null;
  let link: ChannelProfile = { delayMs: 0, stallMs: 0, every: 0 };
  let api: DebugApi | null = null;
  return {
    on,
    /** A fixed seed keeps cosmetic visual fixtures reproducible without drawing from mathRng. */
    botSeed: on ? 279 : undefined,
    /** Crypto-based runtime scenery needs a separate pin from the harness Math.random. */
    scenerySeed: on ? 279 : undefined,
    /** Test hook for the visual scenarios: publishes the API as `window.__wbDebug`; installs nothing outside debug mode. */
    install(debugApi: DebugApi, target: Window): void { if (on) target.__wbDebug = api = debugApi; },
    /** Adds members that exist only after `install` (once their screens are mounted); no-op while not installed. */
    attach(extra: Partial<DebugApi>): void { if (api) Object.assign(api, extra); },
    setBuild: (id: string | null): void => { build = id; },
    setLink: (profile: ChannelProfile): void => { link = { ...profile }; },
    setFixture: (value: Fixture | null): void => { fixture = value; },
    build: (): string => build ?? BUILD_ID,
    fixture: (): Fixture | null => fixture,
    /** Wraps the data channel with the simulated link; undefined outside debug mode. */
    profileChannel: on ? (channel: Parameters<typeof profileChannel>[0]) => profileChannel(channel, {
      now: () => performance.now(), profile: () => link,
      schedule: (ms: number, fn: () => void) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); },
    }) : undefined,
    /** `wbwatch=on|off` (#2895): this side sends the live stream without a spectator, or never; null follows the server. */
    watch: watch === 'on' ? true : watch === 'off' ? false : null,
    /** The engine harness owns only signaling, with no API at the page origin: its ICE list stays STUN-only. */
    stunOnlyIce: signalOk,
    /** Tests start their own signaling server on another port; a page link must never redirect the signaling. */
    signalUrl: signalOk ? signal : null,
  };
}

function isLoopbackWs(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'ws:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  } catch { return false; }
}
