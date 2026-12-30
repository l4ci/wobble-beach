import { BUILD_ID } from '../config/build';
import { getLang } from '../i18n';
import { mountFeedback, type FeedbackPorts } from '../ui/screens/feedback';
import type { FeedbackUi } from '../ui/contracts/feedback';
import { accountApi } from './account-request';
import { accountApiOrigin } from './account-service';
import { browserName, createFeedbackService, deviceKind, FEEDBACK_SEND_MS } from './feedback-service';
import type { Host } from './host';
import { noteRated } from './rating-ask';
import type { AccountGroup } from './wire/account';
import { localStorageKv } from '../storage/local-storage-repository';

/** The form's way to the server, with the real browser behind it (#3096). Loads with the form. */
function feedbackPort({ S, replayService }: Pick<Host, 'S' | 'replayService'>, { identity, board }: Pick<AccountGroup, 'identity' | 'board'>): FeedbackUi {
  const origin = accountApiOrigin(import.meta.env.VITE_API_ORIGIN, location.origin);
  return createFeedbackService({
    origin, fetch: (url, init) => fetch(url, { referrerPolicy: 'no-referrer', ...init }), newId: () => crypto.randomUUID(), offline: () => !navigator.onLine,
    // No device key: the adapter of this form cannot reach one.
    api: accountApi({ origin, fetch: (...args) => fetch(...args), build: BUILD_ID })?.({ identity: () => identity.view.session, deviceToken: () => null }, FEEDBACK_SEND_MS) ?? null,
    account() {
      const { session } = identity.view;
      if (!session) return null;
      const shown = board.view().boardProfileId, profile = S.profiles.find(p => p.id === shown) ?? S.profile;
      return { id: session.accountId, name: profile?.name ?? S.playerNames[0], session };
    },
    refreshAccount: () => identity.refresh(), rated: () => { noteRated(localStorageKv(), new Date()); },
    lastReplay: () => replayService.lastOnDevice(),
    device() {
      const browser = browserName(navigator.userAgent, navigator.maxTouchPoints), { width, height } = window.screen;
      const version = document.getElementById('version')?.textContent?.replace(/^v/, '').trim();
      return { version: version || BUILD_ID, browser, device: deviceKind(browser, Math.min(width, height)), screen: `${Math.round(width)}x${Math.round(height)}`, lang: getLang() };
    },
  });
}
/** Mounts the form on it. `h`: the wiring's own groups. */
export const feedbackForm = (root: HTMLElement, ctx: FeedbackPorts, h: { core: { host: Parameters<typeof feedbackPort>[0] }; account: Parameters<typeof feedbackPort>[1] }): ReturnType<typeof mountFeedback> =>
  mountFeedback(root, ctx, feedbackPort(h.core.host, h.account));
