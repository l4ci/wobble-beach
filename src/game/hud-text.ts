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
      return mode === 'bot' && loser === 0 ? t('hud.point.ground.you') : t('hud.point.ground.named', { name: nameOf(loser) });
    case 'touches': {
      return mode === 'bot' && loser === 0 ? t('hud.point.touches.you') : t('hud.point.touches.named', { name: nameOf(loser) });
    }
    default: {
      // Erschöpfend: ein neuer PointWhy-Code ist hier ein Typfehler, kein falscher Text.
      const _exhaustive: never = why;
      return _exhaustive;
    }
  }
}
