import { deAchievements } from '../lang/de/achievements';
import { family } from './util';

const ach = (suffix: RegExp, text: string) => family(deAchievements, k => k.startsWith('ach.') && suffix.test(k), text);

export const ctxAchievements: Record<string, string> = {
  ...ach(/\.name$/, 'Achievement name in the profile achievement list: describes what is counted or done (a statistic or a one-off action) and sits next to the progress bar. Short noun phrase or short past-tense phrase, max ~46 characters.'),
  ...ach(/\.t\d$/, 'Badge title of one tier of an achievement, shown on the badge in the profile and in the "achievement unlocked" toast. A playful title, one to three words, max ~25 characters. Tiers of one achievement get more impressive in order t0, t1, t2, t3. A single-tier achievement has only t0, the title of the one badge.'),
  'screens.ach.tierOf': 'Aria label (not visible) of the tier dots on an achievement row; screen readers announce the current tier. {n} is the reached tier, {total} the number of tiers, both whole numbers. Max ~24 characters.',
  'screens.ach.progress': 'Aria label (not visible) of the progress bar on an achievement row, toward the next tier. {pct} is a whole number from 0 to 99; the word "percent" is spelled out, no % sign. Max ~40 characters.',
  'screens.ach.markDone': 'Aria label (not visible) of the check icon at the end of an achievement row that is reached. One word, lower case, max ~16 characters.',
  'screens.ach.checking': 'Inline note on a reached tier with gold to claim while the answer of the server is not there yet.',
  'screens.ach.goldAgain': 'Inline note on a reached tier whose gold the server cannot pay yet, because it has not seen this best value or one-time feat: the player must do it once more. Short, one line on a desktop.',
  'screens.ach.goldKeepPlaying': 'Inline note on a reached tier whose gold the server cannot pay yet, because its own total (matches, wins, contacts) is lower: it rises as the player plays on. Short, one line on a desktop.',
  'screens.ach.noGold': 'Achievement tier that pays no gold (any more). Short inline reward label.',
  'screens.ach.notInRun': 'Small line under an achievement that a Bonus Run never moves (#3099). Use the name of bonusRun.title. Short, one line on a phone.',
  'screens.ach.claimAria': "Aria label (not visible) of the claim button on an achievement row. {gold} is the gold amount, {name} the achievement name.",
  'screens.ach.maxed': 'Caption of a maxed-out achievement: highest tier reached; {value} is the final count or value. Max ~24 characters.',
  'screens.ach.hiddenTitle': 'Title of a hidden achievement card that is not unlocked yet. Max ~28 characters.',
  'screens.ach.hiddenSub': 'Sub line of a hidden achievement card; a teaser to find out what unlocks it. Max ~36 characters.',
};
