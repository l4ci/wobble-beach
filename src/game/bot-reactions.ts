import type { ReactionId } from '../config/reactions';
import type { SimEvent } from '../sim/events';
import type { MatchState, Side } from '../sim/types';
import type { Reactions } from './reactions';

export type BotEvent = 'start' | 'won' | 'lost' | 'rally' | 'end';
/** About 1 in 4 events draws a reaction. */
export const BOT_REACT_CHANCE = 0.25;
/** Ball touches in one rally that count as long. */
export const LONG_RALLY = 10;

const CHOICES: Record<BotEvent, readonly ReactionId[]> = {
  start: ['wave'], won: ['target', 'laugh'], lost: ['sad'], rally: ['thumbs'], end: ['handshake'],
};

/** The reaction a bot sends for an event, or null. `rand` is a cosmetic source: never the sim's. */
export function botReaction(event: BotEvent, rand: () => number): ReactionId | null {
  if (rand() >= BOT_REACT_CHANCE) return null;
  const list = CHOICES[event];
  return list[Math.min(list.length - 1, Math.floor(rand() * list.length))];
}

export interface BotReactionDeps {
  reactions: Reactions;
  rand(): number;
  now(): number;
  /** Purist off-switch, read live. */
  enabled(): boolean;
  isBot(side: Side): boolean;
}

/** Watches the events of each tick of a local match and lets bot sides react through the same gate as players. */
export function createBotReactions(d: BotReactionDeps): { observe(events: readonly SimEvent[], match: Pick<MatchState, 'stats'>): void; reset(): void } {
  let peak = 0, started = false;
  const react = (side: Side, event: BotEvent): void => {
    if (!d.isBot(side)) return;
    const id = botReaction(event, d.rand);
    if (id) d.reactions.send(side, id, d.now());
  };
  const reset = (): void => { peak = 0; started = false; };
  return {
    reset,
    observe(events, match) {
      peak = Math.max(peak, match.stats.rally);
      for (const e of events) {
        if (e.kind === 'matchRestarted') { reset(); continue; }
        if (!d.enabled()) continue;
        if (e.kind === 'serveStart' && !started) { started = true; react(0, 'start'); react(1, 'start'); }
        else if (e.kind === 'point') {
          if (peak >= LONG_RALLY) { react(0, 'rally'); react(1, 'rally'); }
          react(e.winner, 'won'); react((1 - e.winner) as Side, 'lost');
        } else if (e.kind === 'gameOver') { react(0, 'end'); react(1, 'end'); }
      }
      if (events.some(e => e.kind === 'point')) peak = 0;
    },
  };
}
