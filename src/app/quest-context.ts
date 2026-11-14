import type { Profile } from '../config/types';
import type { QuestInventory, QuestCaptureInput, QuestMatchResult } from '../config/quests';
import type { Session } from '../game/state';
import type { MatchStats, Side } from '../sim/types';
import { ruleInputs } from '../game/session';
import { effectiveBotLevel } from '../game/weekly-event';
import { ownedColors } from '../profile/colors';
import { itemById } from '../data/items';
import { ballById, DEFAULT_BALL } from '../data/balls';
import { COLORS, type ColorName } from '../data/colors';

/** Only playable owned catalogue IDs enter assignment; unknown future inventory stays in the profile. */
export function questInventory(profile: Profile | null): QuestInventory {
  const owned = ['bumps', DEFAULT_BALL, ...(profile?.inventory ?? [])];
  return { colors: ownedColors(profile), items: [...new Set(owned.filter(id => itemById(id)))].sort(), balls: [...new Set(owned.filter(id => ballById(id)))].sort() };
}
/** Snapshot logical equipment before renderer suppression, previews, Random rerolls or profile changes. */
export function questParticipants(s: Session, profileAt: (side: Side) => Profile | null): QuestCaptureInput[] {
  if (s.mode === 'bots' || s.replayPlayer) return [];
  const seen = new Set<string>(), result: QuestCaptureInput[] = [];
  for (const side of [0, 1] as const) {
    if ((s.mode === 'bot' && side === 1) || (s.mode === 'online' && side !== s.online.side)) continue;
    const profile = profileAt(side);
    if (!profile || seen.has(profile.id)) continue;
    seen.add(profile.id);
    const skin = s.mode === 'online' ? s.online.cosmetics[side].skin : profile.skin;
    const rules = ruleInputs(s);
    const tournamentColor = s.mode === 'tournament' ? (Object.keys(COLORS) as ColorName[]).find(c => COLORS[c][0] === s.match.blobs[side].color) : undefined;
    result.push({ profileId: profile.id, side, matchId: String(s.matchIdentity), rules: { ...rules, custom: { ...rules.custom } },
      ...(s.mode === 'bot' ? { botLevel: effectiveBotLevel(s) } : {}),
      loadout: { color: tournamentColor ?? s.resolvedColor[side] ?? profile.color, items: [skin.id, ...skin.parts], ball: s.ballBySide[side] } });
  }
  return result;
}
export function questResult(s: Session, winner: Side, stats: MatchStats): QuestMatchResult {
  return { endKind: 'normal', winner, ...(s.replayPlayer ? { replay: true } : {}), setScores: s.match.setScores.map(score => [score[0], score[1]]), touches: [...stats.touches], smashes: [...stats.smashes] };
}
