import type { ReferralRow } from '@wobble/shared/protocol';
import type { ReferralUi, ReferralView } from '../contracts/referral';
import { toast, type GainToast } from '../components/toast';
import { applyI18n } from '../i18n-dom';
import { $, esc } from '../dom';
import { getLang, t } from '../../i18n';

/**
 * Content of the profile's invite tab (#1703, "Invite friends"); the profile owns the pane, its tab and its Close button.
 * The code is only a label: a new player takes it through the link alone, so there is no field to enter one.
 */
const HTML = `
    <p id="ref-intro" class="mute" data-i18n="referral.intro"></p>
    <div id="ref-link" class="ref-link" role="group" aria-labelledby="ref-link-label" hidden>
      <span id="ref-link-label" data-i18n="referral.link"></span>
      <span id="ref-link-value"></span>
      <span id="ref-code"></span>
      <span class="ref-actions"><button id="ref-copy" type="button" class="btn" data-i18n="referral.copy"></button><button id="ref-share" type="button" class="btn" data-i18n="referral.share"></button></span>
    </div>
    <div id="ref-body"></div>`;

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

/** The per-state body under the link: status line (loading, error with Retry), then the list or the empty line. */
export function referralBody(view: ReferralView): string {
  const status = (text: string) => `<p class="ref-status" role="status" aria-live="polite">${esc(text)}</p>`;
  const head = view.status === 'loading' ? status(t('referral.loading'))
    : view.status === 'error' ? status(t('referral.error')) + `<button class="btn" id="ref-retry" type="button">${esc(t('referral.retry'))}</button>`
    : '';
  const reply = view.reply;
  if (!reply) return head;
  const list = reply.rows.length === 0 ? `<p class="ref-empty">${esc(t('referral.empty'))}</p>`
    : `<ol class="ref-list" aria-labelledby="ref-list-title">${reply.rows.map(referralRow).join('')}</ol>`;
  return `${head}<h3 class="ref-title" id="ref-list-title">${esc(t('referral.list'))}</h3>${list}`;
}

/** The reward toast at the next visit (`unseen` paid invitations); a tap opens the invite tab. `show` hides it in Purist. */
export function referralRewardToast(unseen: number, open: () => void, show: () => boolean): GainToast {
  return { gain: 'achievement:people', title: t('referral.toast'), sub: t('referral.toastSub', { n: unseen }), open, show };
}

export interface ReferralPorts { referrals?: ReferralUi }
export interface ReferralTabHandle {
  render(): void;
  /** The tab became visible: render and read the invitations again. */
  activate(): void;
}

export function mountReferralTab(pane: HTMLElement, ctx: ReferralPorts): ReferralTabHandle {
  pane.innerHTML = HTML;
  let shown: string | null = null;
  const link = (): string | null => ctx.referrals?.view().reply?.link ?? null;
  function render(): void {
    applyI18n(pane);
    const view = ctx.referrals?.view() ?? { status: 'loading', reply: null };
    const reply = view.reply;
    $('ref-link').hidden = !reply;
    if (reply) {
      $('ref-link-value').textContent = reply.link;
      $('ref-code').textContent = t('referral.code', { code: reply.code });
    }
    const body = $('ref-body'), html = referralBody(view);
    // Identical markup keeps its nodes: WebKit drops a click whose pressed node was replaced.
    if (shown !== html) { shown = html; body.innerHTML = html; body.querySelector('#ref-retry')?.addEventListener('click', () => { void ctx.referrals?.refresh(); }); }
    body.setAttribute('aria-busy', String(view.status === 'loading'));
  }
  async function copy(url: string): Promise<boolean> {
    try { await navigator.clipboard.writeText(url); toast(t('referral.copied')); return true; } catch { return false; }
  }
  $('ref-copy').addEventListener('click', () => {
    const url = link();
    if (url) void copy(url).then(ok => { if (!ok) toast(t('referral.copyFailed')); });
  });
  // The share sheet where the browser has one, else the clipboard.
  $('ref-share').addEventListener('click', () => {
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
    activate() { render(); void ctx.referrals?.refresh(); },
  };
}
