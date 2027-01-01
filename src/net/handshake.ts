import { FRIENDS_CAN_WATCH } from '../config/net';
import { DAYTIMES, SEASON_IDS, type Daytime, type SeasonId } from '../config/sky';
import { samePlayRules, speedFactor, type RuleInputs, type TeamRules } from '../config/rules';
import { onlineTeam, type TeamOnline, type TeamPlace } from '../config/team';
import { eventForWeek, isEventPlaylist, isObj, isSpectators, sameEventPlaylist, type EventPlaylist, type Spectators } from '@wobble/shared/protocol';
import { eventRuleInputs } from '../config/weekly-event';
import type { Channel } from './channel';
import { HandshakeError } from './connect-error';
import { isLineUp, oneOf, parseCosmetics, parseCountry, parseLevel, parseRules, publicIdOf } from './hello-fields';
import { startDelayMs } from './clock-align';
import { inviteHash } from './invite';
import type { Cosmetics, NetMsg, RejectReason } from './protocol';

/** What both sides know once the handshake is done; identical on host and guest. `cosmetics` is `[host, guest]`. */
export interface HandshakeResult { rules: RuleInputs; seed: number; daytime: Daytime; seasons: SeasonId[]; delay: number; maxPredictionTicks: number; cosmetics: [Cosmetics, Cosmetics]; playlist?: EventPlaylist }
/** What the guest may look at before the host starts the match. */
export interface HandshakePreview { rules: RuleInputs; seed: number; daytime: Daytime; seasons: SeasonId[]; host: Cosmetics; invite?: string; playlist?: EventPlaylist; ticket?: string; spectators?: Spectators }

export { HandshakeError } from './connect-error';
export { parseCosmetics, parseLevel, parseRules } from './hello-fields';

export const DELAY_MIN = 2, DELAY_MAX = 4, PING_COUNT = 5;
const MAX_INVITE = 64;
/** A server ticket id, as the match routes accept it. */
const TICKET_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Time the input delay spares beyond half the round trip: on a steady link, and at most on one whose round trip varies. */
const SPARE_MS = 8, SPARE_MAX_MS = 16;

/**
 * Input delay in ticks for a measured round trip: half of it plus the time to spare, rounded up. A varying link spares twice its
 * variation more (#2930), because five pings see only a part of what a match will see. A steady link would only get slower by it.
 */
export function delayFor(rttMs: number, tickMs: number, variationMs = 0): number {
  const spareMs = Math.min(SPARE_MAX_MS, SPARE_MS + 2 * variationMs);
  return Math.min(DELAY_MAX, Math.max(DELAY_MIN, Math.ceil((rttMs / 2 + spareMs) / tickMs)));
}

/** The wire carries any string; an unknown reason counts as `invalid`. */
const rejectReason = (v: unknown): RejectReason => (v === 'version' ? 'version' : 'invalid');
const cloneRules = (r: RuleInputs): RuleInputs => ({ ...r, custom: { ...r.custom } });
const cloneCosmetics = (c: Cosmetics): Cosmetics => ({ ball: c.ball, name: c.name, color: c.color, skin: { id: c.skin.id, parts: [...c.skin.parts] }, country: parseCountry(c.country), level: parseLevel(c.level), ...publicIdOf(c.publicId) });
const clonePreview = (p: HandshakePreview): HandshakePreview => ({ rules: cloneRules(p.rules), seed: p.seed, daytime: p.daytime, seasons: [...p.seasons], host: cloneCosmetics(p.host), ...(p.invite !== undefined ? { invite: p.invite } : {}), ...(p.playlist ? { playlist: { ...p.playlist } } : {}), ...(p.ticket !== undefined ? { ticket: p.ticket } : {}), ...(FRIENDS_CAN_WATCH && p.spectators ? { spectators: p.spectators } : {}) });

/** Each season at most once, from the known list: a hand-made hello cannot smuggle a long or unknown list in. */
function parseSeasons(v: unknown): SeasonId[] | null {
  if (!Array.isArray(v) || v.length > SEASON_IDS.length || !v.every(s => oneOf(SEASON_IDS, s)) || new Set(v).size !== v.length) return null;
  return [...v as SeasonId[]];
}

const sameLineUp = (a: TeamOnline, b: TeamOnline): boolean => a.level === b.level && a.seats[0] === b.seats[0] && a.seats[1] === b.seats[1];
/** Per second (#3000): the wishes of a guest that a host takes, and the line-ups of a host that a guest shows. The match starts with the last one either way. */
export const WISHES_PER_S = 10, LINE_UPS_PER_S = 30;
/** True while no more than `max` calls came within the running second. */
function perSecond(max: number, now: () => number): () => boolean {
  let since = -Infinity, n = 0;
  return () => { const t = now(); if (t - since >= 1000) { since = t; n = 0; } return ++n <= max; };
}

const isSeed = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && Math.abs(v) <= 0xffffffff;

/** The guest's check of a `hello`: version first, then every field. Never throws, whatever arrives. */
function validateHello(msg: unknown, ownBuild: string): { ok: true; preview: HandshakePreview } | { ok: false; reason: RejectReason } {
  if (!isObj(msg) || typeof msg.build !== 'string') return { ok: false, reason: 'invalid' };
  if (msg.build !== ownBuild) return { ok: false, reason: 'version' };
  const rules = parseRules(msg.rules), host = parseCosmetics(msg.cosmetics);
  const seasons = parseSeasons(msg.seasons);
  if (!rules || !host || !isSeed(msg.seed) || !oneOf(DAYTIMES, msg.daytime) || !seasons) return { ok: false, reason: 'invalid' };
  let playlist: EventPlaylist | undefined;
  if (msg.playlist !== undefined) {
    if (!isEventPlaylist(msg.playlist)) return { ok: false, reason: 'invalid' };
    const event = eventForWeek(msg.playlist.weekId);
    if (!event || !sameRules(rules, eventRuleInputs(event, 'online'))) return { ok: false, reason: 'invalid' };
    playlist = { kind: 'event', catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId };
  }
  const invite = typeof msg.invite === 'string' && msg.invite.length >= 1 && msg.invite.length <= MAX_INVITE ? msg.invite : undefined;
  if (msg.ticket !== undefined && !(typeof msg.ticket === 'string' && TICKET_ID.test(msg.ticket))) return { ok: false, reason: 'invalid' };
  const ticket = msg.ticket as string | undefined;
  return { ok: true, preview: { rules, seed: msg.seed, daytime: msg.daytime, seasons, host, ...(invite !== undefined ? { invite } : {}), ...(playlist ? { playlist } : {}), ...(ticket !== undefined ? { ticket } : {}), ...(FRIENDS_CAN_WATCH && isSpectators(msg.spectators) ? { spectators: msg.spectators } : {}) } };
}

/** A promise whose rejection is already handled here, so one nobody awaits cannot crash the process; awaiters still see it. */
function deferred<T>() {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

export interface HostOptions {
  channel: Channel;
  build: string;
  rules: RuleInputs;
  seed: number;
  /** The host's opening light. Both sides shuffle later sets with the match seed. */
  daytime: Daytime;
  seasons: readonly SeasonId[];
  cosmetics: Cosmetics;
  /** Monotonic milliseconds; injected because `net` owns no clock. */
  now: () => number;
  tickMs?: number;
  /** This host's invite token, offered to every guest in `hello`. */
  invite?: string;
  playlist?: EventPlaylist;
  /** The server ticket of this match (#1329): `seed` must be its seed. */
  ticket?: string;
  /** Who may watch, for the guest to see. */
  spectators?: Spectators;
  /** The line-up of a match of two against two changed (#3000), by either player. */
  onTeam?(team: TeamRules): void;
}

export interface HandshakeHost {
  /** Resolves when the guest accepted and the rtt is measured; rejects with a `HandshakeError` on `reject`. */
  result: Promise<HandshakeResult>;
  /** The guest's invite hash from `welcome`, once `result` has resolved; null when it did not come through the room link. */
  linkJoin(): string | null;
  /** How long this side waits after `start()` so that both begin together (#2925); 0 before `result` has resolved. */
  startDelayMs(): number;
  /** Tells the guest to begin; returns what both play. Throws before `result` has resolved and after `close()`. */
  start(): HandshakeResult;
  /** Changes the host's own place or the level of the bots in a match of two against two (#3000). A place the guest has is not given away. */
  setTeam(change: { place?: TeamPlace; level?: number }): void;
  /** Terminal and idempotent: stops listening and rejects every still-pending promise with `closed`. */
  close(): void;
}

export function hostHandshake(o: HostOptions): HandshakeHost {
  const tickMs = o.tickMs ?? 1000 / (60 * speedFactor(o.rules));
  // Everything negotiated is captured once, before `hello` goes out; later changes to `o` cannot split the two sides.
  let rules = cloneRules(o.rules);
  const seed = o.seed, daytime = o.daytime, seasons = [...o.seasons], own = cloneCosmetics(o.cosmetics);
  const playlist = o.playlist ? { ...o.playlist } : undefined;
  if (playlist) {
    const event = isEventPlaylist(playlist) ? eventForWeek(playlist.weekId) : null;
    if (!event || !sameRules(rules, eventRuleInputs(event, 'online'))) throw new HandshakeError('invalid');
  }
  const result = deferred<HandshakeResult>();
  const sentAt = new Map<number, number>();
  const rtts: number[] = [];
  let guest: Cosmetics | null = null, guestLink: string | null = null, ready: HandshakeResult | null = null, failed = false, closed = false, waitMs = 0;

  let started = false;
  const offered = rules.team;
  /** Before the welcome the guest has the line-up of the hello only: a change since then goes out with it. */
  const tellTeam = (): void => { const now = rules.team?.online; if (guest && now) o.channel.send({ t: 'lineup', seats: [...now.seats], level: now.level }); };
  /** The host's word on the line-up. One that changes nothing or cannot be played is no news for anybody. */
  const lineUp = (next: TeamOnline): void => {
    if (!rules.team?.online || started || closed || !isLineUp(next) || sameLineUp(next, rules.team.online)) return;
    const team = onlineTeam(rules.team.v, next);
    rules = { ...rules, team };
    tellTeam();
    o.onTeam?.(team);
  };
  const mayWish = perSecond(WISHES_PER_S, o.now);
  const ping = () => { const n = sentAt.size; sentAt.set(n, o.now()); o.channel.send({ t: 'ping', n }); };
  const off = o.channel.onMessage((msg: NetMsg) => {
    if (msg.t === 'lineup') {
      const now = rules.team?.online, wish: unknown = Array.isArray(msg.seats) ? msg.seats[1] : null;
      if (guest && !failed && now && wish !== now.seats[1] && mayWish()) lineUp({ ...now, seats: [now.seats[0], wish as TeamPlace] });   // checked in `lineUp`
      return;
    }
    if (failed || ready) return;
    if (msg.t === 'reject') { failed = true; result.reject(new HandshakeError(rejectReason(msg.reason))); return; }
    if (msg.t === 'welcome' && !guest) {
      const cos = parseCosmetics(msg.cosmetics);
      if (!cos) { failed = true; o.channel.send({ t: 'reject', reason: 'invalid' }); result.reject(new HandshakeError('invalid')); return; }
      guest = cos;
      if (rules.team !== offered) tellTeam();
      const id = isObj(msg.linkJoin) && typeof msg.linkJoin.id === 'string' && msg.linkJoin.id.length >= 1 && msg.linkJoin.id.length <= MAX_INVITE ? msg.linkJoin.id : null;
      guestLink = o.invite !== undefined ? id : null;   // a guest cannot claim a link join for a host that offered no token
      ping();
    } else if (msg.t === 'pong' && guest && sentAt.has(msg.n) && msg.n === rtts.length) {
      rtts.push(o.now() - sentAt.get(msg.n)!);
      if (rtts.length < PING_COUNT) { ping(); return; }
      const sorted = [...rtts].sort((a, b) => a - b), shortest = sorted[0]!, median = sorted[PING_COUNT >> 1]!;
      const variation = sorted[PING_COUNT - 2]! - shortest;   // without the longest: one slow answer is no variation
      const delay = delayFor(median, tickMs, variation);
      waitMs = startDelayMs(shortest, { delay, tickMs });   // the shortest, as the alignment in the match reads it
      ready = { rules: cloneRules(rules), seed, daytime, seasons: [...seasons], delay, maxPredictionTicks: 8, cosmetics: [cloneCosmetics(own), guest], ...(playlist ? { playlist: { ...playlist } } : {}) };
      result.resolve(ready);
    }
  });

  o.channel.send({ t: 'hello', build: o.build, rules: cloneRules(rules), seed, daytime, seasons: [...seasons], cosmetics: cloneCosmetics(own), ...(o.invite !== undefined ? { invite: o.invite } : {}), ...(playlist ? { playlist: { ...playlist } } : {}), ...(o.ticket !== undefined ? { ticket: o.ticket } : {}), ...(FRIENDS_CAN_WATCH && o.spectators ? { spectators: o.spectators } : {}) });
  return {
    result: result.promise,
    linkJoin: () => (ready ? guestLink : null),
    startDelayMs: () => waitMs,
    start() {
      if (closed) throw new HandshakeError('closed');
      if (!ready) throw new Error('handshake: start() before the guest is ready');
      started = true;
      o.channel.send({ t: 'start', delay: ready.delay, maxPredictionTicks: ready.maxPredictionTicks });
      return rules.team ? { ...ready, rules: cloneRules(rules) } : ready;
    },
    setTeam({ place, level }) {
      const now = rules.team?.online;
      if (now) lineUp({ seats: [place === undefined || place === now.seats[1] ? now.seats[0] : place, now.seats[1]], level: level ?? now.level });
    },
    close() {
      if (closed) return;
      closed = true; off();
      result.reject(new HandshakeError('closed')); // a no-op once the result has settled
    },
  };
}

export interface GuestOptions {
  channel: Channel; build: string; cosmetics: Cosmetics; linkJoin?: { profileId: string };
  /** Quick match and rematch: the only rules this guest accepts; any other hello is rejected as `invalid`. Code rooms leave it unset. */
  expectRules?: RuleInputs;
  expectPlaylist?: EventPlaylist;
  /** `expectRules` binds everything but the line-up of two against two: the host of an invitation may have changed it since (#3248). */
  hostLineUp?: boolean;
  /** The line-up of a match of two against two changed (#3000), by either player. */
  onTeam?(team: TeamRules): void;
  /** Monotonic milliseconds, for the limit of line-ups shown per second; without it the limit counts the whole handshake. */
  now?(): number;
  /**
   * Runs on a valid `hello` before `welcome` goes out (#1329: the guest joins the host's server ticket, so the join precedes
   * `start`). Must settle on its own (bounded). A `HandshakeError` refuses the match on both sides; any other rejection counts as settled.
   */
  admit?(preview: HandshakePreview): Promise<void>;
}

/** The rules a guest expects, with the host's numbers of the moves (#3065): an admin may have changed them between the two searches, and the host decides. `parseRules` has checked every range. Version 1 has no numbers, so it stays another match. */
const hostNumbers = (expected: RuleInputs, host: RuleInputs): RuleInputs => typeof expected.moves === 'object' && typeof host.moves === 'object' ? { ...expected, moves: host.moves } : expected;
const sameRules = (a: RuleInputs, b: RuleInputs): boolean => a.mode === b.mode && samePlayRules(a, b);

export interface HandshakeGuest {
  /** Host rules and cosmetics, available before the match starts. Rejects on a version or shape mismatch. */
  preview: Promise<HandshakePreview>;
  /** Resolves when the host sends `start`. */
  started: Promise<HandshakeResult>;
  /** Asks the host for another place in a match of two against two (#3000); the answer comes with `onTeam`. */
  choose(place: TeamPlace): void;
  close(): void;
}

export function guestHandshake(o: GuestOptions): HandshakeGuest {
  const own = cloneCosmetics(o.cosmetics);
  const preview = deferred<HandshakePreview>(), started = deferred<HandshakeResult>();
  let accepted: HandshakePreview | null = null, done = false, closed = false;
  const mayTell = perSecond(LINE_UPS_PER_S, () => o.now?.() ?? 0);
  const fail = (reason: RejectReason) => { done = true; const e = new HandshakeError(reason); preview.reject(e); started.reject(e); };

  const off = o.channel.onMessage((msg: NetMsg) => {
    if (done) return;
    if (msg.t === 'hello' && !accepted) {
      const v = validateHello(msg, o.build);
      if (!v.ok) { o.channel.send({ t: 'reject', reason: v.reason }); fail(v.reason); return; }
      if (o.expectPlaylist ? !sameEventPlaylist(o.expectPlaylist, v.preview.playlist) : v.preview.playlist !== undefined) { o.channel.send({ t: 'reject', reason: 'invalid' }); fail('invalid'); return; }
      const { team } = v.preview.rules;
      const expected = o.expectRules && (o.hostLineUp && o.expectRules.team && team ? { ...o.expectRules, team } : o.expectRules);
      if (expected && !sameRules(v.preview.rules, hostNumbers(expected, v.preview.rules))) { o.channel.send({ t: 'reject', reason: 'invalid' }); fail('invalid'); return; }
      const seen = accepted = v.preview;
      const welcome = () => {
        if (done || closed) return;
        const link = o.linkJoin && seen.invite !== undefined ? { id: inviteHash(o.linkJoin.profileId, seen.invite) } : undefined;
        o.channel.send({ t: 'welcome', cosmetics: cloneCosmetics(own), ...(link ? { linkJoin: link } : {}) });
        preview.resolve(clonePreview(seen));
      };
      if (o.admit) void o.admit(clonePreview(seen)).then(welcome, e => {
        if (!(e instanceof HandshakeError)) { welcome(); return; }
        if (done || closed) return;
        o.channel.send({ t: 'reject', reason: 'invalid' }); fail('invalid');
      });
      else welcome();
    } else if (msg.t === 'lineup' && accepted?.rules.team) {
      if (!isLineUp(msg)) { o.channel.send({ t: 'reject', reason: 'invalid' }); fail('invalid'); return; }
      const now = accepted.rules.team;
      if (now.online && sameLineUp(msg, now.online)) return;
      const team = onlineTeam(now.v, msg);
      accepted = { ...accepted, rules: { ...accepted.rules, team } };   // always taken, or the two sides would start with different line-ups
      if (mayTell()) o.onTeam?.(team);
    } else if (msg.t === 'ping' && accepted) {
      o.channel.send({ t: 'pong', n: msg.n });
    } else if (msg.t === 'start' && accepted) {
      if (!Number.isInteger(msg.delay) || msg.delay < DELAY_MIN || msg.delay > DELAY_MAX || msg.maxPredictionTicks !== 8) { fail('invalid'); return; }
      done = true;
      started.resolve({ rules: cloneRules(accepted.rules), seed: accepted.seed, daytime: accepted.daytime, seasons: [...accepted.seasons], delay: msg.delay, maxPredictionTicks: msg.maxPredictionTicks, cosmetics: [cloneCosmetics(accepted.host), cloneCosmetics(own)], ...(accepted.playlist ? { playlist: { ...accepted.playlist } } : {}) });
    } else if (msg.t === 'reject') {
      fail(rejectReason(msg.reason));
    }
  });
  return {
    preview: preview.promise, started: started.promise,
    choose(place) {
      const now = accepted?.rules.team?.online;
      if (now && !done) o.channel.send({ t: 'lineup', seats: [now.seats[0], place], level: now.level });
    },
    close() {
      if (closed) return;
      closed = true; done = true; off();
      const e = new HandshakeError('closed');
      preview.reject(e); started.reject(e); // no-ops on whatever already settled
    },
  };
}
