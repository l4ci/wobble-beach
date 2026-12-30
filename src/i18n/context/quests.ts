import type { deQuests } from '../lang/de/quests';

export const ctxQuests = {
  'quests.title': 'Name of the Goals screen, in the bottom bar and as its heading: quests of today and this week, and the achievements. The word must differ from the word for achievements. Keep under 11 characters.',
  'quests.claimCount': 'Accessible name suffix of the home Goals entry and of a tab of Goals, after a "·": how many quests and achievements have gold to collect; {n} is that number.',
  'quests.refused.unfinished': "Toast title when the server refused a quest claim because the server does not count the quest as finished. States a fact; must not ask to try again. Max ~32 characters.",
  'quests.refused.ended': "Toast title when the server refused a quest claim because the quest's day or week is over. Max ~32 characters.",
  'quests.refused.profile': "Toast title when the server refused a quest claim because the profile is not on the signed-in account. Max ~32 characters.",
  'quests.refused.other': "Toast title when the server refused a quest claim for another reason and a new attempt can work. Max ~40 characters.",
} as const satisfies Record<keyof typeof deQuests, string>;
