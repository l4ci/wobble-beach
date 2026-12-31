import { loadLateTexts, onLangChange } from '../../i18n';
import type { PushOfferView } from '../../ui/contracts/alerts';
import { loadLateStyles } from '../late-styles';
import { createPushFlow, ROOM_BEAT_MS, type PushFlow, type PushFlowDeps } from '../push/flow';
import type { PushGate } from '../push/gate';

export type PushWiring = Omit<PushFlowDeps, 'push' | 'inviteOver' | 'roomGone' | 'visible' | 'now' | 'untouched'> & {
  push: PushGate;
  /** The start menu is what the player sees. */
  atHome(): boolean;
};

/** Wires the messages of #3210 to the page: the service worker's taps, the language and the offer card. */
export function buildPush(h: PushWiring): PushFlow {
  const push = h.push;
  const say = (notice: 'sayInviteOver' | 'sayRoomGone'): void => { void Promise.all([import('../../ui/components/push-offer'), loadLateTexts()]).then(([m]) => m[notice]()).catch(() => {}); };
  let touched = false;
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; }, { capture: true, once: true });
  const flow = createPushFlow({
    ...h, untouched: () => !touched && h.atHome(), now: () => Date.now(), visible: () => document.visibilityState !== 'hidden',
    inviteOver: () => say('sayInviteOver'), roomGone: () => say('sayRoomGone'),
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'hidden') flow.shown(); });
  setInterval(() => { flow.beat(); }, ROOM_BEAT_MS);
  addEventListener('pagehide', () => { flow.left(); });
  const worker = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
  worker?.addEventListener('message', e => {
    const data = e.data as { type?: unknown; url?: unknown } | null;
    if (data?.type === 'wb-push' && typeof data.url === 'string') flow.tapped(data.url);
  });
  worker?.startMessages();
  onLangChange(() => push.language());
  let card: { render(view: PushOfferView | null): void } | null = null, loading = false;
  push.subscribe(() => {
    const view = push.offered();
    if (card) { card.render(view); return; }
    if (!view || loading) return;
    loading = true;
    void Promise.all([import('../../ui/components/push-offer'), loadLateTexts(), loadLateStyles()]).then(([m]) => {
      card = m.mountPushOffer({ waiting: document.getElementById('os-room')!, floating: document.getElementById('menu')! }, yes => push.answer(yes));
      card.render(push.offered());
    }, () => { loading = false; });
  });
  return flow;
}
