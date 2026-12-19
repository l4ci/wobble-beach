import { type MatchDeclared, type MatchTicketMode, type VerifiedResult } from '@wobble/shared';
import type { QuestState } from '../../../src/config/quests';
import { activateQuests, captureQuestMatch, settleQuestMatch } from '../../../src/profile/quest-model';
import { questEventAt } from '../../../src/profile/quest-catalogue';
import { questInventory } from '../../../src/profile/quest-inventory';
import { newProfileStats } from '../../../src/profile/model';
import { decodeProfiles } from '../../../src/storage/profile-codec';
import { encodeStats } from '../../../src/storage/stats-codec';

// The client side of the server quest tests (#1345): the client's own reducers, run on the same period, inventory and result
// the server sees, so a test can demand that the server ends where the client does. Both run in claim mode (#1408): a match
// finishes a quest, only its claim pays it.
export const ZONE = 'Europe/Berlin';
/** 1970-01-02 00:00 in Berlin (UTC+1). */
const midnight = Date.UTC(1970, 0, 1, 23);

export const profileBody = (id: string, inventory: string[] = []) =>
  ({ id, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory });
const inventoryOf = (id: string, inventory: string[] = []) => questInventory(decodeProfiles(JSON.stringify([profileBody(id, inventory)]), null, () => id).profiles[0]!);

/** A stats document whose quest state pins `zone`, as the client writes it at its first assignment. */
export function statsBody(id: string, zone: string, inventory: string[] = []): unknown {
  const st = newProfileStats();
  st.quests = activateQuests(undefined, { profileId: id, now: 0, zone, inventory: inventoryOf(id, inventory), intentional: false, event: questEventAt(0) }).state;
  return JSON.parse(encodeStats(st)) as unknown;
}

export interface ClientMatch {
  issuedAt: number; settledAt: number; mode: MatchTicketMode; level: number; declared: MatchDeclared; result: VerifiedResult; side?: 0 | 1;
  custom?: { on: boolean; speed: number; sets: number; points: number; deuce: boolean; gravity: number; ball: number; touches: number; net: number; bounce: number; blob: number; golden: boolean; time: number; catchup: boolean; speedup: boolean; jump: number };
}
/** What the client's reducers leave after its matches: the state, and the quests they finished (claim mode, #1408) with their gold. */
export interface ClientCredit { state: QuestState; finished: string[]; gold: number }
/** The finished quests of a state that wait for their claim (no receipt), in every period it holds. */
export const finishedOf = (s: QuestState | null | undefined) =>
  s ? [s.daily, s.weekly, ...s.archived].flatMap(p => p.quests.filter(q => q.progress >= q.target && !q.receipt)) : [];

/** The client's quest service steps for one match: reserve at start, keep that period through settlement, settle the result. */
function step(previous: QuestState | undefined, id: string, inventory: string[], m: ClientMatch): { state: QuestState; gold: number } {
  const inv = inventoryOf(id, inventory), side = m.side ?? 0, r = m.result;
  const start = activateQuests(previous, { profileId: id, now: m.issuedAt, zone: previous?.zone ?? ZONE, inventory: inv, intentional: false, event: questEventAt(m.issuedAt) }).state;
  const custom = m.custom ? { arena: 0, daytime: 0, ...m.custom } : { on: false, speed: 1, sets: 1, points: 15, deuce: true, gravity: 1, ball: 1, touches: 3, net: 1, bounce: 1, blob: 1, golden: false, time: 0, catchup: false, speedup: false, jump: 1, arena: 0, daytime: 0 };
  const capture = captureQuestMatch(start, {
    matchId: r.ticketId, profileId: id, side, rules: { mode: m.mode, custom, turbo: false, setsMode: 1 },
    loadout: { color: m.declared.loadout.color, items: [m.declared.loadout.skin, ...m.declared.loadout.parts], ball: m.declared.loadout.ball },
    ...(m.mode === 'bot' ? { botLevel: m.level } : {}),
  });
  const held = activateQuests(start, { profileId: id, now: m.settledAt, zone: start.zone, inventory: inv, intentional: false, inFlightInstanceIds: capture.instanceIds, event: questEventAt(m.settledAt) }).state;
  const endKind = r.ending === 'afk' ? 'afk' : r.ending === 'departure' ? 'abandoned' : 'normal';
  return settleQuestMatch(held, { ...capture, sequence: held.settlementSequence + 1 }, {
    endKind, winner: r.winner, setScores: r.setScores, touches: r.touches ?? [0, 0], smashes: r.smashes,
  }, { claim: true });
}

export const questClient = {
  midnight,
  settleAll(id: string, matches: ClientMatch[], inventory: string[] = []): ClientCredit {
    let state: QuestState | undefined;
    for (const m of matches) state = step(state, id, inventory, m).state;
    const finished = finishedOf(state);
    return { state: state!, finished: finished.map(q => q.id).sort(), gold: finished.reduce((g, q) => g + q.gold, 0) };
  },
  settle(id: string, m: ClientMatch, inventory: string[] = []): ClientCredit { return questClient.settleAll(id, [m], inventory); },
  /** The first profile id whose week of `at` holds the W01 visit quest, by the client's own draw. */
  visitingProfile(at: number): string {
    for (let n = 0; n < 400; n++) {
      const id = `v${n}`;
      const week = activateQuests(undefined, { profileId: id, now: at, zone: ZONE, inventory: inventoryOf(id), intentional: false, event: questEventAt(at) }).state.weekly;
      if (week.quests.some(q => q.typeId === 'W01')) return id;
    }
    throw new Error('no visiting profile');
  },
  /** The first profile id whose weekly board drawn at `at` with the running event holds the event quest W15 (#1586); `e0` when none does. */
  eventProfile(at: number): string {
    for (let n = 0; n < 400; n++) {
      const id = `e${n}`;
      const week = activateQuests(undefined, { profileId: id, now: at, zone: ZONE, inventory: inventoryOf(id), intentional: false, event: questEventAt(at) }).state.weekly;
      if (week.quests.some(q => q.typeId === 'W15')) return id;
    }
    return 'e0';
  },
  /** The first profile id whose quests of 1970-01-01 a won default bot match finishes, so a test sees a claimable quest. */
  creditingProfile(): string {
    for (let n = 0; n < 200; n++) {
      const id = `q${n}`;
      const won: VerifiedResult = { ticketId: 't', mode: 'bot', version: 'v', winner: 0, score: [15, 3], sets: [1, 0], setScores: [[15, 3]], smashes: [1, 2], touches: [30, 12], ticks: 100, playSeconds: 2, checksum: 1 };
      const declared: MatchDeclared = { loadout: { skin: 'plain', parts: [], color: 'Orange', ball: 'standard' }, questPeriod: { daily: '1970-01-01', weekly: '1969-12-29' } };
      if (questClient.settle(id, { issuedAt: 100, settledAt: 200, mode: 'bot', level: 1, declared, result: won }).gold > 0) return id;
    }
    throw new Error('no crediting profile');
  },
};
