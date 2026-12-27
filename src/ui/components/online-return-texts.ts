import { t } from '../../i18n';
import type { OnlineReturnState, OnlineReturnTexts } from '../contracts/open-match';

/** What the match-in-progress card says about an online match of a closed page (#2964). Late texts: whoever loads this file waits for them. */
export function onlineReturnTexts(v: OnlineReturnState): OnlineReturnTexts {
  const title = t(v.state === 'over' ? 'screens.return.over' : 'screens.menu.openMatchTitle'), go = t(v.state === 'over' ? 'screens.common.close' : 'screens.return.back');
  if (v.state === 'joining') return { title, go, line: t('online.status.connecting') };
  if (v.state === 'away') return { title, go, line: t('screens.return.seconds', { seconds: v.seconds }), sure: t(v.counts ? 'screens.menu.openMatchSure' : 'screens.return.void') };
  return { title, go, line: v.counts === null ? t('screens.return.gone') : v.counts ? t('screens.return.late', { name: v.opponent }) : t('screens.return.lateVoid') };
}
