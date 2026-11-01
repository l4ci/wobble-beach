import type { GameMode } from '../config/rules';
import type { PointWhy } from '../sim/events';

/**
 * German HUD text for a point reason (D23). `loser` is the side that lost the point (`1 - winner`):
 * the side the ball landed on, or the side that touched too often.
 */
export function pointReasonText(why: PointWhy, loser: number, mode: GameMode, nameOf: (i: number) => string): string {
  if (why === 'ground') {
    return mode !== 'bot' ? 'Ball auf der Seite von ' + nameOf(loser) : (loser === 0 ? 'Ball auf deiner Seite' : 'Ball auf Bot-Seite');
  }
  const who = mode !== 'bot' ? nameOf(loser) + ' hat' : (loser === 0 ? 'Du hast' : 'Bot hat');
  return who + ' den Ball zu oft berührt';
}
