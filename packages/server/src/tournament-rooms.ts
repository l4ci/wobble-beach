import { randomBytes } from 'node:crypto';
import {
  PLAYER_NAME_MAX, ROOM_CODE_ALPHABET, TOUR_CODE_LENGTH, TOUR_LOG_PARTS, TOUR_MIN_PLAYERS, TOUR_NO_SHOW_MS, TOUR_PUSH_WAIT_MS, TOUR_READY_MS, TOUR_RETURN_MS, clipPlayerName,
  type TourClientMsg, type TourEnd, type TourHow, type TourMatchView, type TourPlaces, type TourReport, type TourServerMsg, type TourSettings, type TourWatch, type WatchLook,
} from '@wobble/shared';
import type { PlayedMatch, PrizeClaim, PrizeResult } from './online-podium';
import { buildTree, newTournament, podium, resolveTree, type TourTreeMatch, type Tournament } from '@wobble/shared/match';
import type { WatchHub } from './watch';

/** One player's `/tournament` socket. */
export interface TourConn { send(msg: TourServerMsg): void; close(): void }
/** Who a pass named: an account, a guest device, or neither (a page without cloud); the address is always known. */
export interface TourWho { account: string | null; device: string | null; address: string }
/** A device's input log of a finished match; the rules are the room's. */
export interface TourLog { rules: string; seed: number; length: number; sum: number; body: string }

/** Rooms at once, and rooms one address may have opened. */
export const TOUR_ROOMS_MAX = 50, TOUR_ROOMS_PER_ADDRESS = 2;
/** A room that does not start is closed. */
export const LOBBY_IDLE_MS = 15 * 60_000;
/** Before the start a lost page keeps its place this long: a phone that shares the link leaves the game for a moment. */
export const LOBBY_RETURN_MS = 3 * 60_000;
/** How long the server waits for the second device's word on a match, and then for the log it asked for. */
export const SILENT_MS = 15_000;
/** A match about which nobody said anything for this long is drawn, so no tournament hangs; the pages are asked before. No match takes longer than the second one. */
const STALLED_MS = 10 * 60_000, LONGEST_MS = 90 * 60_000;
/** The finished bracket stays for players who come back. */
const DONE_MS = 10 * 60_000;
/** The gold for first place waits for the matches to be settled: how long until the next question. */
const PRIZE_MS = 5_000;

export interface TournamentRoomsOptions {
  now(): number;
  /** Uniform integer in [0, max). */
  randomInt(max: number): number;
  /** Two one-time seats in a match room; the keys name the players, `tour` the tournament. */
  reserve(players: readonly [string, string], tour: string): { code: string; hostSeat: string; guestSeat: string } | { error: string };
  /** Plays the log again: the winner it shows, or null for a log that does not hold. */
  verify(log: TourLog): Promise<0 | 1 | null>;
  /** Live watching of the matches (#2895), by the players of the same tournament; absent when it is off. */
  watch?: Pick<WatchHub, 'tourPass' | 'revoke' | 'tourMatches'>;
  /** A message to a player's closed game (#3210); true when a push service accepted it. `token`: the room, `connected`: the player's page is here. */
  message?(account: string, kind: 'start' | 'turn', token: string, connected: boolean): Promise<boolean>;
  /** Books the gold for first place; absent where the server books no gold. */
  prize?(claim: PrizeClaim): Promise<PrizeResult>;
}

export interface TournamentRooms {
  create(conn: TourConn, who: TourWho, look: WatchLook, settings: TourSettings): void;
  /** `room`: token or code. A player who already has a place (`seat`, or the same account or device) gets it back. */
  join(conn: TourConn, who: TourWho, look: WatchLook, room: string, seat?: string): void;
  receive(conn: TourConn, msg: TourClientMsg): void;
  /** The socket closed without a `leave`. */
  lost(conn: TourConn): void;
  /** Judges every deadline; call it about once a second. */
  sweep(): void;
  /** The room `token` while `account` is its host, it did not start and it has a free place (#2892); else null. */
  invitable(token: string, account: string): { places: TourPlaces; taken: number; rules: string } | null;
  /** The rooms that did not start and whose host has an account (#2892), private ones included: who may see which is the caller's part. */
  listed(): { host: string; look: WatchLook; room: string; open: boolean; places: TourPlaces; taken: number; rules: string }[];
  /** `account` has a place in a tournament that waits or runs. */
  seated(account: string): boolean;
  readonly size: number;
}

interface Player { id: number; who: TourWho; seat: string; look: WatchLook; conn: TourConn | null; /** When the connection broke; null while it stands. */ goneAt: number | null; /** Gave up. */ out: boolean; /** Opens the matches of this tournament to watch. */ watch?: string }
/** A match both of whose players are known. */
interface Duel {
  st: 'ready' | 'live'; ready: [boolean, boolean]; until: number; again: boolean;
  run: number; /** Its match room. */ code: string; score: [number, number]; sets: [number, number]; began: number; heard: number; /** When both pages were last asked whether they still play. */ checked: number;
  reports: [Told | null, Told | null];
  /** The seed each device named for this match; a log counts only for the seed both named. */ seeds: [number | null, number | null];
  /** The page of this side does not have the match any more. */ lost: [boolean, boolean];
  /** When a side last said that it still plays. */ plays: [number, number];
  /** The last question after the reconnect time was sent. */ asked: boolean;
  log: { side: 0 | 1; asked: number; parts: string[]; checking: boolean } | null;
  /** Until when a side that was sent a message is waited for. */ hold: [number, number];
}
interface Told extends TourReport { at: number }
interface Result { how: TourHow; score: [number, number]; sets: [number, number]; again: boolean }
interface Room {
  token: string; code: string; owner: string; openedAt: number; settings: TourSettings; players: Player[]; nextId: number; host: number | null;
  /** Accounts, devices and guest addresses that may not come back. */ banned: Set<string>;
  tour: Tournament | null; seeds: number[]; duels: Map<TourTreeMatch, Duel>; results: Map<TourTreeMatch, Result>; doneAt: number | null; /** What the players last heard they can watch. */ watched: string;
  startedAt: number; /** The matches two accounts played to their end. */ played: PlayedMatch[];
  /** The gold for first place, once the bracket is done: `ask` is the time of the next question, Infinity while one runs, null when the answer is final. */
  prize: { winner: Player; claim: PrizeClaim; ask: number | null; gold: number | null; failed: boolean } | null;
}

/** The keys that name a player across pages. */
const keysOf = (w: TourWho): string[] => [...(w.account ? [`a:${w.account}`] : []), ...(w.device ? [`d:${w.device}`] : [])];
/** One account or one device is one player, whether or not the device is signed in at the moment. */
const samePlayer = (a: TourWho, b: TourWho): boolean => { const keys = keysOf(b); return keysOf(a).some(k => keys.includes(k)); };
const secret = (): string => randomBytes(16).toString('base64url');

/** `name`, with a number when somebody in the room already has it. */
function freeName(name: string, taken: readonly string[]): string {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` ${n}`;
    let base = name;
    while ((base + suffix).length > PLAYER_NAME_MAX) base = clipPlayerName(base.slice(0, -1));
    if (!taken.includes(base + suffix)) return base + suffix;
  }
}

/** The one place that decides who may take a new place in a room. */
function mayJoin(room: Room, who: TourWho): TourEnd | null {
  if ([...keysOf(who), ...(who.account ? [] : [`ip:${who.address}`])].some(k => room.banned.has(k))) return 'banned';
  if (room.tour) return 'started';
  return room.players.length >= room.settings.places ? 'full' : null;
}

/** Rooms and brackets of online tournaments (#2892), in memory. Every decision is the server's; the matches run between the two devices. */
/** The longest a match is held for a message that is not answered yet: the send timeout and the way to it. */
export const TOUR_PUSH_SENDING_MS = 10_000;

export function createTournamentRooms({ now, randomInt, reserve, verify, watch, prize, message }: TournamentRoomsOptions): TournamentRooms {
  const rooms = new Map<string, Room>();
  const seats = new Map<TourConn, { room: Room; player: Player }>();
  let runs = 0;

  const end = (conn: TourConn | null, reason: TourEnd): void => { if (!conn) return; seats.delete(conn); conn.send({ t: 'end', reason }); conn.close(); };
  const duelOf = (room: Room, p: Player): Duel | undefined => { const i = room.players.indexOf(p); return [...room.duels].find(([m, d]) => d.st === 'live' && (m.a === i || m.b === i))?.[1]; };
  /** To everyone who is there; a player whose match runs hears nothing of the others until it is over. */
  function tell(room: Room, msg: TourServerMsg, always = false): void {
    for (const p of room.players) if (p.conn && (always || !duelOf(room, p))) p.conn.send(msg);
  }
  const roomMsg = (room: Room): TourServerMsg => ({ t: 'room', host: room.host, ...room.settings, players: room.players.map(p => ({ id: p.id, guest: p.who.account === null, on: p.conn !== null, look: p.look })) });
  function view(room: Room, m: TourTreeMatch): TourMatchView {
    const d = room.duels.get(m), r = room.results.get(m);
    if (d) return { st: d.st, ready: d.ready, left: d.st === 'ready' ? Math.max(0, deadline(room, m, d) - now()) : 0, score: d.score, sets: d.sets, winner: null, how: null, again: d.again };
    return { st: m.done ? 'done' : 'wait', ready: [false, false], left: 0, score: r?.score ?? [0, 0], sets: r?.sets ?? [0, 0], winner: m.done ? m.winner : null, how: r?.how ?? null, again: r?.again ?? false };
  }
  /** The matches that run now and can be watched. */
  function watchable(room: Room): TourWatch[] {
    const live = new Map([...room.duels].flatMap(([m, d]) => (d.st === 'live' ? [[d.code, room.tour!.order.indexOf(m)] as const] : [])));
    return (live.size && watch?.tourMatches(room.token) || []).flatMap(({ code, ...rest }) => { const match = live.get(code); return match === undefined ? [] : [{ match, ...rest }]; });
  }
  function bracketMsg(room: Room): TourServerMsg {
    const now = watchable(room);
    return { t: 'bracket', seeds: room.seeds, matches: room.tour!.order.map(m => view(room, m)), ...(now.length ? { watch: now } : {}) };
  }
  const show = (room: Room): void => { tell(room, roomMsg(room)); if (room.tour) tell(room, bracketMsg(room)); };

  /** Out of the tournament: this player watches nothing of it any more. */
  function revoke(p: Player): void { if (p.watch) watch?.revoke(p.watch); }
  function close(room: Room, reason: TourEnd): void {
    rooms.delete(room.token);
    for (const p of room.players) { revoke(p); end(p.conn, reason); }
  }
  /** Before the start: the place is free again; the host's part goes to whoever joined next. That player has not chosen a public room, so the room is private then. */
  function remove(room: Room, p: Player): void {
    revoke(p);
    if (p.conn) seats.delete(p.conn);
    room.players = room.players.filter(q => q !== p);
    if (!room.players.length) { rooms.delete(room.token); return; }
    if (room.host === p.id) { room.host = room.players[0]!.id; room.settings = { places: room.settings.places, rules: room.settings.rules }; }
    show(room);
  }

  function seat(room: Room, p: Player, conn: TourConn): void {
    if (p.conn && p.conn !== conn) end(p.conn, 'moved');
    p.conn = conn; p.goneAt = null;
    seats.set(conn, { room, player: p });
    conn.send({ t: 'joined', you: p.id, seat: p.seat, token: room.token, code: room.code, ...(p.watch ? { watch: p.watch } : {}) });
    show(room);
    tellPrize(room);
    // A page that comes back during its own match learns the bracket too: without a match of its own it knows nothing else.
    const d = room.tour && duelOf(room, p);
    if (d) {
      // What this side sent of its log went to the old connection: the next judgement asks again.
      if (d.log && !d.log.checking && d.log.side === sideOf(room, room.tour!.order.find(m => room.duels.get(m) === d)!, p)) d.log = null;
      conn.send(roomMsg(room)); conn.send(bracketMsg(room)); conn.send({ t: 'ask', run: d.run });
    }
    for (const [m, waiting] of [...room.duels]) if (sideOf(room, m, p) !== null) begin(room, m, waiting);
  }
  function enter(room: Room, who: TourWho, look: WatchLook, conn: TourConn): Player {
    const p: Player = { id: room.nextId++, who, seat: secret(), look: { ...look, name: freeName(look.name, room.players.map(q => q.look.name)) }, conn: null, goneAt: null, out: false, watch: watch?.tourPass(room.token) };
    room.players.push(p);
    room.host ??= p.id;
    seat(room, p, conn);
    return p;
  }
  /** One room per player: a place in another room that did not start is given up; a running tournament is left only by a player who has no match in it any more. */
  function free(who: TourWho, except?: Room): boolean {
    const held = [...rooms.values()].flatMap(room => {
      const p = room === except || room.doneAt !== null ? undefined : room.players.find(q => samePlayer(q.who, who));
      return p && !p.out ? [{ room, p, i: room.players.indexOf(p) }] : [];
    });
    if (held.some(({ room, i }) => room.tour?.order.some(m => !m.done && (m.a === i || m.b === i)))) return false;
    for (const { room, p } of held) {
      const conn = p.conn;
      if (room.tour) {
        p.out = true; revoke(p); p.conn = null; p.goneAt ??= now();
        end(conn, 'left'); show(room);
        continue;
      }
      remove(room, p);
      end(conn, 'left');
    }
    return true;
  }

  const sideOf = (room: Room, m: TourTreeMatch, p: Player): 0 | 1 | null => { const i = room.players.indexOf(p); return m.a === i ? 0 : m.b === i ? 1 : null; };
  const pairOf = (room: Room, m: TourTreeMatch): [Player, Player] => [room.players[m.a!]!, room.players[m.b!]!];
  /**
   * When a match that waits for Ready is decided: the common time, sooner when a player stays away. Of two absent players the later one still has
   * the full time to come back; so has a player who had pressed Ready, even past the common time.
   */
  function deadline(room: Room, m: TourTreeMatch, d: Duel): number {
    const back = pairOf(room, m).map(p => (p.goneAt === null ? -Infinity : p.goneAt + TOUR_RETURN_MS)), last = Math.max(...back);
    const usual = last === -Infinity ? d.until : Math.min(last, Math.max(d.until, ...back.filter((_, i) => d.ready[i])));
    // Whoever was sent a message and is not ready yet has the time to open the game.
    return Math.max(usual, ...d.hold.filter((_, i) => !d.ready[i]));
  }
  /** Who advances at that moment: the only player who is there, else the only one of two who is ready. */
  function present(room: Room, m: TourTreeMatch, d: Duel): 0 | 1 | null {
    const [a, b] = pairOf(room, m).map(p => p.goneAt === null) as [boolean, boolean];
    return a !== b ? (a ? 0 : 1) : a && d.ready[0] !== d.ready[1] ? (d.ready[0] ? 0 : 1) : null;
  }
  /** A pair starts only with two players who are ready and there. */
  function begin(room: Room, m: TourTreeMatch, d: Duel): boolean {
    if (d.st !== 'ready' || !d.ready[0] || !d.ready[1] || pairOf(room, m).some(p => !p.conn)) return false;
    pair(room, m, d);
    return true;
  }

  function settle(room: Room, m: TourTreeMatch, side: 0 | 1 | null, how: TourHow, of?: Pick<TourReport, 'score' | 'sets'>): void {
    const d = room.duels.get(m), [host, guest] = pairOf(room, m).map(p => p.who.account), seed = d?.seeds[0];
    if (how === 'played' && side !== null && host && guest && seed != null && seed === d!.seeds[1]) room.played.push({ host, guest, seed, winner: side });
    room.duels.delete(m);
    room.results.set(m, { how, score: of?.score ?? d?.score ?? [0, 0], sets: of?.sets ?? d?.sets ?? [0, 0], again: d?.again ?? false });
    m.winner = side === null ? null : side === 0 ? m.a! : m.b!;
    m.done = true;
  }
  /** Tells `p` that the tournament starts or that a match waits; a match of `p` then waits longer when a message went out. */
  function call(room: Room, p: Player, kind: 'start' | 'turn'): void {
    const account = p.who.account;
    if (!message || !account || p.out) return;
    const i = room.players.indexOf(p), waiting = [...room.duels].find(([m]) => m.a === i || m.b === i);
    // The match is held while the message is on its way: the player must not lose before the push service has answered.
    const side = waiting?.[0].a === i ? 0 : 1, held = waiting && !waiting[1].hold[side] ? waiting : undefined;
    if (held) held[1].hold[side] = now() + TOUR_PUSH_SENDING_MS;
    const answered = (sent: boolean): void => {
      if (!held) return;
      const [m, d] = held;
      if (room.duels.get(m) !== d || d.st !== 'ready') return;
      d.hold[side] = sent ? now() + TOUR_PUSH_WAIT_MS : 0;
      tell(room, bracketMsg(room));
    };
    void message(account, kind, room.token, p.conn !== null).then(answered, () => { answered(false); console.warn('push: tournament message failed'); });
  }
  /** Follows every result: new pairs get their time to be ready, whoever gave up loses at once. `start`: the first call of a tournament. */
  function advance(room: Room, start = false): void {
    const tour = room.tour!, before = new Set(room.duels.keys());
    for (let moved = true; moved;) {
      moved = false;
      resolveTree(tour);
      for (const m of tour.order) {
        if (m.done || m.a == null || m.b == null) continue;
        const [a, b] = pairOf(room, m);
        if (a.out || b.out) { settle(room, m, a.out && b.out ? null : a.out ? 1 : 0, 'gone'); moved = true; }
        else if (!room.duels.has(m)) room.duels.set(m, fresh(false));
      }
    }
    if (room.doneAt === null && tour.order.every(m => m.done)) {
      room.doneAt = now();
      const first = podium(tour).first, winner = first === null ? undefined : room.players[first], account = winner?.who.account;
      if (prize && winner && account) room.prize = { winner, claim: { winner: account, matches: room.played, since: room.startedAt, at: room.doneAt }, ask: room.doneAt, gold: null, failed: false };
    }
    show(room);
    // One message at the start, then one per new match.
    if (start) for (const p of room.players) call(room, p, 'start');
    else for (const m of room.duels.keys()) if (!before.has(m)) for (const p of pairOf(room, m)) call(room, p, 'turn');
  }
  const tellPrize = (room: Room): void => { if (room.prize?.gold) room.prize.winner.conn?.send({ t: 'prize', gold: room.prize.gold }); };
  /** Asks for the gold of first place until the answer is final; a store that fails is asked again. */
  function award(room: Room): void {
    const p = room.prize;
    if (!prize || !p || p.ask === null || now() < p.ask) return;
    p.ask = Infinity;
    void prize(p.claim).catch((e: unknown): PrizeResult => {
      // Once per room, and only the kind of error: its text may name an account.
      if (!p.failed) console.error(JSON.stringify({ event: 'tournament-prize-failed', error: e instanceof Error ? e.name : typeof e }));
      p.failed = true;
      return { kind: 'open' };
    }).then(got => {
      p.ask = got.kind === 'open' ? now() + PRIZE_MS : null;
      if (got.kind === 'paid') { p.gold = got.gold; tellPrize(room); }
    });
  }
  const fresh = (again: boolean): Duel => ({ st: 'ready', ready: [false, false], until: now() + TOUR_READY_MS + TOUR_NO_SHOW_MS, again, run: 0, code: '', score: [0, 0], sets: [0, 0], began: now(), heard: now(), checked: now(), reports: [null, null], seeds: [null, null], lost: [false, false], plays: [-Infinity, -Infinity], asked: false, log: null, hold: [0, 0] });
  /** No result both devices stand for: one repeat, then the lot decides. */
  function repeat(room: Room, m: TourTreeMatch, d: Duel): void {
    if (d.again) settle(room, m, randomInt(2) === 0 ? 0 : 1, 'drawn');
    else room.duels.set(m, fresh(true));
    advance(room);
  }
  function pair(room: Room, m: TourTreeMatch, d: Duel): void {
    const players = pairOf(room, m), run = ++runs;
    const got = reserve([`tour:${run}:0`, `tour:${run}:1`], room.token);
    if ('error' in got) { d.ready = [false, false]; show(room); return; }   // no free match room now: both press again
    d.st = 'live'; d.run = run; d.code = got.code; d.began = d.heard = d.checked = now(); d.score = [0, 0]; d.sets = [0, 0];
    const match = room.tour!.order.indexOf(m);
    players[0].conn?.send({ t: 'pair', match, run, code: got.code, seat: got.hostSeat, role: 'host' });
    players[1].conn?.send({ t: 'pair', match, run, code: got.code, seat: got.guestSeat, role: 'guest' });
    show(room);
  }

  /** Weighs what the two devices said so far. */
  function judge(room: Room, m: TourTreeMatch, d: Duel): void {
    const players = pairOf(room, m), [a, b] = d.reports, t = now();
    const gone = (i: 0 | 1): boolean => { const g = players[i].goneAt; return g !== null && t - g >= TOUR_RETURN_MS; };
    if (a && b) {
      const same = a.winner !== null && a.winner === b.winner && (a.end !== 'over' || b.end !== 'over' || a.sum === b.sum);
      if (!same) { repeat(room, m, d); return; }
      settle(room, m, a.winner, a.end === 'over' || b.end === 'over' ? 'played' : 'gone', a.end === 'over' ? a : b);
      advance(room); return;
    }
    const side: 0 | 1 = a ? 0 : 1, told = a ?? b, other: 0 | 1 = side === 0 ? 1 : 0;
    if (!told) {
      if (d.lost[0] && d.lost[1]) { repeat(room, m, d); return; }
      if (gone(0) && gone(1)) settle(room, m, null, 'gone');
      else if (d.lost[0] && gone(1)) settle(room, m, 0, 'gone');
      else if (d.lost[1] && gone(0)) settle(room, m, 1, 'gone');
      else if (t - d.heard >= STALLED_MS || t - d.began >= LONGEST_MS) settle(room, m, randomInt(2) === 0 ? 0 : 1, 'drawn');
      else {
        if (t - Math.max(d.heard, d.checked) >= STALLED_MS / 4) { d.checked = t; for (const p of players) p.conn?.send({ t: 'ask', run: d.run }); }
        return;
      }
      advance(room); return;
    }
    // Nobody claims a loss that did not happen: it counts without the other word.
    if (told.winner === other) { settle(room, m, other, told.end === 'over' ? 'played' : 'gone', told); advance(room); return; }
    if (told.winner === null) {
      if (gone(other)) { settle(room, m, side, 'gone', told); advance(room); }
      else if (d.lost[other] || (players[other].conn && t - told.at >= SILENT_MS)) repeat(room, m, d);
      return;
    }
    if (told.end === 'left') {
      // The other player may still come back into the match, so this waits for the reconnect time and for that device's own word.
      const back = told.at + TOUR_RETURN_MS, there = players[other].conn;
      if (d.lost[other] || gone(other) || (t >= back && !there) || t >= back + SILENT_MS) { settle(room, m, side, 'gone', told); advance(room); }
      else if (d.plays[other] >= back) repeat(room, m, d);
      else if (t >= back && !d.asked) { d.asked = true; there?.send({ t: 'ask', run: d.run }); }
      return;
    }
    if (t - told.at < SILENT_MS) return;
    // A win only one device reports needs its log.
    const there = players[side].conn;
    if (!there && !d.log?.checking) { if (gone(side)) repeat(room, m, d); }   // a winner who is away is asked once back
    else if (t - told.at >= STALLED_MS) repeat(room, m, d);
    else if (!d.log) { d.log = { side, asked: t, parts: [], checking: false }; there?.send({ t: 'log', run: d.run }); }
    else if (!d.log.checking && t - d.log.asked >= SILENT_MS) repeat(room, m, d);
  }
  function takeLog(room: Room, m: TourTreeMatch, d: Duel, side: 0 | 1, msg: Extract<TourClientMsg, { t: 'log' }>): void {
    const log = d.log, told = d.reports[side];
    if (!log || !told || log.side !== side || log.checking || msg.of > TOUR_LOG_PARTS || msg.part !== log.parts.length || msg.part >= msg.of) return;
    log.parts.push(msg.body);
    if (log.parts.length < msg.of) return;
    // The log of another match, or another end than the one reported, says nothing about this one.
    if (d.seeds.some(seed => seed !== msg.seed) || msg.sum !== told.sum) { repeat(room, m, d); return; }
    log.checking = true;
    const still = (): boolean => room.duels.get(m) === d && d.log === log;
    void verify({ rules: room.settings.rules, seed: msg.seed, length: msg.length, sum: msg.sum, body: log.parts.join('') }).catch(() => null).then(winner => {
      if (!still()) return;
      if (winner === null) repeat(room, m, d);
      else { settle(room, m, winner, 'played', told); advance(room); }
    });
  }

  function start(room: Room): void {
    if (room.players.length < TOUR_MIN_PLAYERS) return;
    const seeds = room.players.map((_, i) => i);
    for (let i = seeds.length - 1; i > 0; i--) { const j = randomInt(i + 1); [seeds[i], seeds[j]] = [seeds[j]!, seeds[i]!]; }
    room.seeds = seeds; room.host = null; room.startedAt = now();
    room.tour = newTournament();
    room.tour.players = room.players.map(p => ({ name: p.look.name }) as Tournament['players'][number]);
    buildTree(room.tour, seeds);
    advance(room, true);
  }

  return {
    get size() { return rooms.size; },
    create(conn, who, look, settings) {
      if (seats.has(conn)) return;
      // The limits come first, so a refused player keeps the old place. A room that this player leaves empty does not count.
      const stay = [...rooms.values()].filter(r => r.tour || r.players.some(p => !samePlayer(p.who, who)));
      const finished = stay.filter(r => r.doneAt !== null && r.prize?.ask == null && r.players.every(p => !p.conn)).sort((a, b) => a.doneAt! - b.doneAt!)[0];
      if ((stay.length >= TOUR_ROOMS_MAX && !finished) || stay.filter(r => r.owner === who.address && r.doneAt === null).length >= TOUR_ROOMS_PER_ADDRESS || !free(who)) { end(conn, 'limit'); return; }
      if (rooms.size >= TOUR_ROOMS_MAX && finished) close(finished, 'closed');
      const newCode = (): string => Array.from(randomBytes(TOUR_CODE_LENGTH), b => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]!).join('');
      let code = newCode();
      while ([...rooms.values()].some(r => r.code === code)) code = newCode();
      const room: Room = { token: secret(), code, owner: who.address, openedAt: now(), settings, players: [], nextId: 1, host: null, banned: new Set(), tour: null, seeds: [], duels: new Map(), results: new Map(), doneAt: null, watched: '[]', startedAt: 0, played: [], prize: null };
      rooms.set(room.token, room);
      enter(room, who, look, conn);
    },
    join(conn, who, look, name, token) {
      if (seats.has(conn)) return;
      const room = rooms.get(name) ?? [...rooms.values()].find(r => r.code === name);
      if (!room) { end(conn, 'not-found'); return; }
      const mine = room.players.find(p => p.seat === token) ?? room.players.find(p => samePlayer(p.who, who));
      if (mine) { if (mine.out && room.doneAt === null) end(conn, 'started'); else seat(room, mine, conn); return; }
      const refused = mayJoin(room, who) ?? (free(who, room) ? null : 'limit');
      if (refused) end(conn, refused); else enter(room, who, look, conn);
    },
    receive(conn, msg) {
      const at = seats.get(conn);
      if (!at) return;
      const { room, player } = at, tour = room.tour;
      if (msg.t === 'leave') {
        seats.delete(conn); player.conn = null; conn.close();
        if (!tour) { remove(room, player); return; }
        player.out = true; revoke(player); player.goneAt ??= now();
        advance(room); return;
      }
      if (!tour) {
        if (room.host !== player.id) return;
        if (msg.t === 'settings') { if (msg.places >= room.players.length) { room.settings = { places: msg.places, rules: msg.rules, ...(msg.open ? { open: true } : {}) }; show(room); } }
        else if (msg.t === 'start') start(room);
        else if (msg.t === 'kick' || msg.t === 'ban') {
          const p = room.players.find(q => q.id === msg.id);
          if (!p || p === player) return;
          if (msg.t === 'ban') for (const k of [...keysOf(p.who), ...(p.who.account ? [] : [`ip:${p.who.address}`])]) room.banned.add(k);
          const theirs = p.conn;
          remove(room, p);
          end(theirs, msg.t === 'ban' ? 'banned' : 'kicked');
        }
        return;
      }
      if (msg.t === 'ready') {
        const m = tour.order[msg.match], d = m && room.duels.get(m), side = m ? sideOf(room, m, player) : null;
        if (!m || !d || d.st !== 'ready' || side === null || d.ready[side]) return;
        d.ready[side] = true;
        // Somebody who was waited for is here: the other player gets a fresh time to press Ready.
        if (d.hold[side]) d.until = Math.max(d.until, now() + TOUR_READY_MS + TOUR_NO_SHOW_MS);
        if (!begin(room, m, d)) show(room);
        return;
      }
      if (msg.t !== 'score' && msg.t !== 'result' && msg.t !== 'log' && msg.t !== 'here') return;
      const found = [...room.duels].find(([, d]) => d.st === 'live' && d.run === msg.run);
      const side = found ? sideOf(room, found[0], player) : null;
      if (!found || side === null) return;
      const [m, d] = found;
      if (msg.t === 'log') { takeLog(room, m, d, side, msg); return; }
      if (msg.t === 'here') {
        d.lost[side] = msg.seed === null;
        if (msg.seed !== null) { d.seeds[side] ??= msg.seed; d.plays[side] = d.heard = now(); }
        judge(room, m, d); return;
      }
      d.heard = now();
      if (msg.t === 'result') { if (!d.reports[side]) { d.reports[side] = { run: msg.run, end: msg.end, winner: msg.winner, score: msg.score, sets: msg.sets, sum: msg.sum, at: now() }; if (msg.end === 'left' && msg.winner === side) pairOf(room, m)[side === 0 ? 1 : 0].conn?.send({ t: 'ask', run: d.run }); judge(room, m, d); } return; }
      if (side !== 0) return;
      d.score = msg.score; d.sets = msg.sets;
      tell(room, { t: 'score', match: tour.order.indexOf(m), score: msg.score, sets: msg.sets });
    },
    lost(conn) {
      const at = seats.get(conn);
      if (!at) return;
      seats.delete(conn);
      const { room, player } = at;
      player.conn = null; player.goneAt = now();
      show(room);
    },
    invitable(token, account) {
      const room = rooms.get(token), host = room?.players.find(p => p.id === room.host);
      return room && !room.tour && host?.who.account === account && room.players.length < room.settings.places ? { places: room.settings.places, rules: room.settings.rules, taken: room.players.length } : null;
    },
    listed: () => [...rooms.values()].flatMap(({ tour, token, settings: { places, rules, open = false }, host, players }) => {
      const p = tour ? undefined : players.find(q => q.id === host);
      return p?.conn && p.who.account ? [{ host: p.who.account, look: p.look, room: token, open, places, taken: players.length, rules }] : [];
    }),
    seated: account => [...rooms.values()].some(r => r.doneAt === null && r.players.some(p => !p.out && p.who.account === account)),
    sweep() {
      const t = now();
      for (const room of [...rooms.values()]) {
        if (!room.tour) {
          if (t - room.openedAt >= LOBBY_IDLE_MS) { close(room, 'closed'); continue; }
          for (const p of room.players) if (p.goneAt !== null && t - p.goneAt >= LOBBY_RETURN_MS) remove(room, p);
          continue;
        }
        if (room.doneAt !== null) {
          if (t - room.doneAt >= DONE_MS) close(room, 'closed'); else award(room);
          continue;
        }
        for (const [m, d] of [...room.duels]) {
          if (room.duels.get(m) !== d) continue;   // an earlier step of this sweep settled it
          if (d.st === 'live') { judge(room, m, d); continue; }
          if (t < deadline(room, m, d)) continue;
          settle(room, m, present(room, m, d), 'gone');
          advance(room);
        }
        // A match can be watched a moment after its start, and may fill up or close while it runs.
        const watched = JSON.stringify(watchable(room));
        if (watched !== room.watched) { room.watched = watched; tell(room, bracketMsg(room)); }
      }
    },
  };
}
