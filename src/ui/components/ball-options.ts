import type { UiContext } from '../context';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import type { ChipOption } from './chips';
import { t } from '../../i18n';

let BALL_THUMBS: string[] | null = null;   // eine Berechnung je Stil
export function ballOptions(_ctx: UiContext): ChipOption<number | 'random'>[] {
  if (!BALL_THUMBS) BALL_THUMBS = BALL_STYLES.map(b => ballThumb(b));
  return [{ value: 'random', label: t('screens.ball.random'), cls: 'rnd' }, ...BALL_STYLES.map((b, i) => ({ value: i, label: '', title: b.name, img: BALL_THUMBS![i] }))];
}
