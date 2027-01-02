import { isCompleteLang, FALLBACK_LANG } from '@wobble/shared/languages';
import { PUSH_REMINDERS, type PushPath, type PushPayload, type PushSwitch, type PushType } from '@wobble/shared';
import { PUSH_COPY, PUSH_TEAM_INVITE } from './push-copy';
import type { PushRow, PushStore } from './push-store';
import type { PushSendOptions, SendPush } from './web-push';

/** Sends that run at once, and messages that may wait; one over that is dropped. */
export const PUSH_PARALLEL = 8, PUSH_QUEUE_MAX = 500;
/** Seats of opened rooms that are remembered, and for how long. */
export const PUSH_HOSTS_MAX = 5_000, PUSH_HOST_MS = 60 * 60_000;
/** Remembered "already told" keys. */
const TOLD_MAX = 20_000;
export const PUSH_QUIET_FROM = 22, PUSH_QUIET_TO = 8;
/** Invites: one message per sender and receiver within this time, so many per pair and hour, and so many per receiver and hour over all senders. */
export const PUSH_INVITE_PAUSE_MS = 180_000, PUSH_INVITES_PER_PAIR_HOUR = 3, PUSH_INVITES_PER_HOUR = 10;
/** "Your game is ready": how long a guest waits after a message, and how many messages one room sends. */
export const PUSH_READY_WAIT_MS = 180_000, PUSH_READY_PER_ROOM = 3;

interface Kind extends PushSendOptions { switch: PushSwitch | null; /** The same sender or room is told once within this time. */ once: number }
const DAY = 86_400;
/** Per type: its switch, how long it is worth delivering, and its limit. */
const KINDS: Record<PushType, Kind> = {
  invite: { switch: 'invite', ttl: 180, urgent: true, once: PUSH_INVITE_PAUSE_MS },
  ready: { switch: 'ready', ttl: 180, urgent: true, once: 0 },
  'friend-request': { switch: 'friend', ttl: DAY, urgent: false, once: DAY * 1000 },
  'friend-accepted': { switch: 'friend', ttl: DAY, urgent: false, once: DAY * 1000 },
  'tournament-start': { switch: 'tournament', ttl: 180, urgent: true, once: 0 },
  'tournament-turn': { switch: 'tournament', ttl: 180, urgent: true, once: 0 },
  // Reminders (#3211): their limits are per device and stored (push-reminders.ts).
  quests: { switch: 'quests', ttl: DAY, urgent: false, once: 0 },
  season: { switch: 'season', ttl: DAY, urgent: false, once: 0 },
  news: { switch: 'news', ttl: DAY, urgent: false, once: 0 },
  playtest: { switch: 'playtest', ttl: DAY, urgent: false, once: 0 },
  test: { switch: null, ttl: 60, urgent: true, once: 0 },
};
const isReminder = (type: PushType): boolean => (PUSH_REMINDERS as readonly string[]).includes(type);

/** `name`: the other player. `url`: the relative address a tap opens. */
/** `team`: an invite to two against two (#3248); the same type, switch and limits, other words. */
export interface PushNote { type: PushType; name?: string; path: PushPath; team?: boolean }

/** What the server knows of an open game. */
export interface PushPresence { watching(accountId: string): boolean; inMatch(accountId: string): boolean }

export interface Push {
  readonly enabled: boolean;
  readonly publicKey: string | undefined;
  /**
   * The message `note` for `accountId`, ready to be sent by the returned function; null when the account gets none now (no
   * keys, the game is open or in a match, no device wants it, quiet hours, told before). `from` is what the limit counts.
   * Never throws. The returned function resolves true when a push service accepted the message.
   */
  plan(accountId: string, note: PushNote, from?: string): Promise<(() => Promise<boolean>) | null>;
  /** `plan` and send; true when a push service accepted it. */
  notify(accountId: string, note: PushNote, from?: string): Promise<boolean>;
  /**
   * A reminder (#3211) to one device: nothing while the player sees or plays the game. `claim` stores that it goes out and
   * runs before the send; false sends nothing. Resolves once the send is done.
   */
  remind(row: PushRow, note: PushNote, claim: () => Promise<boolean>): Promise<void>;
  /** "Send a test": to this device whatever its switches and the hour say. */
  test(row: PushRow): void;
  /** `accountId` opened the room whose host seat is `seat`. */
  hosting(seat: string, accountId: string): void;
  /**
   * A new guest joined the room with the host seat `seat`: a message goes to the host, unless one went out in the last
   * `PUSH_READY_WAIT_MS`. Resolves how long the guest waits for the host; 0 when no message is on its way.
   */
  guestJoined(seat: string): Promise<number>;
  /** Waits until the queue is empty (tests and shutdown). */
  idle(): Promise<void>;
}

/** The time of day in the stored time zone, in seconds; an unknown zone counts as UTC. */
export function localSeconds(timeZone: string, now: number): number {
  const format = (zone: string): string => new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(now);
  let time: string;
  try { time = format(timeZone); } catch { time = format('UTC'); }
  const [h, m, s] = time.split(':').map(Number) as [number, number, number];
  return h * 3600 + m * 60 + s;
}
/** 22:00 to 8:00 in the stored time zone. */
export function isQuiet(timeZone: string, now: number): boolean {
  const t = localSeconds(timeZone, now);
  return t >= PUSH_QUIET_FROM * 3600 || t < PUSH_QUIET_TO * 3600;
}
/** Seconds until the quiet hours start; 0 while they last. */
export const secondsToQuiet = (timeZone: string, now: number): number => isQuiet(timeZone, now) ? 0 : PUSH_QUIET_FROM * 3600 - localSeconds(timeZone, now);

export function payloadOf(lang: string, { type, name = '', path, team }: PushNote): PushPayload {
  const known = isCompleteLang(lang) ? lang : FALLBACK_LANG;
  const [title, body] = team && type === 'invite' ? PUSH_TEAM_INVITE[known] : PUSH_COPY[known][type];
  const named = (text: string): string => text.replace('{name}', () => name);
  return { type, title: named(title), body: named(body), url: path };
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
  const hosts = new Map<string, { account: string; until: number; sent: number; waitUntil: number; sending?: Promise<void> }>();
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
  /** `at`: when the message was due; an urgent one does not live longer for having waited. */
  const enqueue = (row: PushRow, note: PushNote, at = now()): Promise<boolean> => new Promise(accepted => {
    if (!web || queue.length >= PUSH_QUEUE_MAX) { accepted(false); return; }
    const kind = KINDS[note.type];
    queue.push(async () => {
      try {
        let ttl = kind.ttl - (kind.urgent ? Math.floor((now() - at) / 1000) : 0);
        // A friend message does not arrive in the quiet hours of the device, a reminder never at night.
        if (isReminder(note.type) || (kind.switch === 'friend' && row.settings.quiet)) ttl = Math.min(ttl, secondsToQuiet(row.timeZone, now()));
        if (ttl < 1) return;
        const result = await web.send(row, JSON.stringify(payloadOf(row.lang, note)), { ttl, urgent: kind.urgent });
        accepted(result === 'ok');
        if (result === 'gone') await store.drop(row.endpoint);
        else if (result === 'ok') await store.touch(row.endpoint, now());
      } finally { accepted(false); }
    });
    pump();
  });
  /** When invite messages went out in the last hour, by receiver and by `receiver sender`. */
  const invited = new Map<string, number[]>();
  const invitesOf = (key: string): number[] => (invited.get(key) ?? []).filter(at => now() - at < 3_600_000);
  const paused = (accountId: string, note: PushNote, key: string | null, from?: string): boolean =>
    (!!key && (told.get(key) ?? 0) > now()) || (note.type === 'invite'
      && (invitesOf(accountId).length >= PUSH_INVITES_PER_HOUR || invitesOf(`${accountId} ${from}`).length >= PUSH_INVITES_PER_PAIR_HOUR));
  const plan: Push['plan'] = async (accountId, note, from) => {
    const kind = KINDS[note.type];
    const open = (): boolean => presence.watching(accountId) || presence.inMatch(accountId);
    if (!web || open()) return null;
    const key = kind.once && from !== undefined ? `${accountId} ${note.type} ${from}` : null;
    if (paused(accountId, note, key, from)) return null;
    let rows: PushRow[];
    try { rows = await store.list(accountId); } catch { console.warn(JSON.stringify({ event: 'push-plan-failed' })); return null; }
    // A tournament that the player is in is the one exception to the quiet hours.
    const wanted = rows.filter(r => r.settings.enabled && (!kind.switch || r.settings.types[kind.switch])
      && (kind.switch === 'tournament' || !r.settings.quiet || !isQuiet(r.timeZone, now())));
    if (!wanted.length || open()) return null;
    return async () => {
      // Checked again: another message may have gone out since the plan.
      if (paused(accountId, note, key, from)) return false;
      if (key) remember(told, key, now() + kind.once, TOLD_MAX);
      if (note.type === 'invite') for (const k of [accountId, `${accountId} ${from}`]) remember(invited, k, [...invitesOf(k), now()], TOLD_MAX);
      return (await Promise.all(wanted.map(row => enqueue(row, note)))).some(Boolean);
    };
  };
  const notify: Push['notify'] = async (accountId, note, from) => (await plan(accountId, note, from))?.() ?? false;
  return {
    enabled: !!web,
    publicKey: web?.publicKey,
    plan,
    notify,
    async remind(row, note, claim) {
      if (!web || presence.watching(row.accountId) || presence.inMatch(row.accountId) || queue.length >= PUSH_QUEUE_MAX) return;
      if (await claim()) await enqueue(row, note);
    },
    test: row => { void enqueue(row, { type: 'test', path: '/' }); },
    hosting(seat, accountId) {
      if (!web) return;
      const known = hosts.get(seat);
      remember(hosts, seat, { sent: 0, waitUntil: 0, ...(known?.account === accountId ? known : {}), account: accountId, until: now() + PUSH_HOST_MS }, PUSH_HOSTS_MAX);
    },
    async guestJoined(seat) {
      const host = hosts.get(seat);
      if (!host || host.until <= now()) return 0;
      if (host.waitUntil <= now() && host.sent < PUSH_READY_PER_ROOM) {
        host.sending ??= notify(host.account, { type: 'ready', path: '/#push=ready' }).then(accepted => {
          if (accepted) { host.sent++; host.waitUntil = now() + PUSH_READY_WAIT_MS; }
        }).finally(() => { delete host.sending; });
        await host.sending;
      }
      return Math.max(0, host.waitUntil - now());
    },
    idle: () => new Promise<void>(done => { if (!running && !queue.length) done(); else waiting.push(done); }),
  };
}
