import { customOn } from '../config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../config/quests';
import { questDefinition } from './quest-catalogue';

/** Each row owns its eligibility; there is deliberately no global Custom policy. */
export function questIncrement(q: QuestInstance, match: QuestMatchCapture, result: QuestMatchResult): number | string {
  const def = questDefinition(q.typeId);
  if (!def || def.restriction === 'visit' || result.endKind !== 'normal' || result.replay || match.rules.mode === 'bots') {
    return 0;
  }
  const custom = customOn(match.rules);
  const bot = match.rules.mode === 'bot';
  const id = q.typeId;
  if (def.restriction === 'standard' && custom) {
    return 0;
  }
  if ((def.restriction === 'guarded' || def.restriction === 'custom') && custom && match.rules.custom.points < 15) {
    return 0;
  }
  if (def.restriction === 'custom'
    && (!custom || !q.params.rule || match.rules.custom[q.params.rule] !== q.params.value)) {
    return 0;
  }
  if ((id === 'D04' || id === 'W03' || id === 'W04') && !bot) {
    return 0;
  }
  if (id === 'D04' && match.botLevel !== q.params.botLevel) {
    return 0;
  }
  if (id === 'D05' && match.loadout.color !== q.params.color) {
    return 0;
  }
  if (id === 'D06' && (!q.params.item || !match.loadout.items.includes(q.params.item))) {
    return 0;
  }
  if (id === 'D07' && match.loadout.ball !== q.params.ball) {
    return 0;
  }
  if (id === 'D08' && !match.rules.turbo) {
    return 0;
  }
  if (id === 'D12' && match.rules.setsMode !== 3) {
    return 0;
  }
  const side = match.side;
  switch (def.metric) {
    case 'points':
      return result.setScores.reduce((n, s) => n + s[side], 0);
    case 'sets':
      return result.setScores.filter(s => s[side] > s[1 - side]).length;
    case 'wins':
      return result.winner === side ? 1 : 0;
    case 'touches':
      return result.touches[side];
    case 'smashes':
      return result.smashes[side];
    case 'colors':
      return match.loadout.color;
    case 'levels':
      return match.botLevel === undefined ? 0 : String(match.botLevel);
    default:
      return 1;
  }
}
