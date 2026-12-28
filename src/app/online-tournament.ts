import { TOUR_LOG_PART, TOUR_LOG_PARTS, TOUR_RETURN_MS, type ChallengeRules, type TourClientMsg, type TourMatchView, type TourPlayerView, type TourReport, type TourServerMsg, type TourWatch, type WatchLook } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../config/rules';
import { COLORS, DEFAULT_COLOR } from '../data/colors';
import type { TourSocket } from '../net/tournament-room';
import { SIM_VERSION } from '../sim/version';
import { newTournament, type Tournament } from '../tournament/model';
import { buildTree, podium, resolveTree } from '../tournament/tree';
import type { CupReturn } from './online/return';
import type { CupMatch, CupPage, CupPhase, CupSettings, CupUi, CupView } from '../ui/contracts/online-tournament';

const RETRY_MS = [500, 1_000, 2_000, 4_000] as const;
/** So many tries without an answer end the first way into a room; a place that is held already is tried for as long as it may exist. */
const FIRST_TRIES = 3;
/** A page that was hidden this long may hold a socket that is dead without knowing it. */
const STALE_MS = 10_000;
/** The end board of a match gives way to the bracket after this long. */
export const CUP_BACK_MS = 10_000;

/** What the online match of this page does now. `result`: once it ended. */
export interface CupPlay {
  phase: 'idle' | 'failed' | 'busy' | 'ended';
  score: [number, number];
  sets: [number, number];
  /** Once the match runs. */
  seed?: number | null;
  result?: Omit<TourReport, 'run' | 'score' | 'sets'>;
}
export interface CupLog { seed: number; length: number; sum: number; body: string }
export interface OnlineTournamentDeps {
  now(): number;
  later(run: () => void, ms: number): unknown;
  cancel(timer: unknown): void;
  /** A single-use pass, or null when the server did not give one. */
  pass(): Promise<string | null>;
  connect(): TourSocket;
  look(): WatchLook;
  /** The places this tab holds, by room: a reload comes back to its own. */
  seats: { get(token: string): string | null; set(token: string, seat: string | null): void };
  encodeRules(rules: ChallengeRules): string | null;
  decodeRules(code: string): ChallengeRules | null;
  /** The server knows public rooms. */
  mayOpen(): boolean;
  match: {
    /** Another match runs on this page. */
    taken(): boolean;
    play(room: { code: string; seat: string; role: 'host' | 'guest'; rules: ChallengeRules; /** Neither player is a guest. */ pays: boolean }): void;
    state(): CupPlay;
    log(): CupLog | null;
    /** Leaves what is left of the match and closes its board. */
    quit(): void;
  };
  /** Shows a running match of this tournament to the player, who names `pass` (#2895). */
  watch(id: string, pass: string): void;
  /** The server booked gold for this player. */
  paid(): void;
  changed(): void;
  /** Brings the tournament on screen, unless a match runs. */
  show(): void;
}
export interface OnlineTournament extends Omit<CupUi, 'list' | 'refresh'>, CupReturn {
  /** The server answered another question: it is reachable again. */
  answered(): void;
  /** Once per frame: follows this page's match. */
  update(): void;
  /** The page was hidden or shows again, or the network is back. */
  visible(on: boolean): void;
}

interface Run { id: number; match: number; seed: number | null; side: 0 | 1; told: string; report: TourReport | null; log: CupLog | null; back: unknown }
const START: CupSettings = { places: 8, rules: { custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 1 } };

/** The bracket as the server has it: the tree of the draw with every result in it. */
export function treeOf(players: readonly TourPlayerView[], seeds: number[], matches: readonly TourMatchView[]): Tournament | null {
  const tour = newTournament();
  tour.players = players.map(p => ({ name: p.look.name, color: Object.hasOwn(COLORS, p.look.color) ? p.look.color : DEFAULT_COLOR }) as Tournament['players'][number]);
  buildTree(tour, seeds);
  if (tour.order.length !== matches.length) return null;
  // A result decides who stands in a later match, so each one is read before the next.
  tour.order.forEach((m, i) => {
    resolveTree(tour);
    const { st, winner } = matches[i]!;
    if (st === 'done' && !m.done) { m.done = true; m.winner = winner; }
  });
  resolveTree(tour);
  return tour;
}

/** This device's side of a tournament between devices (#2892): one connection for the whole tournament, which comes back on its own. */
export function createOnlineTournament(d: OnlineTournamentDeps): OnlineTournament {
  let phase: CupPhase = 'new', page: CupPage = 'list', linked = false, reason: CupView['reason'] = null, token: string | null = null;
  let settings = START, you: number | null = null, host: number | null = null, owner: number | null = null;
  let players: readonly TourPlayerView[] = [], seeds: number[] = [], raw: readonly TourMatchView[] = [], matches: readonly CupMatch[] = [], tour: Tournament | null = null;
  /** The running matches this page can show, and what opens them. */
  let live: readonly TourWatch[] = [], watchPass: string | null = null;
  let socket: TourSocket | null = null, attempt = 0, tries = 0, timer: unknown = null, hiddenAt: number | null = null;
  let entry: (() => TourClientMsg | null) | null = null, entryPass = '';
  /** `run`: the match on this page. `kept`: the same one until the server has settled it, because it may ask about it after its board is closed. */
  let run: Run | null = null, kept: Run | null = null;
  let prize: number | null = null;

  const send = (msg: TourClientMsg): void => { socket?.send(msg); };
  const held = (): boolean => phase === 'room' || phase === 'running';
  /** The room this player holds while another one is asked: its connection and place stay until the other one took the player. */
  let prior: { room: string; socket: TourSocket | null } | null = null;
  function stop(): void {
    attempt++;
    if (timer !== null) d.cancel(timer);
    timer = null; linked = false;
    socket?.close(); socket = null;
  }
  function dropRun(): void { if (run?.back) d.cancel(run.back); run = null; }
  function finish(next: 'over' | 'ended', why: CupView['reason'] = null): void {
    // The winner still hears about the gold: the server books it once the matches are settled.
    if (next === 'ended' || !awaitsPrize()) stop();
    phase = next; reason = why; page = 'room';
    if (token && next === 'ended') d.seats.set(token, null);
  }
  function awaitsPrize(): boolean {
    const first = tour ? podium(tour).first : null, winner = first === null ? undefined : players[first];
    return prize === null && winner?.id === you && !winner.guest;
  }
  function reset(): void {
    stop(); prior?.socket?.close(); prior = null; dropRun(); kept = null; prize = null;
    phase = 'new'; page = 'list'; reason = null; token = null; you = host = owner = null;
    players = []; seeds = []; raw = []; matches = []; tour = null; live = []; watchPass = null; entry = null; tries = 0;
  }
  /** Everything of the last room goes, but a held place stays until the next room answers. */
  function moveOn(): void {
    const from = held() && token ? { room: token, socket } : prior;
    if (from && from !== prior) socket = null;
    prior = null; reset(); prior = from;
  }
  /** The other room did not take the player, or the player stopped waiting: back to the held one. The list says why. */
  function fallBack(why: CupView['reason']): void {
    const { room } = prior!;
    stop(); phase = 'connecting'; page = 'list'; reason = why; token = room; tries = 0; entry = rejoin(room);
    open();
  }
  /** Another room is asked while the held one waits. */
  const moving = (): boolean => prior !== null && prior.room !== token;
  function settlePrior(now: string): void {
    if (!prior) return;
    if (prior.room !== now) { prior.socket?.send({ t: 'leave' }); d.seats.set(prior.room, null); }
    prior.socket?.close(); prior = null;
  }
  function begin(first: () => TourClientMsg | null): void {
    entry = first; tries = 0; phase = 'connecting'; page = 'room'; reason = null;
    open(); d.changed();
  }
  function open(): void {
    stop();
    const mine = attempt;
    void d.pass().catch(() => null).then(pass => {
      if (mine !== attempt) return;
      if (pass === null) { again(); return; }
      entryPass = pass;
      const s = socket = d.connect();
      s.onOpen(() => { const msg = mine === attempt ? entry?.() : null; if (msg) s.send(msg); });
      s.onMessage(msg => { if (mine === attempt) receive(msg); });
      s.onClose(() => { if (mine === attempt) again(); });
    });
  }
  /** The connection did not come or broke: a held place is asked for again until the server says it is gone. */
  function again(): void {
    if (phase === 'over') { stop(); return; }
    if (linked) {
      // The server gives a lost player this long; the own page shows the same.
      const own = ownTurn(), back = d.now() + TOUR_RETURN_MS;
      matches = matches.map((m, i) => (i === own ? { ...m, until: Math.min(m.until, back) } : m));
    }
    stop(); tries++;
    if (moving() && tries >= FIRST_TRIES) fallBack('offline');
    else if (!held() && !prior && tries >= FIRST_TRIES) finish('ended', 'offline');
    else timer = d.later(() => { timer = null; open(); }, RETRY_MS[Math.min(tries, RETRY_MS.length) - 1]!);
    d.changed();
  }
  const rejoin = (room: string) => (): TourClientMsg => { const seat = d.seats.get(room); return { t: 'join', pass: entryPass, look: d.look(), room, ...(seat ? { seat } : {}) }; };

  function receive(msg: TourServerMsg): void {
    switch (msg.t) {
      case 'joined':
        linked = true; tries = 0; you = msg.you; token = msg.token; watchPass = msg.watch ?? null;
        if (reason === 'offline') reason = null;
        settlePrior(msg.token);
        d.seats.set(msg.token, msg.seat);
        entry = rejoin(msg.token);
        if (kept?.report) send({ t: 'result', ...kept.report });   // it may not have reached the server before the connection broke
        break;
      case 'room': {
        const rules = d.decodeRules(msg.rules);
        if (rules) settings = { places: msg.places, rules, ...(msg.open ? { open: true } : {}) };
        players = msg.players; host = msg.host; owner = host ?? owner;
        if (phase === 'connecting') phase = 'room';
        if (raw.length) tour = treeOf(players, seeds, raw);
        break;
      }
      case 'bracket': {
        if (phase === 'over') return;
        const before = asked(), at = d.now();
        seeds = msg.seeds; raw = msg.matches;
        tour = treeOf(players, seeds, raw);
        live = (msg.watch ?? []).filter(w => w.sim === SIM_VERSION);
        matches = raw.map(m => ({ ...m, until: at + m.left }));
        if (kept && raw[kept.match]?.st !== 'live') kept = null;
        const started = phase !== 'running';
        phase = 'running'; page = 'room';
        if (tour?.order.every(m => m.done)) finish('over');
        if (!run && (started || (asked() !== null && asked() !== before))) d.show();
        break;
      }
      case 'score': matches = matches.map((m, i) => (i === msg.match ? { ...m, score: msg.score, sets: msg.sets } : m)); break;
      case 'pair': startMatch(msg); break;
      case 'prize': prize = msg.gold; if (phase === 'over') stop(); d.paid(); break;
      case 'log': sendLog(msg.run); return;
      case 'ask':
        if (kept?.id !== msg.run) send({ t: 'here', run: msg.run, seed: null });
        else if (kept.report) send({ t: 'result', ...kept.report });
        else if (kept.seed !== null) send({ t: 'here', run: msg.run, seed: kept.seed });
        return;
      case 'end':
        if (msg.reason === 'pass') { again(); return; }
        if (phase === 'over') return;
        if (moving()) { fallBack(msg.reason); break; }
        settlePrior(token!);
        // A match that runs is between the two devices: it may end, and its board leads back to the reason.
        finish('ended', msg.reason);
    }
    d.changed();
  }
  /** The place of this player in the bracket. */
  const mine = (): number => players.findIndex(p => p.id === you);
  /** The match in which this player is asked to be ready. */
  function ownTurn(): number | null {
    const me = mine();
    const at = tour?.order.findIndex((m, i) => matches[i]?.st === 'ready' && (m.a === me || m.b === me)) ?? -1;
    return at < 0 ? null : at;
  }

  /** The same while it waits for this player's Ready; the time runs then, so nothing may stand in front of the bracket. */
  function asked(): number | null {
    const at = ownTurn();
    return at !== null && !matches[at]!.ready[tour!.order[at]!.a === mine() ? 0 : 1] ? at : null;
  }
  /** Whether this player may be shown match `i` now: never an own one (a page that was loaded again during it), nor while the own match asks for Ready or runs. */
  function watchable(i: number): 'open' | 'full' | undefined {
    const me = mine(), m = tour?.order[i], w = live.find(x => x.match === i);
    return !w || !m || run || m.a === me || m.b === me || asked() !== null ? undefined : w.full ? 'full' : 'open';
  }

  /** This player has no match in the running tournament any more. */
  function isOut(): boolean {
    const me = mine();
    return !!tour && !run && !tour.order.some(m => !m.done && (m.a === me || m.b === me));
  }

  function startMatch(msg: Extract<TourServerMsg, { t: 'pair' }>): void {
    dropRun();
    const at = tour?.order[msg.match], pays = [at?.a, at?.b].every(p => typeof p === 'number' && players[p]?.guest === false);
    run = kept = { id: msg.run, match: msg.match, seed: null, side: msg.role === 'host' ? 0 : 1, told: '', report: null, log: null, back: null };
    if (d.match.taken()) { report({ end: 'none', winner: null, sum: 0 }); run = null; return; }
    d.match.play({ code: msg.code, seat: msg.seat, role: msg.role, rules: settings.rules, pays });
  }
  function report(result: NonNullable<CupPlay['result']>, score: [number, number] = [0, 0], sets: [number, number] = [0, 0]): void {
    run!.report = { run: run!.id, ...result, score: [...score], sets: [...sets] };
    send({ t: 'result', ...run!.report });
  }
  function sendLog(id: number): void {
    const log = kept?.id === id ? kept.log : null;
    if (!log) return;
    const of = Math.max(1, Math.ceil(log.body.length / TOUR_LOG_PART));
    if (of > TOUR_LOG_PARTS) return;
    for (let part = 0; part < of; part++) send({ t: 'log', run: id, ...log, part, of, body: log.body.slice(part * TOUR_LOG_PART, (part + 1) * TOUR_LOG_PART) });
  }

  const api: OnlineTournament = {
    view: () => {
      const all = players.map(p => ({ ...p, host: p.id === host, me: p.id === you }));
      return { phase, page, linked, reason, token, settings, tour, matches: matches.map((m, i) => ({ ...m, watch: watchable(i) })), playing: run !== null, told: run === null && !!kept?.report, prize, watchable: watchPass !== null, players: all, owner: all.find(p => p.id === owner) ?? null };
    },
    now: d.now,
    go(next) {
      if (phase === 'running' || phase === 'over') return;
      if (phase === 'ended') reset();
      page = next; reason = null; d.changed();
    },
    create(next) {
      moveOn(); settings = next;
      const rules = d.encodeRules(next.rules);
      if (rules !== null) begin(() => ({ t: 'create', pass: entryPass, look: d.look(), places: next.places, rules, ...(next.open && d.mayOpen() ? { open: true } : {}) }));
    },
    join(room) {
      // After an end the same token asks again: the host may have invited a removed player back.
      if ((token === room && phase !== 'ended') || (phase === 'running' && !isOut())) { page = 'room'; reason = null; d.changed(); return; }
      moveOn(); token = room;
      begin(rejoin(room));
    },
    change(next) { const rules = d.encodeRules(next.rules); if (rules !== null) send({ t: 'settings', places: next.places, rules, ...(next.open && (settings.open || d.mayOpen()) ? { open: true } : {}) }); },
    kick(id) { send({ t: 'kick', id }); },
    ban(id) { send({ t: 'ban', id }); },
    start() { send({ t: 'start' }); },
    ready(match) { send({ t: 'ready', match }); },
    watch(match) {
      if (watchPass && watchable(match) === 'open') d.watch(live.find(x => x.match === match)!.id, watchPass);
    },
    leave() {
      if (moving()) { fallBack(null); d.changed(); return; }
      if (held()) send({ t: 'leave' }); else prior?.socket?.send({ t: 'leave' });
      if (token) d.seats.set(token, null);
      reset(); d.changed();
    },
    retry() { const room = token; if (entry && !room) begin(entry); else if (room) { reset(); token = room; begin(rejoin(room)); } },
    back() { dropRun(); d.match.quit(); d.show(); d.changed(); },
    open() { d.show(); },
    answered() { if (phase !== 'ended' && reason === 'offline') reason = null; },
    place() { const seat = token && d.seats.get(token); return run && seat ? { room: token!, seat, run: run.id, match: run.match } : null; },
    rejoin(p) { if (token === null) { d.seats.set(p.room, p.seat); api.join(p.room); } },
    resumed(p, side, seed) {
      dropRun();
      // Another new tab may have taken the place meanwhile: the page that plays holds it.
      if (token !== p.room || phase === 'ended') { reset(); d.seats.set(p.room, p.seat); api.join(p.room); }
      run = kept = { id: p.run, match: p.match, seed, side, told: '', report: null, log: null, back: null };
      send({ t: 'here', run: p.run, seed });   // the server may have heard that this page lost the match
    },
    settled(p) {
      const m = token === p.room ? raw[p.match] : undefined;
      return m?.st === 'done' ? { winner: m.winner === null ? null : m.winner === tour?.order[p.match]?.a ? 0 : 1, sets: m.sets, score: m.score } : null;
    },
    update() {
      if (!run) return;
      const now = d.match.state(), told = `${now.score.join(':')}/${now.sets.join(':')}`;
      if (run.back) {
        // The player left the end board: its timer must not close what runs next.
        if (now.phase !== 'ended') { dropRun(); d.changed(); }
        return;
      }
      if (now.phase === 'busy') {
        if (now.seed != null && run.seed === null) { run.seed = now.seed; send({ t: 'here', run: run.id, seed: now.seed }); }
        // One device tells the others the score, once per point.
        if (run.side === 0 && told !== run.told) { if (run.told) send({ t: 'score', run: run.id, score: [...now.score], sets: [...now.sets] }); run.told = told; }
        return;
      }
      if (now.phase === 'ended') {
        if (now.result?.end === 'over') run.log = d.match.log();
        report(now.result ?? { end: 'none', winner: null, sum: 0 }, now.score, now.sets);
        run.back = d.later(() => { api.back(); }, CUP_BACK_MS);
      } else {
        // The connection of the two devices did not come: that says nothing about who plays better. Leaving the match is a loss.
        report(now.phase === 'failed' ? { end: 'none', winner: null, sum: 0 } : { end: 'left', winner: run.side === 0 ? 1 : 0, sum: 0 });
        dropRun();
        if (now.phase === 'failed') d.match.quit();
        d.show();
      }
      d.changed();
    },
    visible(on) {
      if (!on) { hiddenAt ??= d.now(); return; }
      const stale = hiddenAt !== null && d.now() - hiddenAt >= STALE_MS;
      hiddenAt = null;
      if (held() && (!linked || stale)) { tries = 0; open(); d.changed(); }
    },
  };
  return api;
}
