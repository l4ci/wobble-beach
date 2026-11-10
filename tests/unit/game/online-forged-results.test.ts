import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { PAUSE_ABANDON_MS, PAUSE_BUDGET_MS } from '../../../src/config/net';
import type { EffectSinks } from '../../../src/game/effects-bridge';
import { createHud } from '../../../src/game/hud-state';
import { createPauseControl } from '../../../src/game/online-control';
import { onlineMatch } from '../../../src/game/online-match';
import { nameOf, tickGame, type TickDeps } from '../../../src/game/session';
import { createAppState, type AppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import { parseNetMsg, type Cosmetics, type NetMsg, type PauseTerminal, type PauseWire } from '../../../src/net/protocol';
import { seededRng } from '../../../src/sim/rng';
import type { InputFrame, Side } from '../../../src/sim/types';
import { fakeLink } from '../net/fake-channel';

const MATCH = 7;
const acct = (reason: 'menu' | null, used: number, seq: number, elapsed = 0) => ({ reason, used, elapsed, held: 0, seq });

/** A guest pause module with a hand-driven clock. `local.point` is what the guest's own sim has seen. */
function guest() {
  const clock = { ms: 0 }, local = { point: false }, sent: PauseWire[] = [], ended: PauseTerminal[] = [];
  const c = createPauseControl({
    side: 1, match: MATCH, now: () => clock.ms, hasPoint: () => local.point,
    send: m => sent.push(m), changed: () => {}, ended: r => ended.push(r), reconnected: () => {},
  });
  /** Messages cross the same parser the wire uses, so a forged one has to be well-formed to get this far. */
  const feed = (msg: object) => {
    const parsed = parseNetMsg(JSON.parse(JSON.stringify(msg)));
    if (!parsed) throw new Error('forged message does not parse');
    c.receive(parsed as PauseWire);
  };
  return { c, clock, local, sent, ended, feed };
}
const forfeitAgainstGuest = { id: 1, winner: 0 as const, reason: 'forfeit' as const };
const forge = (g: ReturnType<typeof guest>, guestUsed: number, point: boolean, result: PauseTerminal, seq = 0, guestElapsed = 0) => {
  g.feed({ t: 'pause-state', match: MATCH, serial: 1, rev: 1, accounts: [acct(null, 0, 0), acct('menu', guestUsed, seq, guestElapsed)], point });
  g.feed({ t: 'pause-prepare', match: MATCH, rev: 1, result });
  g.feed({ t: 'pause-commit', match: MATCH, result });
};

describe('guest rejects a forged forfeit (pause-state, pause-prepare, pause-commit)', () => {
  it('ignores a forfeit when the guest never paused and saw no point, even at 0:0', () => {
    const g = guest();
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest);
    expect(g.ended).toEqual([]);
    expect(g.c.result).toBeNull();
    expect(g.sent.some(m => m.t === 'pause-accept')).toBe(false);
  });

  it('ignores a forfeit when the guest paused briefly and the host claims a long pause', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += 1_000;
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([]);
    expect(g.sent.some(m => m.t === 'pause-accept')).toBe(false);
  });

  it('ignores a forfeit when the guest paused long enough but saw no point itself', () => {
    const g = guest();
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS + 1_000;
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([]);
  });

  it('ignores an automatic forfeit the guest own pause time does not reach', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS + 1_000;
    forge(g, 0, true, forfeitAgainstGuest, 1, PAUSE_ABANDON_MS);   // the host's clock says the abandon limit passed
    expect(g.ended).toEqual([]);
  });

  it('still accepts the forfeit when the guest paused past the budget after a point', () => {
    const g = guest();
    g.local.point = true;
    g.c.change('menu'); g.clock.ms += PAUSE_BUDGET_MS + 1_000;
    forge(g, PAUSE_BUDGET_MS, true, forfeitAgainstGuest, 1);
    expect(g.ended).toEqual([forfeitAgainstGuest]);
  });
});

const IDLE: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };
const RIGHT: InputFrame = { ...IDLE, right: true, axis: 1 };
const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };
const FRAME_MS = 1000 / 60;

/** Two real peers over the fake channel; both move all the time, so nobody is ever idle. */
function activeDuel() {
  const clock = { ms: 0 };
  const link = fakeLink({ seed: 3, minLatency: 1, maxLatency: 3 });
  const peers = ([0, 1] as const).map(side => {
    const app = createAppState({ rng: seededRng(side + 1), ballStyleCount: 14 });
    const sinks = {
      hud: createHud(), faces: app.session.faces, mode: () => app.session.mode, rand: () => 0.5,
      blobColor: (i: number) => app.session.match.blobs[i].color, nameOf: (i: number) => nameOf(app, i),
      onOnlineForfeit() {}, onGameOver() {}, onOnlineAfk() {},
      hitSound() {}, wallSound() {}, netSound() {}, pointSound() {}, matchEndSound() {}, countdownSound() {}, serveSound() {},
      buzz() {}, spawnParticles() {}, sandSpray() {}, landNear() {}, onNextSet() {}, onMatchRestarted() {}, onTournamentDue() {},
    } as unknown as EffectSinks;
    let n = 0;
    const deps: TickDeps = { rng: seededRng(99), controls: () => [n++ % 40 < 20 ? RIGHT : IDLE, IDLE], updateDecor() {}, sinks };
    onlineMatch(app).start({ result: HS, side, channel: link.ends[side], build: 'b', now: () => clock.ms });
    return { app, deps };
  }) as [{ app: AppState; deps: TickDeps }, { app: AppState; deps: TickDeps }];
  return {
    peers, link,
    runTo(ms: number) { while (clock.ms < ms) { clock.ms += FRAME_MS; link.advance(); for (const p of peers) tickGame(p.app, p.deps); } },
  };
}

describe('guest rejects forged AFK results (afk-prepare, afk-commit, decideAfk)', () => {
  const forgedPrepare = (d: ReturnType<typeof activeDuel>, deadlines: [number | null, number | null]): NetMsg => {
    const g = d.peers[1].app.session.online;
    return { t: 'afk-prepare', match: g.seed, epoch: 1, cutoff: g.runner!.ticks + g.delay + 12, deadlines } as NetMsg;
  };

  it.each([
    ['plain', false],
    ['after a forged afk-state that says the guest expired', true],
  ])('rejects deadlines [null,0] while both players are active (%s)', (_name, forgeState) => {
    const d = activeDuel();
    d.runTo(5_000);
    const guestApp = d.peers[1].app, o = guestApp.session.online;
    d.link.ends[0].send({ t: 'afk-state', v: 1, match: o.seed, serial: 9_999, elapsed: forgeState ? [0, 30_000] : [0, 0] } as NetMsg);
    d.link.ends[0].send(forgedPrepare(d, [null, 0]));
    d.runTo(5_200);
    expect(o.afkRun).toBeNull();
    expect(o.terminal.pending).toBeNull();
    // Even if the host then replays the guest's own evidence as a commit, nothing ends.
    d.runTo(6_000);
    d.link.ends[0].send({ t: 'afk-commit', match: o.seed, epoch: 1, evidence: { score: [0, 0], sets: [0, 0], setScores: [], points: 0 } } as unknown as NetMsg);
    d.runTo(6_500);
    expect(o.phase).toBe('playing');
    expect(o.terminal.outcome).toBeNull();
    expect(o.terminal.closed).toBe(false);
  });

  it('still opens a settlement whose deadlines only name the host side', () => {
    const d = activeDuel();
    d.runTo(5_000);
    const o = d.peers[1].app.session.online;
    d.link.ends[0].send(forgedPrepare(d, [0, null]));
    d.runTo(5_200);
    expect(o.afkRun?.epoch).toBe(1);
  });
});
