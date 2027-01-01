import type { ReferralRow } from '@wobble/shared/protocol';
import type { SessionQuery, SessionView } from '../context';
import type { AccountUi } from '../contracts/account';
import type { ReferralUi, ReferralView } from '../contracts/referral';
import { emptyKey, emptyState, paintEmptyStates } from '../components/empty-state';
import { mountInviteRow } from '../components/invite-row';
import { preloadQr } from '../components/qr-code';
import { applyI18n } from '../i18n-dom';
import { $, esc } from '../dom';
import { referralDate } from '../labels';
import { t } from '../../i18n';
import { playerRow, rowFigure } from '../components/player-row';
import { sectionHeading } from '../components/setting-card';

/**
 * Content of "Invite friends" (#1703): the Invite tab of the Friends screen (#3180). The host owns the pane; `p` prefixes every id.
 * The link goes out through the invite row of the online room (#3249). Its code is not shown: a new player takes it through the
 * link alone, so there is no field to enter one.
 */
const inviteHtml = (p: string): string => `
    <p id="${p}-intro" class="mute ref-intro" data-i18n="referral.intro"></p>
    <div id="${p}-link" hidden></div>
    <div id="${p}-body"></div>`;

/** One invited player: the name (a neutral label when the server has none, also for a deleted account), the day, the matches and whether the gold was paid. */
export function referralRow(row: ReferralRow): string {
  return playerRow({
    name: row.name ?? t('referral.unnamed'), nameCls: row.name === null ? 'ref-name ref-unnamed' : 'ref-name', cls: `ref-row${row.paid ? ' paid' : ''}`, lead: rowFigure(false),
    detail: `<span class="ref-date">${esc(t('referral.invited', { date: referralDate(row.invitedAt) }))}</span> · `
      + `<span class="ref-games">${esc(t('referral.games', { games: Math.min(row.games, row.needed), needed: row.needed }))}</span>`,
    tail: `<span class="ref-state">${esc(t(row.paid ? 'referral.paid' : 'referral.open'))}</span>`,
  });
}

/** The per-state body under the link: status line (loading, error with Retry), then the list or the empty line; `p` as in `mountReferralTab`. */
export function referralBody(view: ReferralView, p = 'ref'): string {
  const status = (text: string) => `<p class="ref-status" role="status" aria-live="polite">${esc(text)}</p>`;
  const head = view.status === 'loading' ? status(t('referral.loading'))
    : view.status === 'error' ? status(t('referral.error')) + `<button class="ref-retry btn" id="${p}-retry" type="button">${esc(t('referral.retry'))}</button>`
    : '';
  const reply = view.reply;
  if (!reply) return head;
  const list = reply.rows.length === 0 ? emptyState({ scene: 'bottle', title: t('empty.invited.title'), text: t('referral.empty'), textClass: 'ref-empty' })
    : `<ol class="lb-list ref-list" aria-labelledby="${p}-list-title">${reply.rows.map(referralRow).join('')}</ol>`;
  return `${head}${sectionHeading({ html: esc(t('referral.list')) }, { level: 3, id: `${p}-list-title`, className: 'ref-title' })}${list}`;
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
 * (off in Purist).
 */
export const inviteOffered = (c: InviteGatePorts): boolean =>
  c.cloud?.referrals.offered !== false && !!c.cloud?.account.view.enabled && !!c.cloud.account.view.session && !!c.session.profile && c.query.features.progression;
export interface ReferralTabHandle {
  render(): void;
  /** The pane is hidden now: the QR code popup goes with it. */
  hide(): void;
  /**
   * Shown by the Invite tab, which can appear on every tab switch: render the loaded view at once, then let the service
   * freshen it (a read only when nothing is loaded, the reply is old or a pause after a failure has passed), after the caller's render pass.
   */
  show(): void;
}

/** `host` is the screen around the pane, which the QR code popup covers. */
export function mountReferralTab(pane: HTMLElement, ctx: InviteGatePorts, p = 'ref', host: HTMLElement = pane): ReferralTabHandle {
  pane.innerHTML = inviteHtml(p);
  let shown: string | null = null;
  const link = (): string | null => ctx.cloud?.referrals.view().reply?.link ?? null;
  const invite = mountInviteRow({
    row: $(`${p}-link`), host, id: p, shareTitle: 'referral.shareTitle', link,
    label: '<span data-i18n="referral.link"></span>',
  });
  function render(): void {
    applyI18n(pane);
    const view = ctx.cloud?.referrals.view() ?? { status: 'loading', reply: null };
    const reply = view.reply;
    $(`${p}-link`).hidden = !reply;
    invite.update();
    const body = $(`${p}-body`), html = referralBody(view, p);
    // Identical markup keeps its nodes: WebKit drops a click whose pressed node was replaced.
    const key = emptyKey(html, ctx.session.profile, ctx.query.features.skins);
    if (shown !== key) { shown = key; body.innerHTML = html; paintEmptyStates(body, ctx.session.profile, ctx.query.features.skins); body.querySelector(`#${p}-retry`)?.addEventListener('click', () => { void ctx.cloud?.referrals.refresh(); }); }
    body.setAttribute('aria-busy', String(view.status === 'loading'));
  }
  return {
    render,
    hide: () => { invite.close(); },
    show() {
      preloadQr();
      render();
      const referrals = ctx.cloud?.referrals;
      if (referrals) queueMicrotask(() => { void referrals.freshen(); });
    },
  };
}
