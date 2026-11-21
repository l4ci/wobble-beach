import { deData } from '../lang/de/data';
import { family } from './util';

const ach = (suffix: RegExp, text: string) => family(deData, k => k.startsWith('ach.') && suffix.test(k), text);

export const ctxData: Record<string, string> = {
  ...family(deData, k => k.startsWith('country.'), 'Country name in the country picker of the profile and in the list of players (with flag). Plain name of the country, as a player of that country would write it. Max ~24 characters.'),
  'quip.player': 'List of shouts shown for a moment over the ball when the human player scores a point or hits hard. Uppercase, comic style, one to three words, max ~16 characters each. Keep the same number of entries as the German list (the simulation picks by index).',
  'quip.playerGift': 'List of shouts when the bot makes a fault and so gives the human player a point (a gift). Uppercase, mocking, addressed at the bot, max ~16 characters each. Same number of entries as German.',
  'quip.bot': 'List of shouts shown when the bot scores against the human player. Uppercase, cheeky, one to three words, max ~16 characters each. Same number of entries as German.',
  'quip.botGreedy': 'List of shouts when the bot exceeds the configured touch limit (three by default; a fourth-touch fault only under the default rule). Uppercase, max ~16 characters each. Same number of entries as German.',
  'quip.gift2p': 'List of shouts in a two-player match when one side loses a point by a fault (for example exceeding the configured touch limit, three by default) and the other side gets it as a gift. Uppercase, max ~16 characters each. Same number of entries as German.',
  'name.adj': 'List of adjectives for random nerdy player names, joined to a noun from name.noun ("Adjective Noun"). An entry ending in "-" is glued to the noun without a space. Funny, tech or beach flavour. Whole name is cut at 18 characters, so keep each under 11 characters. Same number of entries as German.',
  'name.noun': 'List of nouns for random player names, used after an adjective or a title, or alone with a number suffix. Beach-volleyball roles, animals, tech jokes. Max ~11 characters each. Same number of entries as German.',
  'name.title': 'List of titles put before a noun in random player names ("Captain Crab"). Max ~9 characters each. Same number of entries as German.',
  'name.fixed': 'List of complete joke names used as random player names, mostly puns on volleyball and tech. Whole name is cut at 18 characters. Same number of entries as German; a pun that does not carry over may be replaced by a new one.',
  ...ach(/\.name$/, 'Achievement name in the profile achievement list: describes what is counted or done (a statistic or a one-off action) and sits next to the progress bar. Short noun phrase or short past-tense phrase, max ~46 characters.'),
  ...ach(/\.t\d$/, 'Badge title of one tier of an achievement, shown on the badge in the profile and in the "achievement unlocked" toast. A playful title, one to three words, max ~25 characters. Tiers of one achievement get more impressive in order t0, t1, t2, t3. A single-tier achievement has only t0, the title of the one badge.'),
  ...family(deData, k => k.startsWith('color.'), 'Name of a colour (skin, hair or cosmetic variant) in the wardrobe, shown under the swatch and in item names. One word, a common colour name, max ~14 characters. The key (for example color.Blau) is a stable save id, never translate it.'),
  'color.Sonnenuntergang': "Name of a patterned body skin in the wardrobe and shop: a smooth sunset sky gradient from evening pink at the head to warm yellow at the feet. One to three words, max ~20 characters. The key (color.Sonnenuntergang) is a stable save id, never translate it.",
  'color.Tarnfarbe': "Name of a patterned body skin in the wardrobe and shop: woodland camouflage, brown, dark green and black blotches on khaki green. One to three words, max ~20 characters. The key (color.Tarnfarbe) is a stable save id, never translate it.",
  'color.Zebra': "Name of a patterned body skin in the wardrobe and shop: zebra, black stripes on white. One to three words, max ~20 characters. The key (color.Zebra) is a stable save id, never translate it.",
  'color.Leopard': "Name of a patterned body skin in the wardrobe and shop: leopard, dark rosettes with tawny centres on golden fur. One to three words, max ~20 characters. The key (color.Leopard) is a stable save id, never translate it.",
  'color.Pastellregenbogen': "Name of a patterned body skin in the wardrobe and shop: a smooth pastel rainbow gradient, soft pink at the head through yellow and mint to lavender at the feet. One to three words, max ~20 characters. The key (color.Pastellregenbogen) is a stable save id, never translate it.",
  'color.Giraffe': "Name of a patterned body skin in the wardrobe and shop: giraffe, angular brown patches with narrow cream lines between them. One to three words, max ~20 characters. The key (color.Giraffe) is a stable save id, never translate it.",
  'color.Kuh': "Name of a patterned body skin in the wardrobe and shop: cow, a few large black patches on white. One to three words, max ~20 characters. The key (color.Kuh) is a stable save id, never translate it.",
  'color.Tiger': "Name of a patterned body skin in the wardrobe and shop: tiger, bold black stripes on orange with a cream belly. One to three words, max ~20 characters. The key (color.Tiger) is a stable save id, never translate it.",
  'color.Dalmatiner': "Name of a patterned body skin in the wardrobe and shop: dalmatian dog, many small round black spots on white. One to three words, max ~20 characters. The key (color.Dalmatiner) is a stable save id, never translate it.",
  'color.Frosch': "Name of a patterned body skin in the wardrobe and shop: frog, dark green spots on green skin with a pale yellow belly. One to three words, max ~20 characters. The key (color.Frosch) is a stable save id, never translate it.",
  'color.Konfetti': "Name of a patterned body skin in the wardrobe and shop: New Year confetti, small bright paper strips and dots on cream. One to three words, max ~20 characters. The key (color.Konfetti) is a stable save id, never translate it.",
};
