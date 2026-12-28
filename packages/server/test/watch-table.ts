import { createHash } from 'node:crypto';
import { CUSTOM_DEFAULT, type WatchAsk, type WatchHead, type WatchPlayerMsg, type WatchServerMsg } from '@wobble/shared';
import { encodeInputBody, FRAME_RECORD_BYTES, writeFrameRecord, type FramePair } from '@wobble/shared/match';
import type { Member, RoomView } from '../src/rooms';
import { createWatchHub, type Viewer } from '../src/watch';

// One running match straight on the watch hub (#2895), without sockets.
const look = (name: string) => ({ name, country: 'DE', color: 'orange', ball: 'ball:logo', skin: { id: 'classic', parts: [] } });
export const rules = { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1, level: 1, ballR: 22, maxTouches: 3 } as const;
export const head: WatchHead = { seed: 7, sim: 7, rules, daytime: 'noon', seasons: [], looks: [look('Anna'), look('Ben')] };
const idle = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
export const frames = (n: number): FramePair[] => Array.from({ length: n }, () => [idle, idle]);
export const digest = (n: number): string => {
  const bytes = new DataView(new ArrayBuffer(n * 2 * FRAME_RECORD_BYTES));
  frames(n).flat().forEach((f, i) => { writeFrameRecord(bytes, i * FRAME_RECORD_BYTES, f); });
  return createHash('sha256').update(new Uint8Array(bytes.buffer)).digest('hex');
};

type Side = 'host' | 'guest';
/** A running match on the hub: `asked` and `told` hold what each side heard. */
export function table(options: { showsStatus?: (account: string) => Promise<boolean>; friends?: Record<string, string[]>; perMatch?: number; kind?: RoomView['kind']; tour?: string } = {}) {
  let now = 0;
  const hub = createWatchHub({ now: () => now, perMatch: options.perMatch ?? 9, total: 9, player: async account => ({ showStatus: await (options.showsStatus?.(account) ?? true), friends: options.friends?.[account] ?? [] }) });
  const asked: Record<Side, WatchAsk[]> = { host: [], guest: [] };
  /** The numbers of spectators each side was told, one per message. */
  const told: Record<Side, number[]> = { host: [], guest: [] };
  const member = (role: Side): Member => ({ send: m => { if (m.t === 'watch') asked[role].push(m); else if (m.t === 'viewers') told[role].push(m.n); } });
  const host = member('host'), guest = member('guest');
  const room = (over: Partial<RoomView> = {}): void => { hub.room('CODE', { host, guest, running: true, kind: options.kind === undefined ? 'quick' : options.kind, seats: { host: 's1', guest: 's2' }, tour: options.tour, ...over }); };
  room();
  const say = (from: Member, msg: WatchPlayerMsg): void => { hub.receive('CODE', from, msg); };
  const heads = (over: Partial<WatchHead> = {}, signedIn = false): void => { for (const m of [host, guest]) say(m, { t: 'watch-head', signedIn: signedIn && m === host, head: { ...head, ...over } }); };
  heads();
  const inputs = (from: number, n: number, side: Side = 'host'): void => { say(side === 'host' ? host : guest, { t: 'watch-inputs', from, n, body: encodeInputBody(frames(n)) }); };
  const check = (from: number, n: number, side: Side = 'guest', sha = digest(n)): void => { say(side === 'host' ? host : guest, { t: 'watch-check', from, n, digest: sha }); };
  return {
    hub, host, guest, asked, told, room, say, heads, inputs, check,
    /** The same ticks from both sides. */
    both(from: number, n: number): void { inputs(from, n); check(from, n); },
    /** `ms` of time at once, then with the server's own rhythm. */
    skip(ms: number): void { now += ms; hub.pump(); },
    pass(ms: number): void { for (const end = now + ms; now < end;) { now = Math.min(end, now + 250); hub.pump(); } },
    running: () => hub.list(7).running, id: () => hub.list(7).matches[0]!.id,
  };
}
export function viewer() {
  const got: WatchServerMsg[] = [];
  const state = { closed: false };
  const v: Viewer = { send: raw => { got.push(JSON.parse(raw) as WatchServerMsg); }, buffered: 0, close: () => { state.closed = true; } };
  /** How far the inputs go that this spectator has, or null for a gap or a tick twice. */
  const ticks = (): number | null => got.reduce<number | null>((n, m) => (m.t === 'match' ? 0 : m.t !== 'inputs' ? n : m.from === n ? n + m.n : null), 0);
  return { v, got, state, ticks, kinds: () => got.map(m => m.t) };
}
