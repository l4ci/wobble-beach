import type { SessionView } from '../context';
import type { BoardCountryLockedRejection, BoardUi } from '../contracts/board';
import type { FriendActionResult, FriendsUi, FriendsView } from '../contracts/friends';
import { t } from '../../i18n';
import { $ } from '../dom';
import { referralDate } from '../screens/referral';
import { toast } from './toast';
import { toggleSwitch } from './toggle-switch';
import { visibilityChoice } from './visibility-choice';

/** Who sees the player (#2888): the visibility, the shown profile and the two friend settings of a signed-in account, in the Account window. */
export const profileVisibilityHtml = `<div id="account-shown" hidden>
      <h3 class="ac-head" id="l-account-vis" data-i18n="account.visibility.title"></h3>
      <span class="chips ac-vis" id="account-vis" role="group" aria-labelledby="l-account-vis"></span>
      <p class="mute" id="account-vis-note"></p>
      <div class="ac-panel">
        <div class="ac-row" id="account-profilerow"><label for="account-profile" data-i18n="screens.profile.boardProfile"></label><select id="account-profile"></select></div>
        <div class="ac-row" id="account-requestsrow" hidden><span id="l-friend-requests" data-i18n="screens.profile.allowRequests"></span><span id="account-requests"></span></div>
        <div class="ac-row" id="account-onlinerow" hidden><span id="l-show-status" data-i18n="screens.profile.showStatus"></span><span id="account-online"></span></div>
      </div>
    </div>`;

/** `BoardUi.choose` rejected because the chosen profile's country is locked (#1699). */
const isCountryLocked = (e: unknown): e is BoardCountryLockedRejection => typeof (e as Partial<BoardCountryLockedRejection> | null)?.countryChangeAt === 'number';

export interface SwitchState { shown: boolean; on: boolean; locked: boolean }
/**
 * The 'Allow friend requests' switch (#2326): shown for a signed-in account (the friends port is not `off`), on by default and
 * locked until a reply names the saved value.
 */
export function allowRequestsState(view: FriendsView | undefined): SwitchState {
  if (!view || view.status === 'off') return { shown: false, on: true, locked: true };
  return view.reply ? { shown: true, on: view.reply.allowRequests, locked: false } : { shown: true, on: true, locked: true };
}

/** The 'Friends see when I am online' switch (#2327): as 'Allow friend requests'; a reply without the field (an older server) reads on. */
export function showStatusState(view: FriendsView | undefined): SwitchState {
  const r = allowRequestsState(view);
  return view?.reply && r.shown ? { ...r, on: view.reply.showStatus ?? true } : r;
}

/** The slice of `UiContext` the group reads. */
export interface ProfileVisibilityPorts {
  session: Pick<SessionView, 'profile' | 'profiles'>;
  cloud?: { board: BoardUi; friends: Pick<FriendsUi, 'view' | 'setAllowRequests' | 'setShowStatus'> } | null;
}

/** Fills the group; it is only there for a signed-in account whose collection is in place. */
export function mountProfileVisibility(ctx: ProfileVisibilityPorts): { render(): void } {
  const s = ctx.session;
  /** The state each switch last built, so it is rebuilt only on a change and keeps its focus. */
  const shown: Record<string, string | null> = {};
  function renderSwitch(id: string, label: string, state: SwitchState, set: (v: boolean) => Promise<FriendActionResult>): void {
    $(`${id}row`).hidden = !state.shown;
    const key = state.shown ? `${state.on}|${state.locked}` : null;
    if (shown[id] === key) return;
    shown[id] = key;
    if (key === null) return;
    toggleSwitch($(id), state.on, v => {
      void set(v).then(r => { if (!r.ok && r.error !== 'stale') toast(t('screens.profile.friendsError')); shown[id] = null; render(); });
    }, { labelledBy: label, disabled: state.locked });
  }
  function render(): void {
    const board = ctx.cloud?.board, friends = ctx.cloud?.friends, view = board?.view();
    const on = !!board && !!view && view.status !== 'off' && s.profiles.length > 0;
    $('account-shown').hidden = !on;
    if (!on || !friends) return;
    const locked = view.status !== 'ready' || view.saving;
    visibilityChoice($('account-vis'), view.visibility, v => {
      void board.setVisibility(v).catch(() => { toast(t('screens.profile.boardError')); render(); });
    }, locked);
    $('account-vis-note').textContent = t(view.visibility === 'public' ? 'account.visibility.listed' : 'account.visibility.unlisted');
    // One profile leaves nothing to choose.
    $('account-profilerow').hidden = s.profiles.length < 2;
    const sel = $<HTMLSelectElement>('account-profile');
    sel.innerHTML = ''; for (const p of s.profiles) sel.add(new Option(p.name, p.id, false, p.id === (view.boardProfileId ?? s.profile?.id)));
    sel.disabled = locked;
    renderSwitch('account-requests', 'l-friend-requests', allowRequestsState(friends.view()), v => friends.setAllowRequests(v));
    renderSwitch('account-online', 'l-show-status', showStatusState(friends.view()), v => friends.setShowStatus(v));
  }
  $('account-profile').addEventListener('change', e => {
    void ctx.cloud?.board.choose((e.target as HTMLSelectElement).value)
      .catch((err: unknown) => toast(isCountryLocked(err) ? t('screens.profile.countryLocked', { date: referralDate(err.countryChangeAt) }) : t('screens.profile.boardError')))
      .finally(render);
  });
  return { render };
}
