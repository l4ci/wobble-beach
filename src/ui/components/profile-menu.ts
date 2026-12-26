import type { ProfileActions, SessionQuery, SessionView, UiActions } from '../context';
import type { EconomyPorts } from '../contracts/economy';
import type { AccountUi } from '../contracts/account';
import type { Profile } from '../../config/types';
import { levelFor } from '../../profile/level';
import { shownEconomy } from '../../profile/economy';
import { closestTarget, esc } from '../dom';
import { t } from '../../i18n';
import { accountLine, type AccountLine } from './account-line';
import { beachPart, beachPicture, profileFigure } from './beach-picture';
import { mountModalPopup } from './modal-popup';
import { flagOf } from './slot';
import { toast } from './toast';

const ICON = (body: string): string => `<svg class="dock-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const GO = ICON('<path d="M9 5l7 7-7 7"/>'), PLUS = ICON('<path d="M12 4v16M4 12h16"/>');
const PHONE = ICON('<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18h2"/>');
const CLOUD = ICON('<path d="M7 19h10a4 4 0 0 0 1-7.9A6 6 0 0 0 6.5 9.5 4.8 4.8 0 0 0 7 19z"/>');
const MARKS: Record<AccountLine['tone'], string> = { ok: '✓', warn: '!', off: CLOUD, local: PHONE };

export interface ProfileMenuModel {
  readonly own: Pick<Profile, 'id' | 'name' | 'country'>;
  /** Every other profile, with its level (null in Purist mode). */
  readonly others: readonly (Pick<Profile, 'id' | 'name' | 'country'> & { readonly level: number | null })[];
  readonly line: AccountLine | null;
}

const avatar = (): string => beachPicture({ frame: 'tile', sky: 'online', figures: 1, className: 'pm-face' });
const words = (name: string, country: string, small: string): string => `<span class="pm-text"><b>${esc(name)} ${flagOf(country)}</b>${small ? `<small>${esc(small)}</small>` : ''}</span>`;

/** The rows of the menu: the own profile, the others, "New profile", then the account in words with one button. */
export function profileMenuHtml({ own, others, line }: ProfileMenuModel): string {
  return `<div class="pm-list"><button type="button" class="pm-row pm-own" id="pm-me">${avatar()}${words(own.name, own.country, t('screens.profile.view'))}${GO}</button>`
    + others.map(p => `<button type="button" class="pm-row" data-pick="${esc(p.id)}">${avatar()}${words(p.name, p.country, p.level === null ? '' : t('screens.profile.level', { level: p.level }))}</button>`).join('')
    + `<button type="button" class="pm-row" id="pm-new"><span class="pm-face pm-plus">${PLUS}</span><span class="pm-text"><b>${esc(t('screens.profile.new'))}</b></span></button></div>`
    + (line ? `<button type="button" class="pm-account" id="pm-account"><span class="pm-mark ${line.tone}" aria-hidden="true">${MARKS[line.tone]}</span>`
      + `<span class="pm-text"><b>${esc(t(line.text))}</b>${line.detail || line.hint ? `<small>${esc(line.detail ?? t(line.hint!))}</small>` : ''}</span>`
      + `<span class="btn${line.hot ? ' primary' : ''}">${esc(t(line.go))}</span></button>` : '');
}

/** The slice of `UiContext` the menu reads. */
export interface ProfileMenuPorts {
  session: Pick<SessionView, 'profile' | 'profiles' | 'stats'>;
  query: Pick<SessionQuery, 'features' | 'phase'>;
  actions: Pick<UiActions, 'openNewProfile' | 'saveSettings' | 'showOwnProfile'>;
  profileActions: Pick<ProfileActions, 'switchTo'>;
  cloud?: { account: AccountUi; economy?: Pick<EconomyPorts, 'shown'> } | null;
}

/**
 * The menu under the profile button of the home screen (#2888). A tap on another profile switches to it and closes the menu, so the
 * player is home again; every other row leads to a window of its own. `changed` redraws the home screen after a switch.
 */
export function mountProfileMenu(host: HTMLElement, opener: HTMLElement, ctx: ProfileMenuPorts, changed: () => void): { render(): void; close(): void } {
  host.insertAdjacentHTML('beforeend', '<div id="m-profiles" class="modal-pop pm-pop" role="dialog" aria-modal="true" data-i18n-aria-label="screens.profile.profiles" hidden><div class="pm-board" id="pm-board"></div></div>');
  const pop = host.querySelector<HTMLElement>('#m-profiles')!, board = host.querySelector<HTMLElement>('#pm-board')!;
  const write = beachPart(board);
  const popup = mountModalPopup({ pop, host, opener, first: () => board.querySelector<HTMLElement>('#pm-me') });
  function render(): void {
    const { profile, profiles, stats } = ctx.session;
    if (pop.hidden || !profile) return;
    const { progression, skins } = ctx.query.features, others = profiles.filter(p => p.id !== profile.id);
    const level = (p: Profile): number | null => progression ? levelFor(shownEconomy(ctx.cloud?.economy?.shown(p.id), stats[p.id]).xp) : null;
    const html = profileMenuHtml({ own: profile, others: others.map(p => ({ id: p.id, name: p.name, country: p.country, level: level(p) })), line: accountLine(ctx.cloud?.account, navigator.onLine !== false) });
    const active = document.activeElement as HTMLElement | null, focused = active && board.contains(active) ? active : null;
    const again = focused?.id ? `#${focused.id}` : focused?.dataset.pick ? `[data-pick="${focused.dataset.pick}"]` : null;
    const top = board.querySelector('.pm-list')?.scrollTop ?? 0;
    if (!write(html, [profile, ...others].map(p => profileFigure(p, 'neutral', skins)))) return;
    const list = board.querySelector('.pm-list');
    if (list) list.scrollTop = top;
    if (again) (board.querySelector<HTMLElement>(again) ?? board.querySelector<HTMLElement>('#pm-me'))?.focus({ preventScroll: true });
  }
  /** Closes without the focus: the window that opens takes it, and its way back lands on the button (one-shot, taken by the home render). */
  const leave = (open: () => void): void => { popup.close(false); host.dataset.returnFocus = opener.id; open(); };
  function pick(id: string): void {
    const next = ctx.session.profiles.find(p => p.id === id);
    if (!next || ctx.query.phase === 'paused') return;
    ctx.profileActions.switchTo(id); ctx.actions.saveSettings();
    popup.close(); changed();
    toast(t('screens.profile.toastSwitched', { name: next.name }));
  }
  opener.setAttribute('aria-haspopup', 'dialog');
  opener.setAttribute('aria-expanded', 'false');
  opener.addEventListener('click', () => {
    if (!ctx.session.profile) return;
    pop.hidden = false; render();   // the rows exist before the popup gives the first one the focus
    popup.open();
  });
  board.addEventListener('click', e => {
    const row = closestTarget(e, 'button');
    if (!row) return;
    if (row.dataset.pick) pick(row.dataset.pick);
    else if (row.id === 'pm-me') leave(() => ctx.actions.showOwnProfile());
    else if (row.id === 'pm-new') leave(() => ctx.actions.openNewProfile());
    else if (row.id === 'pm-account') leave(() => ctx.cloud?.account.open());
  });
  return { render, close: () => { popup.close(false); } };
}
