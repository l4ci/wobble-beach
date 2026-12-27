import { t } from '../../i18n';
import type { TextKey } from '../../i18n';
import type { OnlineReturnState, OnlineReturnTexts } from '../contracts/open-match';

const ENDS: Record<Extract<OnlineReturnState, { state: 'over' }>['end'], TextKey> = { lost: 'screens.return.lost', won: 'screens.return.won', void: 'screens.return.noCount', unknown: 'screens.return.gone' };

/** What the match-in-progress card says about an online match of a closed page (#2964). Late texts: whoever loads this file waits for them. */
export function onlineReturnTexts(v: OnlineReturnState): OnlineReturnTexts {
  const title = t(v.state === 'over' ? 'screens.return.over' : 'screens.menu.openMatchTitle'), go = t(v.state === 'over' ? 'screens.common.close' : 'screens.return.back');
  if (v.state === 'joining') return { title, go, line: t('online.status.connecting') };
  if (v.state === 'away') return { title, go, line: t('screens.return.seconds', { seconds: v.seconds }), sure: t(v.counts ? 'screens.menu.openMatchSure' : 'screens.return.void') };
  return { title, go, line: t(ENDS[v.end]) };
}
