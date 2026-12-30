import type { deQuests } from '../de/quests';
import type { Msg } from '../../types';
export const enQuests = {
  "quests.title": 'Goals',
  "quests.claimCount": "{n} {n|reward|rewards} to claim",
  "quests.refused.unfinished": "Quest not finished yet",
  "quests.refused.ended": "This quest has ended",
  "quests.refused.profile": "Profile not on this account",
  "quests.refused.other": "Claim not accepted. Try again.",
} as const satisfies Record<keyof typeof deQuests, Msg>;
