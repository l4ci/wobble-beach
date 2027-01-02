import { offRecord } from '../game/match-counts';
import { runMatch } from '../game/run-match';
import { ownTeamSide } from '../game/team-match';
import { itemSeasons } from './seasons';
import { statsIn } from '../profile/model';
import { settleEarlyEnd, settleGame, type EarlyEndOutcome, type Outcome, type Settlement } from '../profile/settle';

import type { Profile } from '../config/types';
import type { Session } from '../game/state';
import type { Side } from '../sim/types';
import type { AchievementUnlock } from '../profile/achievements';
import type { Rarity } from '../data/rarity';
import type { GameAwardView } from '../profile/economy';
import type { EconomyPort } from './economy-port';
import type { SaveRepository, SaveResult } from '../storage/repository';

/** The career opponent of a local bot game (#1725), for the human's settlement. */
export interface CareerContext { career: string; careerName: string; careerGold?: boolean; careerProgress?: boolean }

/** What ended, for one seat; the settlement adds the seat's name and side. */
export type SettleInput =
  | (Omit<Extract<Outcome, { kind: 'game' }>, 'name' | 'side'> & { career?: CareerContext })
  | Omit<Extract<Outcome, { kind: 'forfeit' }>, 'name' | 'side'>
  | Omit<Extract<Outcome, { kind: 'giveup' }>, 'name' | 'side'>
  | Omit<EarlyEndOutcome, 'name' | 'side'>;

/** One seat's result: its profile, its side and what ended. */
export interface SeatResult { p: Profile; side: Side; input: SettleInput }

/** A settled result: the end cards per side, whether every stats write landed, and the step that shows it. */
export interface Booked {
  views: readonly [GameAwardView | null, GameAwardView | null];
  saved: Promise<boolean>;
  /**
   * Shows the result: the end cards (`lastAwards`, not for a forfeit, which pays none), the unlock toasts, the profile button.
   * `cards: false` keeps the end cards of a newer match on screen and shows only the toasts and the profile button.
   */
  publish(opts?: { cards?: boolean }): void;
}

export interface SettlementDeps {
  session: Pick<Session, 'arena' | 'stats' | 'weekendFactor' | 'lastAwards' | 'profile' | 'matchIdentity' | 'mode' | 'matchVariant' | 'online'>;
  repo: Pick<SaveRepository, 'saveStats'>;
  /** The local hour of the result (hour feats); read once per seat, so each side keeps its own reading. */
  hour: () => number;
  reportSave: (saved: Promise<SaveResult>) => void;
  /** Saves the profiles: the milestone items of a level reached are in the inventory. */
  saveProfile: () => void;
  announceUnlocks: (profileId: string, unlocks: readonly AchievementUnlock[]) => void;
  announceRaritiesOpened?: (profileId: string, rarities: readonly Rarity[]) => void;
  refreshProfileButton: () => void;
  /** The award guard (#1346, #1997): a profile whose numbers the server owns keeps its server gold, XP and items. */
  economy: Pick<EconomyPort, 'settle' | 'awardsLocally'>;
}

export type SettlementService = ReturnType<typeof createSettlement>;

/**
 * The rewards of one match, empty until its result settles. A later match gets its own object, so a held one never changes to its
 * rewards. `ticketId`: the local ticket the match ended on, set when its log goes out; absent for any other match.
 */
export interface MatchAwards { readonly identity: number; ticketId?: string; views: Booked['views'] }
const courtAwards = new WeakMap<object, MatchAwards>();

/**
 * The rewards of the match on court (#2716). A match hands its log over before or after its result settles, so the log keeps this
 * object from the match end on: the settlement fills it, and an upload that fails later reads it instead of the session.
 */
export function matchAwards(session: Pick<Session, 'matchIdentity'>): MatchAwards {
  const known = courtAwards.get(session);
  if (known?.identity === session.matchIdentity) return known;
  const awards: MatchAwards = { identity: session.matchIdentity, views: [null, null] };
  courtAwards.set(session, awards);
  return awards;
}

/** The gold and XP a queued result expects for `side` (#1346): the reward its own match settled with, else nothing. */
export function estimateFor(awards: MatchAwards, side: Side): { gold: number; xp: number } {
  const award = awards.views[side];
  return { gold: award?.gold ?? 0, xp: award?.xp ?? 0 };
}

/**
 * The server refused the log of a local match for good (#2683, #2788): it booked nothing, so the result on screen shows no reward,
 * as an unpaid match. Only the sides whose numbers the server owns (`booksFor`) lose their card: the client paid any other side
 * itself. Another match on screen keeps its cards.
 */
export function endUnpaid(session: Pick<Session, 'matchIdentity' | 'lastAwards'>, ticketId: string, booksFor: (side: Side) => boolean): void {
  if (matchAwards(session).ticketId !== ticketId) return;
  const [a, b] = session.lastAwards;
  session.lastAwards = [booksFor(0) ? null : a, booksFor(1) ? null : b];
}

/**
 * Owns "result in; stats, profile, end cards and toasts out" for every result kind: game, forfeit, AFK and departure end.
 * The order is fixed: the guarded settle rule, the stats write, the profile write when a level granted milestone items; then,
 * on `publish`, the end cards (`lastAwards`), the unlock toasts and the profile button. The caller decides when to publish:
 * a game and a forfeit at once, an AFK or departure end only after its stats write landed (`saved`).
 */
export function createSettlement(d: SettlementDeps) {
  const S = d.session;
  function settleSeat(p: Profile, side: Side, input: SettleInput, seasons: ReturnType<typeof itemSeasons>, unpaid: boolean): Settlement {
    const st = statsIn(S.stats, p.id), ctx = { weekendFactor: S.weekendFactor, hour: d.hour(), inventory: p.inventory, seasons, offRecord: offRecord(S), run: runMatch(S)?.rules };
    const name = p.name;
    switch (input.kind) {
      case 'afk': case 'departure': return d.economy.settle(p, st, () => settleEarlyEnd(st, { ...input, name, side }, ctx));
      case 'forfeit': return d.economy.settle(p, st, () => settleGame(st, { ...input, name, side }, ctx));
      case 'giveup': return d.economy.settle(p, st, () => settleGame(st, { ...input, name, side }, { ...ctx, unpaid }));
      case 'game': {
        const { career, ...game } = input;
        return d.economy.settle(p, st, () => settleGame(st, { ...game, result: { ...game.result, arena: S.arena ?? 'beach' }, name, side }, { ...ctx, ...career, unpaid }));
      }
    }
  }

  /** Settles each seat of one result into its stats and writes them; nothing shows before `publish`. */
  function settle(seats: readonly SeatResult[], unpaid = false): Booked {
    const seasons = itemSeasons();
    const views: [GameAwardView | null, GameAwardView | null] = [null, null];
    const settled: { p: Profile; unlocks: readonly AchievementUnlock[]; rarities: readonly Rarity[] }[] = [], writes: Promise<SaveResult>[] = [];
    for (const { p, side, input } of seats) {
      const { view, unlocks, raritiesOpened } = settleSeat(p, side, input, seasons, unpaid);
      const saved = d.repo.saveStats(p.id, statsIn(S.stats, p.id));
      d.reportSave(saved); writes.push(saved);
      if (view?.levelItems) d.saveProfile();   // the milestone items are in the inventory now
      views[side] = view; settled.push({ p, unlocks, rarities: d.economy.awardsLocally(p.id) ? raritiesOpened : [] });
    }
    // A queued result goes by seat: in a team match the profile has the first one, on whichever side it played (#3327).
    const own = ownTeamSide(S);
    matchAwards(S).views = typeof own === 'number' ? [views[own], null] : views;
    const forfeit = seats.some(s => s.input.kind === 'forfeit');
    return {
      views,
      saved: Promise.all(writes).then(rs => rs.every(r => r.ok)),
      publish(opts) {
        if (!forfeit && opts?.cards !== false) S.lastAwards = [...views];   // new tuple per result: the game-over overlay builds the cards only for a new reference
        for (const { p, unlocks, rarities } of settled) {
          d.announceUnlocks(p.id, unlocks);
          d.announceRaritiesOpened?.(p.id, rarities);
          if (p === S.profile) d.refreshProfileButton();
        }
      },
    };
  }
  return { settle };
}
