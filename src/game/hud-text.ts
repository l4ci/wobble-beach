import type { GameMode } from '../config/rules';
import type { PointWhy } from '../sim/events';
import { t } from '../i18n';

/**
 * HUD text for a point reason (D23). `loser` is the side that lost the point (`1 - winner`):
 * the side the ball landed on, or the side that touched too often.
 */
export function pointReasonText(why: PointWhy, loser: number, mode: GameMode, nameOf: (i: number) => string): string {
  switch (why) {
    case 'ground':
      return mode !== 'bot' ? t('hud.point.ground.named', { name: nameOf(loser) }) : t(loser === 0 ? 'hud.point.ground.you' : 'hud.point.ground.bot');
    case 'touches': {
      return mode !== 'bot' ? t('hud.point.touches.named', { name: nameOf(loser) }) : t(loser === 0 ? 'hud.point.touches.you' : 'hud.point.touches.bot');
    }
    default: {
      // Erschöpfend: ein neuer PointWhy-Code ist hier ein Typfehler, kein falscher Text.
      const _exhaustive: never = why;
      return _exhaustive;
    }
  }
}
