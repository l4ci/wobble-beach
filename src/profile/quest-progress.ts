import { eventForWeek } from '@wobble/shared/protocol';
import { customOn } from '../config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../config/quests';
import { questDefinition } from './quest-catalogue';

/**
 * Whether a match of this shape can count for the quest at all, before the end kind and the metric are read.
 * Each row owns its eligibility; there is deliberately no global Custom policy. The help texts derive the
 * modes a quest does not count in from this function (see quest-modes.ts), so every rule lives here only.
 */
export function questEligible(q: QuestInstance, match: QuestMatchCapture): boolean {
  const def = questDefinition(q.typeId);
  if (!def || def.restriction === 'visit' || match.rules.mode === 'bots') {
    return false;
  }
  const custom = customOn(match.rules);
  const bot = match.rules.mode === 'bot';
  const id = q.typeId;
  if (def.restriction === 'event') return eventMatch(q, match);
  if (def.restriction === 'standard' && custom) {
    return false;
  }
  if ((def.restriction === 'guarded' || def.restriction === 'custom') && custom && match.rules.custom.points < 15) {
    return false;
  }
  if (def.restriction === 'custom'
    && (!custom || !q.params.rule || match.rules.custom[q.params.rule] !== q.params.value)) {
    return false;
  }
  if ((id === 'D04' || id === 'W03' || id === 'W04') && !bot) {
    return false;
  }
  if (id === 'D04' && match.botLevel !== q.params.botLevel) {
    return false;
  }
  if (id === 'D05' && match.loadout.color !== q.params.color) {
    return false;
  }
  if (id === 'D06' && (!q.params.item || !match.loadout.items.includes(q.params.item))) {
    return false;
  }
  if (id === 'D07' && match.loadout.ball !== q.params.ball) {
    return false;
  }
  if (id === 'D08' && !match.rules.turbo) {
    return false;
  }
  if (id === 'D12' && match.rules.setsMode !== 3) {
    return false;
  }
  return true;
}

/**
 * W15 (#1586): a match the event the quest names admitted (the capture's `event`, never rules alone, so a Custom match with the
 * same rules does not count), against a bot at any level or online, played under exactly that event's rules.
 */
function eventMatch(q: QuestInstance, match: QuestMatchCapture): boolean {
  const e = match.event;
  if (!e || e.weekId !== q.params.eventWeek || e.eventId !== q.params.eventId) return false;
  if (match.rules.mode !== 'bot' && match.rules.mode !== 'online') return false;
  const event = eventForWeek(e.weekId);
  if (!event || event.eventId !== e.eventId || match.rules.turbo || match.rules.setsMode !== 1) return false;
  return Object.entries(event.rules).every(([key, value]) => match.rules.custom[key as keyof typeof match.rules.custom] === value);
}

export function questIncrement(q: QuestInstance, match: QuestMatchCapture, result: QuestMatchResult): number | string {
  const def = questDefinition(q.typeId);
  if (!def || result.endKind !== 'normal' || result.replay || !questEligible(q, match)) {
    return 0;
  }
  const side = match.side;
  switch (def.metric) {
    case 'points':
      return result.setScores.reduce((n, s) => n + s[side], 0);
    case 'sets':
      return result.setScores.filter(s => s[side] > s[side === 0 ? 1 : 0]).length;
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
