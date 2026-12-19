import type { Arena } from '../config/arenas';
import type { Daytime } from '../config/sky';
import type { BotPersonalityId } from '../config/bot-personality';
import { CUSTOM_DEFAULT, type CustomRules } from '../config/rules';
import type { SkinRef } from '../config/types';
import type { TextKey } from '../i18n/keys';

/**
 * The career ladder (#1725): twenty named bot opponents in four leagues of five, beaten in order. One table for client and
 * server: no browser, no clock, no client-only import. An opponent's level, personality (#1724), rules, name and look come
 * from its record, never from the player. Regular opponents play one set by the default rules (custom mode off); the boss
 * closing each league plays best of three with at least one other rule the menu can set (D3), never golden point or a time limit.
 */
export interface CareerOpponent {
  id: string;
  /** Text key of the opponent's name: `career.opponent.<id>`. */
  nameKey: TextKey;
  skin: SkinRef;
  /** Home court, including every set of a boss match. Independent of the gameplay rules. */
  arena: Arena;
  daytime: Daytime;
  personality: BotPersonalityId;
  /** Bot level (index into `DIFF`). */
  level: number;
  /** The custom rules of the match; `on: false` plays the default rules. */
  rules: CustomRules;
  boss: boolean;
  /** Gold paid once, for the first win over this opponent (D2). */
  firstWinGold: number;
}

export interface CareerLeague { id: string; opponents: readonly CareerOpponent[] }

type Spec = Omit<CareerOpponent, 'nameKey' | 'rules' | 'boss' | 'skin'> & { parts: string[]; head?: string; rules?: Partial<CustomRules> };

const regular = (o: Spec): CareerOpponent => opponent(o, false);
const boss = (o: Spec): CareerOpponent => opponent(o, true);
function opponent({ parts, head, rules, ...o }: Spec, isBoss: boolean): CareerOpponent {
  return {
    ...o, nameKey: `career.opponent.${o.id}` as TextKey, skin: { id: head ?? 'bumps', parts },
    rules: { ...CUSTOM_DEFAULT, ...rules, on: isBoss }, boss: isBoss,
  };
}

/** Best of three (D3): every boss plays a longer match. */
const BO3 = { sets: 3 } as const;

export const CAREER: readonly CareerLeague[] = [
  { id: 'rookie', opponents: [
    regular({ id: 'sunny', arena: 'beach', daytime: 'noon', parts: ['heartglasses', 'camera', 'stripedswimsuit'], personality: 'classic', level: 0, firstWinGold: 40 }),
    regular({ id: 'remy', arena: 'city', daytime: 'afternoon', parts: ['chefhat', 'pencil', 'apron'], personality: 'lobber', level: 0, firstWinGold: 40 }),
    regular({ id: 'bubbles', arena: 'cove', daytime: 'noon', parts: ['divingmask', 'snorkel', 'wetsuit'], personality: 'trickster', level: 0, firstWinGold: 40 }),
    regular({ id: 'kai', arena: 'beach', daytime: 'dawn', parts: ['surferhair', 'shellnecklace', 'boardshorts'], personality: 'sprinter', level: 0, firstWinGold: 40 }),
    // D3: high net.
    boss({ id: 'coral', arena: 'cove', daytime: 'dusk', parts: ['pirate', 'eyepatch', 'walrus', 'piratebelt'], personality: 'smasher', level: 1, firstWinGold: 150, rules: { ...BO3, net: 1.3 } }),
  ] },
  { id: 'pro', opponents: [
    regular({ id: 'doc', arena: 'jungle', daytime: 'afternoon', parts: ['headmirror', 'stethoscope', 'whitecoat'], personality: 'wall', level: 1, firstWinGold: 60 }),
    regular({ id: 'inspector', arena: 'city', daytime: 'night', parts: ['deerstalker', 'pipe', 'checkedcoat'], personality: 'lobber', level: 1, firstWinGold: 60 }),
    regular({ id: 'blaze', arena: 'canyon', daytime: 'afternoon', parts: ['firehelmet', 'firejacket'], personality: 'sprinter', level: 1, firstWinGold: 60 }),
    regular({ id: 'ace', arena: 'moon', daytime: 'dawn', parts: ['aviatorcap', 'whitescarf'], personality: 'trickster', level: 1, firstWinGold: 60 }),
    // D3: catch-up on (the leader runs slower).
    boss({ id: 'ragnar', arena: 'snow', daytime: 'dawn', parts: ['vikinghelmet', 'chevron', 'furvest'], personality: 'smasher', level: 1, firstWinGold: 200, rules: { ...BO3, catchup: true } }),
  ] },
  { id: 'star', opponents: [
    regular({ id: 'hana', arena: 'jungle', daytime: 'night', parts: ['headband', 'ninjasuit'], personality: 'trickster', level: 1, firstWinGold: 80 }),
    regular({ id: 'cleo', arena: 'canyon', daytime: 'noon', parts: ['nemes', 'cateyes', 'goldcollar'], personality: 'lobber', level: 1, firstWinGold: 80 }),
    regular({ id: 'maximus', arena: 'stadium', daytime: 'afternoon', parts: ['laurelwreath', 'toga'], personality: 'wall', level: 2, firstWinGold: 80 }),
    regular({ id: 'dash', arena: 'city', daytime: 'dusk', parts: ['sunglasses', 'goldchain', 'tracksuit'], personality: 'sprinter', level: 2, firstWinGold: 80 }),
    // D3: speed-up rally.
    boss({ id: 'takeshi', arena: 'lake', daytime: 'dusk', parts: ['kabuto', 'samuraiarmor'], personality: 'trickster', level: 2, firstWinGold: 250, rules: { ...BO3, speedup: true } }),
  ] },
  { id: 'legend', opponents: [
    regular({ id: 'rex', arena: 'moon', daytime: 'deepnight', parts: ['pompadour', 'starglasses', 'jumpsuit'], personality: 'smasher', level: 2, firstWinGold: 100 }),
    regular({ id: 'colt', arena: 'canyon', daytime: 'dusk', parts: ['cowboyhat', 'handlebar', 'cowboyvest'], personality: 'lobber', level: 2, firstWinGold: 100 }),
    regular({ id: 'percival', arena: 'snow', daytime: 'noon', parts: ['knighthelmet', 'knightarmor'], personality: 'wall', level: 2, firstWinGold: 100 }),
    regular({ id: 'ashby', arena: 'lake', daytime: 'night', parts: ['tophat', 'bowtie', 'blacksuit'], personality: 'trickster', level: 2, firstWinGold: 100 }),
    // D3: to 21 points at speed 1.25 with jump power 1.25; Classic, the bot without a weakness.
    boss({ id: 'goldie', arena: 'stadium', daytime: 'night', parts: ['visor', 'goldmedal', 'volleyballjersey'], personality: 'classic', level: 2, firstWinGold: 400, rules: { ...BO3, points: 21, speed: 1.25, jump: 1.25 } }),
  ] },
];

/** Every opponent in ladder order; the career step is the number of them beaten. */
export const CAREER_OPPONENTS: readonly CareerOpponent[] = CAREER.flatMap(l => l.opponents);
/** The step of a complete career. */
export const CAREER_LENGTH = CAREER_OPPONENTS.length;

/** Ladder position of an opponent; -1 for an unknown id. */
export const careerIndex = (id: string): number => CAREER_OPPONENTS.findIndex(o => o.id === id);
export const careerOpponent = (id: string): CareerOpponent | undefined => CAREER_OPPONENTS.find(o => o.id === id);
