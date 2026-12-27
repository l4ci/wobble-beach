import { describe, expect, it, vi } from 'vitest';
import { MATCH_TICKET_TTL_MS, type MatchStartReply, type MatchTicket } from '@wobble/shared/protocol';
import { breaksStreak, type AchievementProgress } from '../../../packages/server/src/achievement-progress';
import { START_MARK_MARGIN_MS, startMarkStep, ticketReleaseStep, type StoredTicket } from '../../../packages/server/src/match-store';
import { createLocalTickets, SPARE_MAX_AGE_MS, type StartAnswer, type StartNow } from '../../../src/app/local-tickets';
import { TICKETS_OFF_MS, type Reply, type SeatTimers, type TicketClient } from '../../../src/app/online/match-ticket';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import { selectCareer } from '../../../src/game/career';
import { createAppState, type Session } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { CANONICAL_VERSION } from '../../../src/profile/canonical-match';
import { seededRng } from '../../../src/sim/rng';
import { failure } from './ticket-reply';

/** #2773: a spare the server has marked cannot be released (409 `ticket-started`), so the client plays it or keeps it. */
const DECLARED = { loadout: { skin: 'bumps', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '2026-11-24', weekly: '2026-11-23' } };
const tick = () => new Promise<void>(r => setTimeout(r, 0));
const pump = async () => { for (let i = 0; i < 8; i++) await tick(); };
type Row = Pick<StoredTicket, 'id' | 'accountId' | 'mode' | 'status' | 'reason' | 'startedAt' | 'seed' | 'issuedAt' | 'version'>;

/** The start mark came to the server more than its margin before the first ticket here, as in production: a missing mark means never played. */
const START_MARK_SINCE = -START_MARK_MARGIN_MS;

/** The tickets on a client whose server side is the real mark, release and streak rules over a table of tickets. */
function rig() {
  let serverVersion = CANONICAL_VERSION;
  let now = 1_000, timerId = 0, streak = 0, progress: AchievementProgress | null = null;
  const due = new Map<number, () => void>(), rows: Row[] = [];
  const timers: SeatTimers = { set(fn) { due.set(++timerId, fn); return timerId; }, clear(h) { due.delete(h as number); } };
  const row = (id: string) => rows.find(r => r.id === id)!;
  const write = (id: string, patch: object | null): void => { if (patch) Object.assign(row(id), patch); };
  /** `held`: the mark reaches the server, the answer waits for `answer`. `lost`: it reaches the server, no answer comes. `down`: it does not reach the server. */
  let link: 'up' | 'held' | 'lost' | 'down' = 'up';
  /** The ticket requests: `held`: the server issues, the answer waits for `answer`. `down`: the request does not reach the server. */
  let issuing: 'up' | 'held' | 'down' = 'up';
  const answers: (() => void)[] = [];
  const start = vi.fn((id: string): Promise<Reply<MatchStartReply>> => {
    if (link === 'down') return Promise.resolve(failure(0, 'network'));
    const step = startMarkStep(row(id) as StoredTicket, 'acc-a', now, serverVersion); write(id, step.patch);
    if (link === 'lost') return Promise.resolve(failure(0, 'network'));
    const reply: Reply<MatchStartReply> = step.result.kind === 'ok' ? { ok: true, status: 200, body: { seed: step.result.seed } } : failure(409, 'ticket-closed');
    return link === 'held' ? new Promise(res => { answers.push(() => { res(reply); }); }) : Promise.resolve(reply);
  });
  const release = vi.fn((id: string): Promise<Reply<null>> => {
    const step = ticketReleaseStep(row(id) as StoredTicket, 'acc-a', now); write(id, step.patch);
    return Promise.resolve(step.result.kind === 'released' ? { ok: true, status: 204, body: null } : failure(409, `ticket-${step.result.kind}`));
  });
  const client: TicketClient = {
    usable: () => true, start, release,
    issue: req => {
      if (issuing === 'down') return Promise.resolve(failure(0, 'network'));
      const id = `t${rows.length + 1}`;
      rows.push({ id, accountId: 'acc-a', mode: req.mode, status: 'open', reason: null, startedAt: null, seed: 500 + rows.length, issuedAt: ++now, version: CANONICAL_VERSION });
      const reply: Reply<MatchTicket> = { ok: true, status: 201, body: { id, side: 0, mode: req.mode, initialFrame: req.initialFrame, version: CANONICAL_VERSION, expiresAt: now + MATCH_TICKET_TTL_MS, declared: DECLARED,
        rules: { mode: req.mode, turbo: req.rules.turbo, setsMode: req.rules.setsMode, level: req.level, custom: { ...req.rules.custom }, ...(req.personality ? { personality: req.personality } : {}) } } as MatchTicket };
      return issuing === 'held' ? new Promise(res => { answers.push(() => { res(reply); }); }) : Promise.resolve(reply);
    },
    bracket: vi.fn(), join: vi.fn(), rankedPass: vi.fn(), checkpoint: vi.fn(), status: vi.fn(), publicId: vi.fn(), submit: vi.fn(), register: vi.fn(),
  };
  const s: Session = createAppState({ createFxState, rng: seededRng(5) }).session;
  s.mode = 'bot'; s.level = 2; s.attract = null; s.custom = { ...CUSTOM_DEFAULT }; s.turbo = false; s.setsMode = 1;
  const tickets = createLocalTickets({ client, now: () => now, declared: () => DECLARED, account: () => 'acc-a', log: { info: () => {}, warn: () => {} }, timers });
  let profile = 'p0';
  const begin = (): StartAnswer => tickets.start(s, side => side === 0 ? profile : null, () => true);
  const press = (): StartAnswer & { kind: 'wait' } => {
    const a = begin();
    if (a.kind !== 'wait') throw new Error('expected a wait');
    return a;
  };
  /** The match opens: it uses up the bot draw it plays, as `newGame` does. */
  const opened = (next: Session['personalityDraws'][1] = ['classic', 'classic']): void => { s.personalityDraws = [s.personalityDraws[1], next]; };
  /** Waits for a start to decide and returns the decision; an opened match uses up its draw. */
  const play = async (): Promise<StartNow> => { const a = begin(); if (a.kind === 'wait') await a.until; const n = a.kind === 'wait' ? a.resume() : a; if (!n.blocked) opened(); await pump(); return n; };
  /** The server settles a won match and moves the win streak, by its own rule. */
  const win = (id: string): number => {
    const t = row(id);
    streak = breaksStreak(progress, t, rows.filter(r => r !== t).map(r => ({ ...r, playtest: false })), START_MARK_SINCE) ? 1 : streak + 1;
    t.status = 'settled'; progress = { through: { at: t.issuedAt, id } } as AchievementProgress;
    return streak;
  };
  /** Two won matches before the case: the streak is 2, and a spare for the next match is at hand. */
  const twoWins = async (): Promise<void> => { for (let i = 1; i <= 2; i++) expect(win((await play()).ticket!.id)).toBe(i); };
  /** An online ticket is issued; `playOnline` runs the first tick of its match. */
  const issueOnline = (): string => {
    const id = `t${rows.length + 1}`;
    rows.push({ id, accountId: 'acc-a', mode: 'online', status: 'open', reason: null, startedAt: null, seed: 500 + rows.length, issuedAt: ++now, version: CANONICAL_VERSION });
    return id;
  };
  const playOnline = (id: string): void => { tickets.onlinePlayed({ account: 'acc-a', profiles: [profile], expiresAt: row(id).issuedAt + MATCH_TICKET_TTL_MS }); };
  return { s, issueOnline, playOnline, start, release, press, play, win, twoWins, opened, row,
    deploy: () => { serverVersion = 'next-version'; },
    seat: (id: string) => { profile = id; }, link: (l: typeof link) => { link = l; }, issuing: (i: typeof issuing) => { issuing = i; }, answer: async () => { for (const a of answers.splice(0)) a(); await pump(); },
    timeout: async () => { const fns = [...due.values()]; due.clear(); for (const fn of fns) fn(); await pump(); }, advance: (ms: number) => { now += ms; } };
}
const calls = (fn: { mock: { calls: unknown[][] } }) => fn.mock.calls.map(([id]) => id);

describe('a spare the server has marked (#2773)', () => {
  it('a cancel during the seed wait keeps the marked ticket: the next start plays it and the streak goes on', async () => {
    const r = rig(); await r.twoWins();
    r.s.level = 3; r.link('held');                              // t3 does not fit: this start waits for its own ticket, then for its seed
    const a = r.press(); await pump();
    expect(r.row('t4').startedAt, 'the mark reached the server').not.toBeNull();
    a.cancel?.(); await r.answer(); await a.until;
    expect(calls(r.release)).not.toContain('t4');
    r.link('up');
    const next = await r.play();
    expect(next.ticket).toMatchObject({ id: 't4', seed: 503 });
    expect(r.win('t4')).toBe(3);
  });

  it('a deploy while a fetched spare waits: the start gets no seed and goes on as after a refused mark (#2787)', async () => {
    const r = rig(); await r.play();                            // t2 waits for the next match
    r.deploy();
    expect(await r.play()).toMatchObject({ ticket: null });
    expect(r.row('t2')).toMatchObject({ status: 'void', reason: 'version', startedAt: null });
    expect(calls(r.start)).toEqual(['t1', 't2']);
  });

  it('a cancel while the seed is still out: the next start joins that mark', async () => {
    const r = rig(); r.link('held');
    const a = r.press(); await pump(); a.cancel?.();
    const b = r.press(); await r.answer(); await b.until;
    expect(b.resume().ticket?.id).toBe('t1');
    expect(calls(r.start)).toEqual(['t1']);
  });

  it('a cancel before the ticket is there marks nothing and gives the ticket back', async () => {
    const r = rig(), a = r.press();
    a.cancel?.(); await a.until; await pump();
    expect(calls(r.start)).toEqual([]);
    expect(calls(r.release)).toEqual(['t1']);
  });

  it('a seed later than the wait: the start practises, the next one plays the kept ticket and the streak goes on', async () => {
    const r = rig(); r.s.personalityDraws = [['classic', 'classic'], ['classic', 'classic']];
    await r.twoWins();
    r.s.personalityDraws = [r.s.personalityDraws[0], ['classic', 'wall']];   // the match after the practice match has another bot draw
    r.link('held');
    const a = r.press(); await pump(); await r.timeout(); await a.until;
    expect(a.resume()).toMatchObject({ ticket: null, unpaid: true });
    r.opened(); await pump(); await r.answer();                 // the seed arrives after the start went ahead
    r.link('up');
    const next = await r.play();
    expect(next.ticket).toMatchObject({ id: 't3', seed: 502 });
    expect(calls(r.release)).not.toContain('t3');
    expect(r.win('t3')).toBe(3);
    // The kept ticket played its own draw; the put-off one comes next, on the ticket that was asked for it.
    expect(r.s.personalityDraws[0]).toEqual(['classic', 'wall']);
    const after = await r.play();
    expect(after.ticket?.id).toBe('t4');
    expect(r.win('t4')).toBe(4);
  });

  it('a career start is refused without its seed and plays the same ticket on the next tap', async () => {
    const r = rig(); selectCareer(r.s, CAREER_OPPONENTS[0]!.id); r.link('held');
    const a = r.press(); await pump(); await r.timeout(); await a.until;
    expect(a.resume()).toMatchObject({ blocked: true, refusal: 'start-mark-timeout' });
    await r.answer();
    expect((await r.play()).ticket).toMatchObject({ id: 't1', seed: 500 });
    expect(calls(r.release)).toEqual([]);
  });

  it('a mark whose answers were all lost is sent again by the next start', async () => {
    const r = rig(); await r.twoWins();
    r.link('lost');
    const a = r.press(); await pump();
    for (let i = 0; i < 3; i++) await r.timeout();
    await a.until; expect(a.resume().ticket).toBeNull(); r.opened(); await pump();
    expect(calls(r.release)).not.toContain('t3');
    r.link('up');
    expect((await r.play()).ticket?.id).toBe('t3');
    expect(r.win('t3')).toBe(3);
  });

  /** A start loses every mark answer of t3 and practises; the bot draws after it are distinct, and `issuing` is what its request ahead meets. */
  const lostMark = async (issuing: 'held' | 'down') => {
    const r = rig(); await r.twoWins();
    r.s.personalityDraws = [r.s.personalityDraws[0], ['classic', 'wall']];
    r.link('lost'); r.issuing(issuing);
    const a = r.press(); await pump();
    for (let i = 0; i < 3; i++) await r.timeout();
    await a.until; expect(a.resume().ticket).toBeNull();
    r.opened(['classic', 'lobber']); await pump();
    r.link('up');
    return r;
  };

  it('lost mark answers and a failed request ahead: after the backoff the marked ticket plays first and the streak goes on', async () => {
    const r = await lostMark('down');
    expect((await r.play()).ticket, 'practice during the backoff').toBeNull();
    r.issuing('up'); r.advance(TICKETS_OFF_MS);
    expect((await r.play()).ticket).toMatchObject({ id: 't3', seed: 502 });
    expect(r.win('t3')).toBe(3);
    expect((await r.play()).ticket?.id).toBe('t4');
    expect(r.win('t4')).toBe(4);
  });

  it('a restart while the request ahead still runs plays the marked ticket first and the streak goes on', async () => {
    const r = await lostMark('held');
    const b = r.press(); await r.answer(); await b.until;
    expect(b.resume().ticket).toMatchObject({ id: 't3', seed: 502 });
    r.opened(); r.issuing('up'); await pump();
    expect(r.win('t3')).toBe(3);
    expect((await r.play()).ticket?.id).toBe('t4');
    expect(r.win('t4')).toBe(4);
  });

  it('a cancelled start it does not fit leaves it for the next fitting one, also after SPARE_MAX_AGE_MS', async () => {
    const r = rig(); r.link('held');
    const a = r.press(); await pump(); a.cancel?.(); await r.answer(); r.link('up');
    r.s.level = 3;
    const b = r.press(); await b.until; b.cancel?.();           // t2 replaced t1 as the spare, but no match was played on it
    r.advance(SPARE_MAX_AGE_MS); r.s.level = 2;
    expect((await r.play()).ticket?.id).toBe('t1');
    expect(calls(r.release)).not.toContain('t1');
  });

  /** Two wins, then a cancelled start leaves t3 marked. */
  const cancelled = async () => {
    const r = rig(); await r.twoWins(); r.link('held');
    const a = r.press(); await pump(); a.cancel?.(); await r.answer(); r.link('up');
    expect(r.row('t3').startedAt, 'the mark reached the server').not.toBeNull();
    return r;
  };

  it('a match on a newer ticket drops it: the streak breaks once and goes on from that match (#2794)', async () => {
    const r = await cancelled();
    r.s.level = 3;
    expect((await r.play()).ticket?.id).toBe('t4');
    expect(r.win('t4'), 't3 lies open before it').toBe(1);
    r.s.level = 2;
    const back = (await r.play()).ticket!.id;
    expect(back).not.toBe('t3');
    expect(r.win(back)).toBe(2);
    expect(calls(r.release)).not.toContain('t3');
  });

  it('a newer match of another profile leaves it: the server counts each profile on its own (#2794)', async () => {
    const r = await cancelled();
    r.seat('p1'); r.s.level = 3;
    expect((await r.play()).ticket?.id).toBe('t4');
    r.seat('p0'); r.s.level = 2;
    expect((await r.play()).ticket?.id).toBe('t3');
    expect(r.win('t3')).toBe(3);
  });

  it.each(['the spare', 'replaced by a newer spare'])('an online match on a newer ticket drops it too, %s: the streak breaks once (#2794)', async where => {
    const r = await cancelled();
    if (where !== 'the spare') { r.s.level = 3; const b = r.press(); await b.until; b.cancel?.(); }
    const online = r.issueOnline(); r.playOnline(online);
    expect(r.win(online), 't3 lies open before it').toBe(1);
    r.s.level = 2;
    const back = (await r.play()).ticket!.id;
    expect(back).not.toBe('t3');
    expect(r.win(back)).toBe(2);
    expect(calls(r.release)).not.toContain('t3');
  });

  it('an online match on a newer ticket gives an older unmarked spare back: the streak goes on (#2794)', async () => {
    const r = rig(); await r.twoWins();                         // t3 is the spare, no start took it
    const online = r.issueOnline(); r.playOnline(online);
    expect(r.win(online)).toBe(3);
    const back = (await r.play()).ticket!.id;
    expect(r.win(back), `played ${back}`).toBe(4);
    expect(r.row('t3')).toMatchObject({ status: 'void', reason: 'released' });
  });

  it('a spare whose mark is in flight is dropped without a release (#2794)', async () => {
    const r = rig(); await r.twoWins(); r.link('held');
    const a = r.press(); await pump(); a.cancel?.();
    r.playOnline(r.issueOnline());
    await r.answer(); r.link('up');
    expect((await r.play()).ticket?.id).not.toBe('t3');
    expect(calls(r.release)).not.toContain('t3');
  });

  it('an online match on an older ticket leaves a newer spare (#2794)', async () => {
    const r = rig(), online = r.issueOnline(); await r.twoWins();   // the spare is t4
    r.playOnline(online);
    expect((await r.play()).ticket?.id).toBe('t4');
    expect(calls(r.release)).toEqual([]);
  });

  it('an online match of another profile, or on an older ticket, leaves it (#2794)', async () => {
    const r = rig(); await r.twoWins();
    const older = r.issueOnline();
    r.s.level = 3; r.link('held');
    const a = r.press(); await pump(); a.cancel?.(); await r.answer(); r.link('up');
    expect(r.row('t5').startedAt, 'the mark reached the server').not.toBeNull();
    r.playOnline(older);
    r.seat('p1'); r.playOnline(r.issueOnline()); r.seat('p0');
    expect((await r.play()).ticket?.id).toBe('t5');
  });

  it('a mark that never reached the server leaves no open ticket: a start it does not fit gives it back', async () => {
    const r = rig(); r.link('down');
    const a = r.press(); await pump(); a.cancel?.();
    for (let i = 0; i < 3; i++) await r.timeout();
    r.link('up'); r.s.level = 3;
    expect((await r.play()).ticket?.id).toBe('t2');
    expect(r.row('t1')).toMatchObject({ status: 'void', reason: 'released' });
  });
});
