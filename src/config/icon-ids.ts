/** Drawing identities shared by data, DOM and canvas. No rendering dependency. */
export const ACHIEVEMENT_ICON_IDS = ['achievement:ball', 'achievement:medal', 'achievement:target', 'achievement:hand', 'achievement:burst', 'achievement:flame', 'achievement:robot', 'achievement:shield', 'achievement:cycle', 'achievement:bolt', 'achievement:trophy', 'achievement:bubble', 'achievement:film', 'achievement:globe', 'achievement:coin', 'achievement:hat', 'achievement:people', 'achievement:scroll', 'achievement:clock', 'achievement:tv', 'achievement:sun', 'achievement:moon', 'achievement:fish', 'achievement:turtle', 'achievement:post', 'achievement:deadball', 'achievement:zero', 'achievement:credits', 'achievement:polyglot', 'achievement:star', 'achievement:question'] as const;
export const DEVICE_ICON_IDS = ['device:gamepad', 'device:mouse', 'device:keyboard', 'device:touch', 'device:tilt'] as const;
export const RULE_ICON_IDS = ['rule:custom', 'rule:rocket', 'rule:planet', 'rule:basketball', 'rule:net', 'rule:bounce', 'rule:wobble', 'rule:catchup', 'rule:speedup', 'rule:jump'] as const;
export const COSMETIC_ICON_IDS = ['cosmetic:palette', 'cosmetic:hair', 'cosmetic:cap', 'cosmetic:eyes', 'cosmetic:glasses', 'cosmetic:mouth', 'cosmetic:lei', 'cosmetic:body'] as const;
export const MARK_ICON_IDS = ['mark:info', 'mark:lock', 'mark:dice', 'mark:person', 'mark:warning', 'mark:shopping', 'mark:left', 'mark:right', 'mark:fullscreen'] as const;
export const REACTION_ICON_IDS = ['reaction:thumbs', 'reaction:laugh', 'reaction:handshake', 'reaction:sad', 'reaction:wave'] as const;
export const FLAG_ICON_IDS = ['flag:DE', 'flag:AT', 'flag:CH', 'flag:NL', 'flag:BE', 'flag:FR', 'flag:IT', 'flag:ES', 'flag:PT', 'flag:GB', 'flag:IE', 'flag:DK', 'flag:SE', 'flag:NO', 'flag:FI', 'flag:PL', 'flag:CZ', 'flag:HU', 'flag:GR', 'flag:TR', 'flag:UA', 'flag:US', 'flag:CA', 'flag:MX', 'flag:BR', 'flag:AR', 'flag:JP', 'flag:KR', 'flag:CN', 'flag:IN', 'flag:AU', 'flag:NZ', 'flag:ZA', 'flag:XX'] as const;
export const STAT_ICON_IDS = ['stat:net', 'stat:ball', 'stat:shield', 'stat:glass', 'stat:games', 'stat:wins', 'stat:losses', 'stat:rate', 'stat:streak', 'stat:points', 'stat:touches', 'stat:smash', 'stat:fault', 'stat:rally', 'stat:bot', 'stat:bracket', 'stat:clock', 'stat:coin'] as const;
export const QUEST_ICON_IDS = ['quest:matches', 'quest:points', 'quest:touches', 'quest:wins', 'quest:sets', 'quest:smashes', 'quest:dates', 'quest:colors', 'quest:levels', 'quest:fallback', 'quest:coin', 'quest:check', 'quest:saving-clock'] as const;

export const ICON_IDS = [
  ...ACHIEVEMENT_ICON_IDS,
  ...DEVICE_ICON_IDS,
  ...RULE_ICON_IDS,
  ...COSMETIC_ICON_IDS,
  ...MARK_ICON_IDS,
  ...REACTION_ICON_IDS,
  ...FLAG_ICON_IDS,
  ...STAT_ICON_IDS,
  ...QUEST_ICON_IDS,
] as const;
export type IconId = typeof ICON_IDS[number];
