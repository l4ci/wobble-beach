import { isRunCard, RUN_BONUS_IDS, RUN_MAX_STEP, runCardFits, runPicksAllowed, type RunBonusId, type RunCard } from '../config/run-bonuses';
import { KEYS } from './keys';
import type { KeyValueStore } from './kv-repository';

/** Where a Bonus Run (#2976) stands; `game/run` moves it on. */
export interface RunState {
  readonly seed: number;
  readonly wins: number;
  readonly picks: readonly RunBonusId[];
  /** The bonuses to choose from after a win, empty when none is left: `runChoices` adds the cards (#3093). Null while a match is due. */
  readonly offer: readonly RunBonusId[] | null;
  readonly lastOffer: readonly RunBonusId[];
  readonly usedSecondChance: boolean;
  /** The gold or XP card that the due match pays (#3093). */
  readonly card: RunCard | null;
  /** The wins after which the player took a card and no bonus: which bonuses an earlier match had follows from them. */
  readonly cardWins: readonly number[];
  readonly over: boolean;
}
export interface StoredRun {
  /** Never a finished one: that run is gone, its wins are in `runBest`. */
  readonly run: RunState;
  /** How its last match ended, the player's points first; null before the first one. `stopped`: the run ended between two matches. */
  readonly last: { readonly end: 'won' | 'lost' | 'gaveUp' | 'stopped'; readonly score: readonly [number, number] } | null;
  /** The best run of the profile when this one started. */
  readonly before: number;
  /** What its matches paid so far, for the result only: the profile already has it. */
  readonly gold: number;
  readonly xp: number;
  /** The part of both that its cards paid (#3093). */
  readonly cards: { readonly gold: number; readonly xp: number };
}
/** The running Bonus Run of each profile, on this device only. The match being played is the open match (`storage/open-match`). */
export interface BonusRunStore {
  get(profileId: string): StoredRun | null;
  /** False when the store refused the write: the run goes on, but a reload finds its older state. */
  put(profileId: string, run: StoredRun): boolean;
  remove(profileId: string): void;
  /** Drops the runs of all other profiles. */
  keepOnly(profileIds: readonly string[]): void;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const sum = (v: unknown): number => natural(v) ? v : 0;
const known = (v: unknown): v is RunBonusId => RUN_BONUS_IDS.includes(v as RunBonusId);

/** Null for anything this build cannot play on, such as a bonus it does not know: such a run is over, and its wins already count. */
function runOf(v: Record<string, unknown>): StoredRun | null {
  const { seed, wins, picks, offer, lastOffer, usedSecondChance, last, before } = v;
  if (!natural(seed) || seed > 0xffffffff || !natural(wins) || wins > RUN_MAX_STEP || !natural(before) || typeof usedSecondChance !== 'boolean') return null;
  if (!Array.isArray(picks) || !picks.every(known) || !runPicksAllowed(picks) || !Array.isArray(lastOffer) || !lastOffer.every(known)) return null;
  if (offer !== null && !(Array.isArray(offer) && offer.every(id => known(id) && runPicksAllowed([...picks, id])))) return null;
  if (picks.length + (offer ? 1 : 0) > wins) return null;
  if (last !== null && !(isObj(last) && (last.end === 'won' || last.end === 'lost') && Array.isArray(last.score) && last.score.length === 2 && last.score.every(natural))) return null;
  // A run from before #3093 has no card; one that cannot be paid at this match goes, the run stays.
  const card = isRunCard(v.card) && !offer && runCardFits(wins + 1, picks) ? v.card : null, cards = isObj(v.cards) ? v.cards : {};
  return { run: { seed, wins, picks, offer: offer as RunBonusId[] | null, lastOffer, usedSecondChance, card, cardWins: Array.isArray(v.cardWins) && v.cardWins.every(natural) ? v.cardWins : [], over: false }, last: last as StoredRun['last'], before,
    // Only shown, never paid from: a missing or damaged sum counts as 0 and never costs the run.
    gold: sum(v.gold), xp: sum(v.xp), cards: { gold: sum(cards.gold), xp: sum(cards.xp) } };
}

export function createBonusRunStore(kv: KeyValueStore): BonusRunStore {
  const read = (): Map<string, StoredRun> => {
    const out = new Map<string, StoredRun>();
    try {
      const doc: unknown = JSON.parse(kv.get(KEYS.bonusRun) ?? 'null');
      if (isObj(doc) && doc.version === 1 && Array.isArray(doc.runs)) for (const e of doc.runs as unknown[]) {
        const run = isObj(e) && typeof e.profileId === 'string' ? runOf(e) : null;
        if (run) out.set((e as { profileId: string }).profileId, run);
      }
    } catch { /* an unreadable document holds no run */ }
    return out;
  };
  const write = (runs: ReadonlyMap<string, StoredRun>): boolean => {
    try {
      if (!runs.size) kv.remove(KEYS.bonusRun);
      else kv.set(KEYS.bonusRun, JSON.stringify({ version: 1, runs: [...runs].map(([profileId, { run: { over: _, ...run }, ...rest }]) => ({ profileId, ...run, ...rest })) }));
      return true;
    } catch { return false; }
  };
  return {
    get: id => read().get(id) ?? null,
    put(id, run) { const runs = read(); runs.set(id, run); return write(runs); },
    remove(id) { const runs = read(); if (runs.delete(id)) write(runs); },
    keepOnly(ids) { const runs = read(), kept = new Map([...runs].filter(([id]) => ids.includes(id))); if (kept.size < runs.size) write(kept); },
  };
}
