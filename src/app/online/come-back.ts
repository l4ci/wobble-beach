import { BRACKET, BRACKET_UNPAID, RANKED, TEAM_ROOM, UNRATED } from '../../config/match-policy';
import type { OnlineConnOps } from '../../game/online-conn';
import type { OnlineStart } from '../../game/online-match';
import { resumeOnline } from '../../game/online-resume';
import type { AppState } from '../../game/state';
import type { HandshakeResult } from '../../net/handshake';
import { ConnectError } from '../../net/connect-error';
import type { PeerLink } from '../../net/webrtc';
import type { SeatTimers } from './match-ticket';
import { createReconnect, type ReconnectPorts } from './reconnect';
import type { ReturnOrder } from './return';
import type { OnlineAttempt, OnlineAttemptState, OnlineSession } from './session';

/** The parts of the online service that the search uses. */
export interface SearchTools {
  attempts: OnlineSession['attempts'];
  /** A fresh attempt, without the player's own start of something else. */
  clearAttempt(): void;
  /** While it looks, the match runs for the server. */
  searching(on: boolean): void;
  isSearching(): boolean;
  ports: ReconnectPorts<OnlineAttemptState>;
  conn: Pick<OnlineConnOps, 'apply'>;
  holdSeat(token: string): void;
  now(): number;
  timers: SeatTimers;
  /** Loads the moves (#2982) and the code of two against two (#3000) when the rules carry them: the past of the match cannot be played without them. */
  codeFor(rules: HandshakeResult['rules']): Promise<void>;
  play(g: OnlineAttempt, result: HandshakeResult, side: 0 | 1, l: PeerLink, from: { start(s: OnlineStart): void; weekendFactor: number }): void;
}
export type ReturnSearch = (tools: SearchTools) => Promise<boolean>;
export const comeBackSearch = (app: AppState, order: ReturnOrder): ReturnSearch => tools => find(app, tools, order);

/** Looks for the player who waits, asks for the inputs, and goes on with the match (#2964). Never past the time that is left. */
async function find(app: AppState, x: SearchTools, { side, room: was, leftMs, away, past }: ReturnOrder): Promise<boolean> {
  const { attempts, clearAttempt, conn, timers, now } = x;
  x.searching(true); clearAttempt();
  const g = attempts.current(), policy = was.bracket ? (was.bracket === 'paid' ? BRACKET : BRACKET_UNPAID) : was.ranked ? RANKED : was.result.rules.team ? TEAM_ROOM : UNRATED, since = now();
  let until = since + leftMs, missing = 0;
  // The steps of a fresh match to this seat: a search is seated, a code match hosts or joins (`game/online-conn.ts` refuses a mix).
  if (was.quick) {
    conn.apply({ type: 'quick', policy, rankedMode: was.rankedMode, since });
    conn.apply({ type: 'searching' }); conn.apply({ type: 'seated', role: side === 0 ? 'host' : 'guest', code: was.code });
  } else if (side === 0) { conn.apply({ type: 'hosting', privateRoom: was.privateRoom, policy }); conn.apply({ type: 'roomCode', code: was.code }); }
  else conn.apply({ type: 'joining', code: was.code, privateRoom: was.privateRoom, policy });
  if (side === 0) conn.apply({ type: 'connecting' });
  x.holdSeat(was.seat);
  g.run(r => { r.pinned = was.peer; r.ticket = was.ticket; if (was.challenge) r.challengeRules = was.result.rules; });
  const finder = createReconnect<OnlineAttemptState>({
    ...x.ports, linkNeeded: () => true, playlist: () => was.result.playlist, phase: () => 'reconnecting', reconnectSince: () => since,
    match: { checkDeadlines() {}, reconnectDeadline: () => until, holdsResult: () => false, linkLost() {}, linkRestored() {} },
    // The room is gone: the other player ended the match or left too.
    connectPeer: options => x.ports.connectPeer(options).catch(e => { if (e instanceof ConnectError && e.reason === 'not-found' && ++missing === 3) until = 0; throw e; }),
  });
  // The socket closes with the attempt at the latest here, so the other player's wait ends as it does for a page that never came back.
  const over = (): void => { if (x.isSearching() && g.isCurrent()) { x.searching(false); clearAttempt(); } };
  const limit = timers.set(over, leftMs);
  try { await x.codeFor(was.result.rules); } catch { timers.clear(limit); over(); return false; }
  while (g.isCurrent() && now() < until) {
    await finder.reconnect(g);
    const l = g.run(r => (r.linkState === 'up' ? r.link : null));
    if (!l) break;
    try {
      const got = await past(l);
      if (!g.isCurrent()) return false;
      if (now() >= until || g.run(r => r.link) !== l) { l.close(); continue; }
      const at = now(), gone: [number, number] = [...away];
      gone[side]! += at - since;
      x.play(g, was.result, side, l, { weekendFactor: was.weekendFactor, start: s => resumeOnline(app, s, { past: got, pause: was.pause, away: gone, leftMs: until - at }) });
      conn.apply({ type: 'found' });   // the pair stands as after a first link: its end takes a rematch and shows its errors
      x.searching(false); timers.clear(limit);
      return true;
    } catch (e) { l.close(); if (e instanceof Error && e.name === 'OtherMatch') break; }   // asked again, they are the same
  }
  timers.clear(limit); over();
  return false;
}
