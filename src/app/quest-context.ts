import type { Profile } from '../config/types';
import type { QuestCaptureInput, QuestMatchResult } from '../config/quests';
import type { Session } from '../game/state';
import type { MatchStats, Side } from '../sim/types';
import { ruleInputs } from '../game/session';
import { atSetBreak } from '../profile/settle';
import { seatView } from '../profile/seat-view';
import { ownTeamLook, ownTeamSide } from '../game/team-match';
import { countsForQuests } from '../game/match-counts';
import { botEvent, effectiveBotLevel } from '../game/weekly-event';
import { COLORS, type ColorName } from '../data/colors';

export { questInventory } from '../profile/quest-inventory';
/** Snapshot logical equipment before renderer suppression, previews, Random rerolls or profile changes. */
export function questParticipants(s: Session, profileAt: (side: Side) => Profile | null): QuestCaptureInput[] {
  if (s.mode === 'bots' || s.replayPlayer || !countsForQuests(s)) return [];
  const seen = new Set<string>(), result: QuestCaptureInput[] = [];
  // only a weekly-event match counts toward the event quest (#1586)
  const event = s.mode === 'online' ? s.online.playlist : botEvent(s);
  for (const side of [0, 1] as const) {
    if ((s.mode === 'bot' && side !== (ownTeamSide(s) ?? 0)) || (s.mode === 'online' && side !== s.online.side)) continue;
    const profile = profileAt(side);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    const worn = ownTeamLook(s), skin = s.mode === 'online' ? s.online.cosmetics[side].skin : worn?.skin ?? profile.skin;
    const rules = ruleInputs(s);
    const tournamentColor = s.mode === 'tournament' ? (Object.keys(COLORS) as ColorName[]).find(c => COLORS[c][0] === s.match.blobs[side].color) : undefined;
    result.push({ profileId: profile.id, side, matchId: String(s.matchIdentity), rules: { ...rules, custom: { ...rules.custom } },
      ...(s.mode === 'bot' ? { botLevel: effectiveBotLevel(s) } : {}),
      ...(event ? { event: { weekId: event.weekId, eventId: event.eventId } } : {}),
      loadout: { color: tournamentColor ?? worn?.color ?? s.resolvedColor[side] ?? profile.color, items: [skin.id, ...skin.parts], ball: s.ballBySide[side] } });
  }
  return result;
}
/** In a team match the touches and smashes of a side are the player's own (`seatView`, #3327). */
const ownCounts = (s: Session, stats: MatchStats): MatchStats => seatView(stats, ruleInputs(s), 0).result;
export function questResult(s: Session, winner: Side, all: MatchStats): QuestMatchResult {
  const stats = ownCounts(s, all);
  return { endKind: 'normal', winner, ...(s.replayPlayer ? { replay: true } : {}), setScores: s.match.setScores.map(score => [score[0], score[1]]), touches: [...stats.touches], smashes: [...stats.smashes] };
}

/** A local give-up (#2410): the finished sets, the running set (0-0 during a set break) and the touches and smashes so far. `winner` is not read for it. */
export function questGiveUpResult(s: Session, giver: Side | null, all: MatchStats): QuestMatchResult {
  const stats = ownCounts(s, all), { score, setScores } = s.match, open: [number, number] = atSetBreak({ score, setScores }) ? [0, 0] : [score[0], score[1]];
  return { endKind: 'giveup', winner: giver === 1 ? 0 : 1, setScores: setScores.map(p => [p[0], p[1]]), open, touches: [...stats.touches], smashes: [...stats.smashes] };
}
