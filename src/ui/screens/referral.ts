import type { ReferralRow } from '@wobble/shared/protocol';
import type { SessionQuery, SessionView } from '../context';
import type { AccountUi } from '../contracts/account';
import type { ReferralUi, ReferralView } from '../contracts/referral';
import { emptyState } from '../components/empty-state';
import { toast, type GainToast } from '../components/toast';
import { mountQrCode, preloadQr } from '../components/qr-code';
import { applyI18n } from '../i18n-dom';
import { $, esc } from '../dom';
import { getLang, t } from '../../i18n';

/**
 * Content of "Invite friends" (#1703): the profile's invite tab, and the empty Friends tab (#2524) mounts it again. The host owns the
 * pane (and in the profile its tab and Close button); `p` prefixes every id so two mounts never share one.
 * The code is only a label: a new player takes it through the link alone, so there is no field to enter one.
 */
const inviteHtml = (p: string): string => `
    <p id="${p}-intro" class="mute ref-intro" data-i18n="referral.intro"></p>
    <div id="${p}-link" class="ref-link" role="group" aria-labelledby="${p}-link-label" hidden>
      <span id="${p}-link-label" class="ref-link-label" data-i18n="referral.link"></span>
      <span id="${p}-link-value" class="ref-link-value"></span>
      <span id="${p}-code" class="ref-code"></span>
      <div id="${p}-qr" class="qr ref-qr" hidden></div>
      <span class="ref-actions"><button id="${p}-copy" type="button" class="btn" data-i18n="referral.copy"></button><button id="${p}-share" type="button" class="btn" data-i18n="referral.share"></button></span>
    </div>
    <div id="${p}-body"></div>`;

/** The day of an invitation in the game's language. */
export const referralDate = (ms: number): string => new Date(ms).toLocaleDateString(getLang(), { dateStyle: 'medium' });

/** One invited player: the name (a neutral label when the server has none, also for a deleted account), the day, the matches and whether the gold was paid. */
export function referralRow(row: ReferralRow): string {
  const name = row.name === null ? `<span class="ref-name ref-unnamed">${esc(t('referral.unnamed'))}</span>` : `<span class="ref-name">${esc(row.name)}</span>`;
  return `<li class="ref-row${row.paid ? ' paid' : ''}">${name}`
    + `<span class="ref-date">${esc(t('referral.invited', { date: referralDate(row.invitedAt) }))}</span>`
    + `<span class="ref-games">${esc(t('referral.games', { games: Math.min(row.games, row.needed), needed: row.needed }))}</span>`
    + `<span class="ref-state">${esc(t(row.paid ? 'referral.paid' : 'referral.open'))}</span></li>`;
}

/** The per-state body under the link: status line (loading, error with Retry), then the list or the empty line; `p` as in `mountReferralTab`. */
export function referralBody(view: ReferralView, p = 'ref'): string {
  const status = (text: string) => `<p class="ref-status" role="status" aria-live="polite">${esc(text)}</p>`;
  const head = view.status === 'loading' ? status(t('referral.loading'))
    : view.status === 'error' ? status(t('referral.error')) + `<button class="ref-retry btn" id="${p}-retry" type="button">${esc(t('referral.retry'))}</button>`
    : '';
  const reply = view.reply;
  if (!reply) return head;
  const list = reply.rows.length === 0 ? emptyState({ icon: 'achievement:people', text: t('referral.empty'), textClass: 'ref-empty' })
    : `<ol class="ref-list" aria-labelledby="${p}-list-title">${reply.rows.map(referralRow).join('')}</ol>`;
  return `${head}<h3 class="ref-title" id="${p}-list-title">${esc(t('referral.list'))}</h3>${list}`;
}

/** The reward toast at the next visit (`unseen` paid invitations); a tap opens the invite tab. `show` hides it in Purist. */
export function referralRewardToast(unseen: number, open: () => void, show: () => boolean): GainToast {
  return { gain: 'achievement:people', title: t('referral.toast'), sub: t('referral.toastSub', { n: unseen }), action: { label: t('screens.common.noticeView'), run: open }, show };
}

export interface ReferralPorts { cloud?: { referrals: ReferralUi } | null }
/** What the invite gate reads; every host of the invite passes its full context. */
export interface InviteGatePorts extends ReferralPorts {
  cloud?: { referrals: ReferralUi; account: Pick<AccountUi, 'view'> } | null;
  session: Pick<SessionView, 'profile'>;
  query: Pick<SessionQuery, 'features'>;
}
/**
 * Whether "Invite friends" is offered (#1703): a signed-in account with a profile, the referral service and the progression feature
 * (off in Purist). The profile's invite tab, the own profile's button and the empty Friends tab (#2524) share it.
 */
export const inviteOffered = (c: InviteGatePorts): boolean =>
  c.cloud?.referrals.offered !== false && !!c.cloud?.account.view.enabled && !!c.cloud.account.view.session && !!c.session.profile && c.query.features.progression;
export interface ReferralTabHandle {
  render(): void;
  /** The tab became visible: render and read the invitations again. */
  activate(): void;
  /**
   * Shown by the empty Friends tab (#2524), which can appear on every tab switch: render the loaded view at once, then let the service
   * freshen it (a read only when nothing is loaded, the reply is old or a pause after a failure has passed), after the caller's render pass.
   */
  show(): void;
}

export function mountReferralTab(pane: HTMLElement, ctx: ReferralPorts, p = 'ref'): ReferralTabHandle {
  pane.innerHTML = inviteHtml(p);
  let shown: string | null = null;
  const qr = mountQrCode($(`${p}-qr`));
  const link = (): string | null => ctx.cloud?.referrals.view().reply?.link ?? null;
  function render(): void {
    applyI18n(pane);
    const view = ctx.cloud?.referrals.view() ?? { status: 'loading', reply: null };
    const reply = view.reply;
    $(`${p}-link`).hidden = !reply;
    if (reply) {
      $(`${p}-link-value`).textContent = reply.link;
      $(`${p}-code`).textContent = t('referral.code', { code: reply.code });
    }
    // The QR code of the invite link (#2586), for a person in the same room; absent while no link is known.
    void qr.set(reply?.link ?? null);
    const body = $(`${p}-body`), html = referralBody(view, p);
    // Identical markup keeps its nodes: WebKit drops a click whose pressed node was replaced.
    if (shown !== html) { shown = html; body.innerHTML = html; body.querySelector(`#${p}-retry`)?.addEventListener('click', () => { void ctx.cloud?.referrals.refresh(); }); }
    body.setAttribute('aria-busy', String(view.status === 'loading'));
  }
  async function copy(url: string): Promise<boolean> {
    try { await navigator.clipboard.writeText(url); toast(t('referral.copied')); return true; } catch { return false; }
  }
  $(`${p}-copy`).addEventListener('click', () => {
    const url = link();
    if (url) void copy(url).then(ok => { if (!ok) toast(t('referral.copyFailed')); });
  });
  // The share sheet where the browser has one, else the clipboard.
  $(`${p}-share`).addEventListener('click', () => {
    const url = link();
    if (!url) return;
    void (async () => {
      if (typeof navigator.share === 'function') {
        try { await navigator.share({ title: t('referral.shareTitle'), url }); return; } catch (e) { if ((e as DOMException).name === 'AbortError') return; }
      }
      if (!await copy(url)) toast(t('referral.copyFailed'));
    })();
  });
  return {
    render,
    activate() { preloadQr(); render(); void ctx.cloud?.referrals.refresh(); },
    show() {
      preloadQr();
      render();
      const referrals = ctx.cloud?.referrals;
      if (referrals) queueMicrotask(() => { void referrals.freshen(); });
    },
  };
}
