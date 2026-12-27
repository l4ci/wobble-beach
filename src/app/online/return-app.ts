import { loadLateTexts } from '../../i18n';
import { KEYS } from '../../storage/keys';
import { localStorageKv } from '../../storage/local-storage-repository';
import type { OnlineReturnState, OnlineReturnTexts, OnlineReturnUi } from '../../ui/contracts/open-match';
import type { OnlineService } from '../online-service';
import type { OnlineInputs } from '../wire/online';
import { sendHistory } from '../../game/online-history';
import { installMatchLate } from './match-late';
import { createWatchBudget, createWatchStream } from './watch-stream';
import { adoptPageCertificate, pageCertificate } from './page-certificate';
import { createOnlineReturns, type OnlineReturns } from './return';
import { browserReturnKeys, browserReturnLock } from './return-keys';

export interface AppReturns extends Pick<OnlineReturns, 'began' | 'left'>, OnlineReturnUi {}

/** The way back into an online match in the running app (#2964): the browser's stores, the menu and the online service. Looks for a stored match at once. */
export function createAppReturns(h: OnlineInputs, service: () => OnlineService): AppReturns {
  installMatchLate({ createWatchBudget, createWatchStream, sendHistory });
  const kv = localStorageKv(), { app } = h.core.host;
  let say: ((v: OnlineReturnState) => OnlineReturnTexts) | null = null;
  const returns = createOnlineReturns({
    app, kv, keys: browserReturnKeys(), lock: browserReturnLock(), build: h.match.debug.build, wallNow: () => Date.now(),
    account: () => h.account.identity.view.session?.accountId ?? null, certificate: pageCertificate, adopt: adoptPageCertificate,
    heldStreak: h.core.profiles.heldStreak, comeBack: run => service().comeBack(run), onHide: run => { addEventListener('pagehide', run); },
    changed: () => { for (const s of [h.menuScreens.mainMenu, h.menuScreens.modeSelect]) if (!s.el.hidden) s.render(); },
  });
  let stored = false;
  try { stored = kv.get(KEYS.onlineReturn) !== null; } catch { /* a blocked store holds nothing */ }
  // The words are late texts: the card waits for both.
  if (stored) void Promise.all([import('../../ui/components/online-return-texts'), loadLateTexts()]).then(([m]) => { say = m.onlineReturnTexts; return returns.look(); }).catch(() => {});
  return { began: returns.began, left: returns.left, go: returns.go, dismiss: returns.dismiss, view: () => { const v = returns.view(); return v && say ? { ...v, texts: say(v) } : null; } };
}
