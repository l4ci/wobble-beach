import { isCompleteLang, FALLBACK_LANG } from '@wobble/shared/languages';
import type { PushPayload, PushSwitch, PushType } from '@wobble/shared';
import { PUSH_COPY } from './push-copy';
import type { PushRow, PushStore } from './push-store';
import type { PushSendOptions, SendPush } from './web-push';

/** Sends that run at once, and messages that may wait; one over that is dropped. */
export const PUSH_PARALLEL = 8, PUSH_QUEUE_MAX = 500;
/** Seats of opened rooms that are remembered, and for how long. */
export const PUSH_HOSTS_MAX = 5_000, PUSH_HOST_MS = 60 * 60_000;
/** Remembered "already told" keys. */
const TOLD_MAX = 20_000;
export const PUSH_QUIET_FROM = 22, PUSH_QUIET_TO = 8;

interface Kind extends PushSendOptions { switch: PushSwitch | null; /** The same sender or room is told once within this time. */ once: number }
const DAY = 86_400;
/** Per type: its switch, how long it is worth delivering, and its limit. */
const KINDS: Record<PushType, Kind> = {
  invite: { switch: 'invite', ttl: 180, urgent: true, once: 0 },
  ready: { switch: 'ready', ttl: 180, urgent: true, once: PUSH_HOST_MS },
  'friend-request': { switch: 'friend', ttl: DAY, urgent: false, once: DAY * 1000 },
  'friend-accepted': { switch: 'friend', ttl: DAY, urgent: false, once: DAY * 1000 },
  'tournament-start': { switch: 'tournament', ttl: 180, urgent: true, once: 0 },
  'tournament-turn': { switch: 'tournament', ttl: 180, urgent: true, once: 0 },
  test: { switch: null, ttl: 60, urgent: true, once: 0 },
};

/** `name`: the other player. `url`: the relative address a tap opens. */
export interface PushNote { type: PushType; name?: string; path: string }

/** What the server knows of an open game. */
export interface PushPresence { watching(accountId: string): boolean; inMatch(accountId: string): boolean }

export interface Push {
  readonly enabled: boolean;
  readonly publicKey: string | undefined;
  /**
   * The message `note` for `accountId`, ready to be sent by the returned function; null when the account gets none now (no
   * keys, the game is open or in a match, no device wants it, quiet hours, told before). `from` is what the limit counts.
   * Never throws.
   */
  plan(accountId: string, note: PushNote, from?: string): Promise<(() => void) | null>;
  /** `plan` and send; true when a message went out. */
  notify(accountId: string, note: PushNote, from?: string): Promise<boolean>;
  /** "Send a test": to this device whatever its switches and the hour say. */
  test(row: PushRow): void;
  /** `accountId` opened the room whose host seat is `seat`. */
  hosting(seat: string, accountId: string): void;
  /** A guest joined the room `code` with the host seat `seat`. */
  guestJoined(seat: string, code: string): Promise<boolean>;
  /** Waits until the queue is empty (tests and shutdown). */
  idle(): Promise<void>;
}

/** 22:00 to 8:00 in the stored time zone; an unknown zone counts as UTC. */
export function isQuiet(timeZone: string, now: number): boolean {
  const hourIn = (zone: string): number => Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now));
  let hour: number;
  try { hour = hourIn(timeZone); } catch { hour = hourIn('UTC'); }
  return hour >= PUSH_QUIET_FROM || hour < PUSH_QUIET_TO;
}

export function payloadOf(lang: string, { type, name = '', path }: PushNote): PushPayload {
  const [title, body] = PUSH_COPY[isCompleteLang(lang) ? lang : FALLBACK_LANG][type];
  return { type, title, body: body.replace('{name}', () => name), url: path };
}

export interface PushOptions {
  store: PushStore;
  now(): number;
  presence: PushPresence;
  /** Absent without keys: the feature is off. */
  web?: { publicKey: string; send: SendPush };
}

export function createPush({ store, now, presence, web }: PushOptions): Push {
  const told = new Map<string, number>();
  const hosts = new Map<string, { account: string; until: number }>();
  const queue: (() => Promise<void>)[] = [];
  let running = 0, waiting: (() => void)[] = [];
  /** Oldest first out, so neither table grows without a bound. */
  const remember = <V>(map: Map<string, V>, key: string, value: V, max: number): void => {
    map.delete(key);
    map.set(key, value);
    if (map.size > max) map.delete(map.keys().next().value!);
  };
  const pump = (): void => {
    while (running < PUSH_PARALLEL && queue.length) {
      running++;
      void queue.shift()!().catch(() => { console.warn(JSON.stringify({ event: 'push-failed' })); }).finally(() => { running--; pump(); });
    }
    if (!running && !queue.length) { for (const done of waiting) done(); waiting = []; }
  };
  const enqueue = (row: PushRow, note: PushNote): void => {
    if (!web || queue.length >= PUSH_QUEUE_MAX) return;
    const { ttl, urgent } = KINDS[note.type];
    queue.push(async () => {
      const result = await web.send(row, JSON.stringify(payloadOf(row.lang, note)), { ttl, urgent });
      if (result === 'gone') await store.drop(row.endpoint);
      else if (result === 'ok') await store.touch(row.endpoint, now());
    });
    pump();
  };
  const plan: Push['plan'] = async (accountId, note, from) => {
    const kind = KINDS[note.type];
    const open = (): boolean => presence.watching(accountId) || presence.inMatch(accountId);
    if (!web || open()) return null;
    const key = kind.once && from !== undefined ? `${accountId} ${note.type} ${from}` : null;
    if (key && (told.get(key) ?? 0) > now()) return null;
    let rows: PushRow[];
    try { rows = await store.list(accountId); } catch { console.warn(JSON.stringify({ event: 'push-plan-failed' })); return null; }
    // A tournament that the player is in is the one exception to the quiet hours.
    const wanted = rows.filter(r => r.settings.enabled && (!kind.switch || r.settings.types[kind.switch])
      && (kind.switch === 'tournament' || !r.settings.quiet || !isQuiet(r.timeZone, now())));
    if (!wanted.length || open()) return null;
    return () => {
      if (key) remember(told, key, now() + kind.once, TOLD_MAX);
      for (const row of wanted) enqueue(row, note);
    };
  };
  const notify: Push['notify'] = async (accountId, note, from) => {
    const send = await plan(accountId, note, from);
    send?.();
    return send !== null;
  };
  return {
    enabled: !!web,
    publicKey: web?.publicKey,
    plan,
    notify,
    test: row => { enqueue(row, { type: 'test', path: '/' }); },
    hosting(seat, accountId) { if (web) remember(hosts, seat, { account: accountId, until: now() + PUSH_HOST_MS }, PUSH_HOSTS_MAX); },
    async guestJoined(seat, code) {
      const host = hosts.get(seat);
      return !!host && host.until > now() && notify(host.account, { type: 'ready', path: '/#push=ready' }, code);
    },
    idle: () => new Promise<void>(done => { if (!running && !queue.length) done(); else waiting.push(done); }),
  };
}
