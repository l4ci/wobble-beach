import { BUILD_ID } from '../config/build';
import { profileChannel, type ChannelProfile } from '../net/channel-profile';

type Fixture = 'flight' | 'set-break';

/**
 * Everything the visual and engine harnesses change through `?wbdebug=1`: the build id, the simulated link and
 * the online match fixture, plus the signaling and ICE overrides of the engine app harness. Outside debug mode
 * every value is inert, so bootstrap reads the query in one place instead of at each use.
 */
export function createDebugSession(search: string) {
  const query = new URLSearchParams(search);
  const on = query.get('wbdebug') === '1';
  let build: string | null = null;
  let fixture: Fixture | null = null;
  let link: ChannelProfile = { delayMs: 0, stallMs: 0, every: 0 };
  return {
    on,
    /** A fixed seed keeps cosmetic visual fixtures reproducible without drawing from mathRng. */
    botSeed: on ? 279 : undefined,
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
    /** The engine harness owns only signaling, with no API at the page origin: its ICE list stays STUN-only. */
    stunOnlyIce: on && query.has('wbsignal'),
    /** Tests start their own signaling server on another port; a page link must never redirect the signaling. */
    signalUrl: (on && query.get('wbsignal')) || null,
  };
}
