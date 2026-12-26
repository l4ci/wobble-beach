import { screenDef } from './defs';
import type { ProfileActions, ProfileFrom, ScreenRegistry, SessionQuery, SessionView, UiActions } from '../context';
import type { EconomyPorts } from '../contracts/economy';
import type { AccountUi } from '../contracts/account';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import type { Profile } from '../../config/types';
import type { BoardCountryLockedRejection, BoardUi } from '../contracts/board';
import type { LeaderboardUi, LeaderboardView } from '../contracts/leaderboard';
import type { FriendActionResult, FriendsUi, FriendsView } from '../contracts/friends';
import { toggleSwitch } from '../components/toggle-switch';
import { COLORS, playerTextColor } from '../../data/colors';
import { countries, flagCode } from '../../data/countries';
import { levelProgress, nextMilestone, shownEconomy } from '../../profile/economy';
import { itemLabel } from '../item-label';
import { randomName } from '../../data/names';
import { $, esc, replay } from '../dom';
import { chips, renderChipLabel, type ChipOption } from '../components/chips';
import { visibilityChoice } from '../components/visibility-choice';
import { mountHelpTip } from '../components/help-tip';
import { tabRow } from '../components/tab-row';
import { toast } from '../components/toast';
import { setupConfirm, resetConfirmIdle, dangerLink } from '../components/confirm';
import { flagOf, personOption } from '../components/slot';
import { flagIcon, diceIcon } from '../components/participant-mark';
import { levelRing } from '../components/level-ring';
import { closeButton, closeLabel } from '../components/close-button';
import { enterScreen, insertCard, setCardTitle, type ScreenHandle } from './types';
import { mountAccountTab, type AccountPorts } from './account';
import { inviteOffered, mountReferralTab, referralDate } from './referral';
import type { ReferralUi } from '../contracts/referral';
import { applyI18n } from '../i18n-dom';
import { clipPlayerName, PLAYER_NAME_MAX } from '@wobble/shared/protocol';
import { t } from '../../i18n';

/** `BoardUi.choose` rejected because the chosen profile's country is locked (#1699). */
const isCountryLocked = (e: unknown): e is BoardCountryLockedRejection => typeof (e as Partial<BoardCountryLockedRejection> | null)?.countryChangeAt === 'number';

const HTML = `<div id="m-profile" class="cv" hidden data-i18n-aria-label="screens.title.player">
      <div class="pfhead" id="pf-head"></div>
      <div id="pf-tabs"></div>
      <div class="sect" data-sec="settings" id="pf-pane-settings">
        <div class="row" id="pf-switchrow"><span class="rl" data-i18n="screens.profile.profiles"></span><span class="chips" id="pf-switch"></span></div>
        <div class="row prow"><label class="rl" for="pf-name" data-i18n="screens.common.name"></label><input id="pf-name" maxlength="${PLAYER_NAME_MAX}" autocomplete="nickname" spellcheck="false"><button class="chip" id="pf-rnd" data-i18n-title="screens.common.randomName" data-i18n-aria-label="screens.common.randomName">${diceIcon()}</button></div>
        <div class="row"><span class="rl" data-i18n="screens.common.country"></span><select id="pf-country"></select><span class="flag-preview" id="pf-flag" aria-hidden="true"></span></div>
        <p class="pf-note" id="pf-country-lock" hidden></p>
        <div class="row" id="pf-board-headrow" hidden><span class="rl" data-i18n="screens.profile.boardTitle"></span></div>
        <div class="row" id="pf-board-profilerow" hidden><label class="rl" id="l-board-profile" for="pf-board-profile" data-i18n="screens.profile.boardProfile"></label><select id="pf-board-profile"></select></div>
        <div class="row tipped" id="pf-board-visrow" hidden><span class="rl" id="l-board-vis" data-i18n="screens.profile.visibility"></span><span id="pf-board-help"></span><span class="chips" id="pf-board-vis" role="group" aria-labelledby="l-board-vis"></span></div>
        <div class="row" id="pf-friendsrow" hidden><span class="rl" id="l-friend-requests" data-i18n="screens.profile.allowRequests"></span><span id="pf-friend-requests"></span></div>
        <div class="row" id="pf-statusrow" hidden><span class="rl" id="l-show-status" data-i18n="screens.profile.showStatus"></span><span id="pf-show-status"></span></div>
      </div>
      <div class="sect" data-sec="account" id="pf-account" hidden></div>
      <div class="sect" data-sec="invite" id="pf-invite" hidden></div>
      <div class="actions">
        <span class="left" id="pf-delgrp">${dangerLink('pf-del', 'screens.profile.delete', 'screens.profile.deleteText', 'screens.profile.deleteGo')}</span>
      </div>
      ${closeButton('pf-back', 'screens.common.close')}
    </div>`;

// Inactive (#1699): a short label fits the narrow column; the title and the board's own line give the reason and the way back.
export const rankLabel = (rank: number | { idleDays: number }): string => typeof rank === 'number' ? t('screens.profile.rank', { rank }) : t('screens.profile.rankInactive');
const rankTitle = (rank: number | { idleDays: number }): string => typeof rank === 'number' ? '' : ` title="${esc(t('screens.leaderboard.meInactive', { days: rank.idleDays }))}"`;

/** Profile header: ring, name, progress bar and the rest to the next level. */
/** `rank`: the leaderboard position or the inactive standing (#1699), shown only when given, as a button that opens the leaderboard. */
export function profileHeader(profile: Profile, xp: number, rank?: number | { idleDays: number } | null): string {
  const { level, into, span, left } = levelProgress(xp), pct = Math.round(1000 * into / span) / 10, m = nextMilestone(level);
  return `${levelRing(xp, 56)}<div class="meta"><span class="name">${esc(profile.name)} ${flagOf(profile.country)}</span>`
    + (rank == null ? '' : `<button type="button" id="pf-rank" class="pf-rank"${rankTitle(rank)}>${esc(rankLabel(rank))}</button>`)
    + `<div class="xpbar"><i style="width:${pct}%"></i></div>`
    + `<div class="xpline"><span>${t('screens.profile.level', { level })}</span><span>${t('screens.profile.xpLeft', { left, next: level + 1 })}</span></div>`
    + `<div class="xpline milestone"><span class="ach-part"><span class="ach-piece">${t('screens.profile.milestone', { level: m.level, reward: `<span class="ach-piece milestone-reward">${esc(m.item ? itemLabel(m.item) : t('screens.common.gold', { n: m.gold }))}</span>` }).replace(' · ', '</span><span class="ach-piece"><span class="line-sep"> · </span>')}</span></span></div></div>`;
}

/** The leaderboard standing the profile header shows, only for the board profile: the rank while listed, or the idle window while inactive. */
export function profileRank(view: LeaderboardView | null, boardProfileId: string | null, profileId: string): number | { idleDays: number } | null {
  const reply = view?.reply;
  if (!reply || boardProfileId !== profileId) return null;
  if (reply.me.state === 'inactive') return { idleDays: reply.activeDays };
  return reply.me.state === 'listed' ? reply.me.row.rank : null;
}

/** Title of the player overlay: the pill header names the player; purist mode has no pill and shows the plain player title. */
export function playerTitle(progression: boolean): string {
  return progression ? '' : t('screens.title.player');
}

export const PROFILE_DEF: ScreenDef = screenDef('m-profile');

/** Native options (plain country names) plus a drawn preview of the selected flag; the select's own text says the country, so the preview is decoration. */
export function renderCountrySelect(sel: HTMLSelectElement, value: string, preview?: HTMLElement): void {
  sel.innerHTML = ''; for (const [c, l] of countries()) sel.add(new Option(l, c, false, c === value));
  if (preview) showFlagPreview(preview, value);
}

/** The drawn flag of the selected country next to the picker. */
export function showFlagPreview(preview: HTMLElement, code: string): void { preview.innerHTML = flagIcon(flagCode(code)); }

/** Main-menu profile button and the `--p`/`--pl` accent colours; `xp` null = no level ring (purist mode). */
export function updateProfileButton(profile: Profile | null, xp: number | null): void {
  if (!profile) return;
  const pill = $('m-profile1');
  pill.innerHTML = `<i style="background:${COLORS[profile.color][0]}"></i><span>${esc(profile.name)} ${flagOf(profile.country)}</span>${xp === null ? '' : levelRing(xp)}`;
  // Plain-text name for the accessible label; the main menu appends the account state to it.
  const label = xp === null ? profile.name : `${profile.name} · ${t('screens.profile.level', { level: levelProgress(xp).level })}`;
  pill.dataset.label = label;
  pill.setAttribute('aria-label', label + (pill.dataset.accountState ?? ''));
  document.documentElement.style.setProperty('--p', COLORS[profile.color][0]);
  document.documentElement.style.setProperty('--pl', COLORS[profile.color][1]);
  // Text in the profile colour (the "vs" lines) uses the readable tint (#1838); dots, rings and bars keep `--p`.
  document.documentElement.style.setProperty('--p-text', playerTextColor(COLORS[profile.color][0]));
}

export type ProfileTab = 'settings' | 'account' | 'invite';

/**
 * The tab a request lands on: the account tab needs the account service, and without a profile it is the only tab (an e-mail link can
 * arrive before onboarding). `invite`: the invite tab is offered (#1703: signed in and not Purist), else it lands on settings.
 */
export function resolveProfileTab(next: ProfileTab, accountEnabled: boolean, hasProfile: boolean, invite = false): ProfileTab {
  if (!hasProfile) return 'account';
  if (next === 'invite') return invite && accountEnabled ? 'invite' : 'settings';
  return next === 'account' && !accountEnabled ? 'settings' : next;
}

/** One tab per available pane; the invite tab (#1703) follows the account tab and needs it. */
export function profileTabs(hasProfile: boolean, accountEnabled: boolean, invite = false): { id: ProfileTab; label: string; controls: string; elId: string }[] {
  return [
    ...(hasProfile ? [{ id: 'settings' as const, label: t('screens.title.profile'), controls: 'pf-pane-settings', elId: 'pf-tab-settings' }] : []),
    ...(accountEnabled ? [{ id: 'account' as const, label: t('account.title'), controls: 'pf-account', elId: 'pf-tab-account' }] : []),
    ...(hasProfile && accountEnabled && invite ? [{ id: 'invite' as const, label: t('referral.tab'), controls: 'pf-invite', elId: 'pf-tab-invite' }] : []),
  ];
}

/** Which action groups the bottom row shows: Delete on the settings tab, never mid-game (the active player would change). Stats open from the main menu. */
export function profileActionGroups(tab: ProfileTab, canSwitch: boolean): { delete: boolean } {
  return { delete: canSwitch && tab === 'settings' };
}

/** Value of the "new profile" entry in the switcher. */
const NEW_PROFILE = '__new';

/** The profile switcher chips: every profile, then the "new" entry. */
export function profileSwitchOptions(profiles: readonly { id: string; name: string }[], newLabel: string): ChipOption<string>[] {
  return [...profiles.map(p => personOption(p.id, p.name)), { value: NEW_PROFILE, label: newLabel }];
}

export interface ProfileHandle extends ScreenHandle {
  show(from: ProfileFrom, tab?: ProfileTab): void;
  /** Show the still open profile again (the account tab after a sign-in link) without resetting its opener or edits. */
  reopen(tab?: ProfileTab): void;
  setTab(t: ProfileTab): void;
  tab(): ProfileTab;
  /** Opener of the open profile; Close returns to it. */
  from(): ProfileFrom;
  onTabChange?: (tab: ProfileTab) => void;
  /** Close the profile and return to its opener (step2/tour/main menu); the app's close rules call it last. */
  close(): void;
  /** Re-render the account tab after an account change, only while it is visible; the invite tab comes or goes with the session. */
  renderAccount(): void;
  /** Re-render the invite tab after its invitations were read, only while it is visible. */
  renderInvite(): void;
  /** Repaint the leaderboard controls or own tag after the board entry changed, only while the profile is visible. */
  renderBoard(): void;
  /** Repaint the header (level, rank) after the leaderboard changed, only while the profile is visible. */
  renderHead(): void;
  /** Run close cleanup without navigating or rendering the originating setup. */
  leave(): void;
}

/**
 * The 'Allow friend requests' switch (#2326): shown for a signed-in account (the friends port is not `off`), on by default and
 * locked until a reply names the saved value.
 */
export function allowRequestsState(view: FriendsView | undefined): { shown: boolean; on: boolean; locked: boolean } {
  if (!view || view.status === 'off') return { shown: false, on: true, locked: true };
  return view.reply ? { shown: true, on: view.reply.allowRequests, locked: false } : { shown: true, on: true, locked: true };
}

/** The 'Show my status to friends' switch (#2327): as 'Allow friend requests'; a reply without the field (an older server) reads on. */
export function showStatusState(view: FriendsView | undefined): { shown: boolean; on: boolean; locked: boolean } {
  const r = allowRequestsState(view);
  return view?.reply && r.shown ? { ...r, on: view.reply.showStatus ?? true } : r;
}

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ProfilePorts extends AccountPorts {
  /** The server's numbers while its economy is live (#1346). */
  cloud?: {
    account: AccountUi;
    economy?: EconomyPorts;
    board: BoardUi;
    leaderboard: LeaderboardUi;
    /** 'Allow friend requests' (#2326). */
    friends: Pick<FriendsUi, 'view' | 'setAllowRequests' | 'setShowStatus'>;
    /** Invite friends (#1703). */
    referrals: ReferralUi;
  } | null;
  router: Pick<ScreenRouter, 'show'>;
  home: HomeReturn;
  actions: Pick<UiActions, 'applyColors' | 'applyProfileToPlayer1' | 'openLeaderboard' | 'showOwnProfile' | 'saveSettings'>;
  profileActions: Pick<ProfileActions, 'create' | 'deleteActive' | 'refreshButton' | 'setCountry' | 'setName' | 'switchTo'>;
  query: Pick<SessionQuery, 'features' | 'phase'>;
  screens: Pick<ScreenRegistry, 'matchSetup' | 'onboarding' | 'tournamentSetup'>;
  session: SessionView;
}

/** `close` runs for the Close button and Escape on both tabs; it owns the back rules and ends in `handle.close()`. */
export function mountProfile(root: HTMLElement, ctx: ProfilePorts, close?: () => void): ProfileHandle {
  const el = insertCard(root, PROFILE_DEF.id, HTML);
  mountHelpTip($('pf-board-help'), { label: 'screens.profile.visibility', text: 'screens.profile.visibilityHint' });
  const s = ctx.session, a = ctx.actions;
  const accountTab = mountAccountTab($('pf-account'), ctx, () => {
    const id = ctx.cloud?.board.view().boardProfileId;
    return (s.profiles.find(profile => profile.id === id) ?? s.profile)?.name ?? '';
  });
  const inviteTab = mountReferralTab($('pf-invite'), ctx);
  const accountOn = () => !!ctx.cloud?.account.view.enabled;
  /** The invite tab (#1703): a signed-in account outside Purist. */
  const inviteOn = () => inviteOffered(ctx);
  let pfTab: ProfileTab = 'settings', pfDirty = false, active = false;
  let profileFrom: ProfileFrom = 'step1';
  let shownHead: string | null = null;

  /** Texts that depend on the language (title, Close button, delete sentence). */
  function renderTabTexts(): void {
    if (!el.hidden) setCardTitle(playerTitle(ctx.query.features.progression));
    closeLabel($('pf-back')).textContent = t('screens.common.close');
    if (s.profile) $('pf-del-text').textContent = t('screens.profile.deleteText', { name: s.profile.name });
  }
  function renderHead(): void {
    const on = ctx.query.features.progression && !!s.profile;   // purist mode: no level header
    $('pf-head').style.display = on ? '' : 'none';
    if (!on) return;
    const rank = profileRank(ctx.cloud?.leaderboard.view() ?? null, ctx.cloud?.board.view().boardProfileId ?? null, s.profile!.id);
    const head = profileHeader(s.profile!, shownEconomy(ctx.cloud?.economy?.shown(s.profile!.id), s.stats[s.profile!.id]).xp, rank);   // the server's XP while its economy is live (#1346)
    // Identical markup keeps its nodes (a leaderboard refresh re-renders the header): WebKit drops a click whose pressed node was replaced.
    if (head !== shownHead) { shownHead = head; $('pf-head').innerHTML = head; }
  }
  /** One tab per available pane; the row is repainted in place, so focus survives a tab switch. */
  function renderTabs(): void {
    tabRow($('pf-tabs'), profileTabs(!!s.profile, accountOn(), inviteOn()), pfTab, id => setProfileTab(id as ProfileTab));
  }
  function renderProfile(): void {
    // Without the account service the overlay is the plain profile: a single tab is no tab row.
    $('pf-tabs').hidden = !s.profile || !accountOn();
    renderTabs();
    if (pfTab === 'account') accountTab.render();
    if (pfTab === 'invite') inviteTab.render();
    const profile = s.profile;
    // An e-mail link can arrive before onboarding: only the account tab exists then.
    if (!profile) { renderTabTexts(); renderHead(); return; }
    // switch / create profile: not mid-game (the active player would change)
    const canSwitch = ctx.query.phase !== 'paused';
    $('pf-switchrow').style.display = canSwitch ? '' : 'none';
    if (canSwitch) {
      chips($('pf-switch'), profileSwitchOptions(s.profiles, t('screens.profile.new')), profile.id, v => {
        if (v === NEW_PROFILE) {
          const np = ctx.profileActions.create();
          toast(t('screens.profile.toastNew', { name: np.name }));
        } else ctx.profileActions.switchTo(v);
        resetConfirmIdle('pf-del');
        a.saveSettings(); renderProfile();
      });
    }
    const groups = profileActionGroups(pfTab, canSwitch);
    $('pf-delgrp').style.display = groups.delete ? '' : 'none';
    renderTabTexts();
    if (document.activeElement !== $('pf-name')) $<HTMLInputElement>('pf-name').value = profile.name;
    renderCountrySelect($<HTMLSelectElement>('pf-country'), profile.country, $('pf-flag'));
    renderHead();
    renderBoard();
  }
  /** The leaderboard group of the settings tab: only for a signed-in account whose collection is in place. */
  function renderBoard(): void {
    const board = ctx.cloud?.board, view = board?.view();
    const on = !!board && !!view && view.status !== 'off' && s.profiles.length > 0;
    for (const id of ['pf-board-headrow', 'pf-board-profilerow', 'pf-board-visrow']) $(id).hidden = !on;
    renderFriendRequests(on);
    renderCountryLock(on ? lockedUntil(view!) : null);
    if (!board || !view || !on) return;
    const sel = $<HTMLSelectElement>('pf-board-profile');
    sel.innerHTML = ''; for (const p of s.profiles) sel.add(new Option(p.name, p.id, false, p.id === (view.boardProfileId ?? s.profile?.id)));
    sel.disabled = view.status !== 'ready' || view.saving;
    visibilityChoice($('pf-board-vis'), view.visibility, v => {
      void board.setVisibility(v).catch(() => { toast(t('screens.profile.boardError')); renderBoard(); });
    }, view.status !== 'ready' || view.saving);
  }
  /** The switch each row last built, so a row is rebuilt only on a change and keeps its focus. */
  const shownSwitch: Record<string, string | null> = {};
  /**
   * 'Allow friend requests' (#2326) and 'Show my status to friends' (#2327) under the visibility. Each switch is rebuilt only on a
   * change, so it keeps its focus.
   */
  function renderFriendRequests(board: boolean): void {
    const friends = ctx.cloud?.friends;
    const row = (rowId: string, holder: string, label: string, state: ReturnType<typeof allowRequestsState>, set: (v: boolean) => Promise<FriendActionResult>) => {
      const on = board && !!friends && state.shown;
      $(rowId).hidden = !on;
      if (!on) { shownSwitch[rowId] = null; return; }
      const key = `${state.on}|${state.locked}`;
      if (shownSwitch[rowId] === key) return;
      shownSwitch[rowId] = key;
      toggleSwitch($(holder), state.on, v => {
        void set(v).then(r => { if (!r.ok && r.error !== 'stale') toast(t('screens.profile.friendsError')); shownSwitch[rowId] = null; renderBoard(); });
      }, { labelledBy: label, disabled: state.locked });
    };
    row('pf-friendsrow', 'pf-friend-requests', 'l-friend-requests', allowRequestsState(friends?.view()), v => friends!.setAllowRequests(v));
    row('pf-statusrow', 'pf-show-status', 'l-show-status', showStatusState(friends?.view()), v => friends!.setShowStatus(v));
  }
  /** The end of the board country lock (#1699) while it runs, else null. */
  const lockedUntil = (view: { countryChangeAt: number | null }): number | null => view.countryChangeAt !== null && view.countryChangeAt > Date.now() ? view.countryChangeAt : null;
  /** While the lock runs, the board profile's country cannot change: its select is disabled and the note names the date. */
  function renderCountryLock(until: number | null): void {
    const own = until !== null && ctx.cloud?.board.view().boardProfileId === s.profile?.id;
    const sel = $<HTMLSelectElement>('pf-country'), note = $('pf-country-lock');
    sel.disabled = own; note.hidden = !own;
    note.textContent = own ? t('screens.profile.countryLocked', { date: referralDate(until!) }) : '';
    if (own) sel.setAttribute('aria-describedby', 'pf-country-lock'); else sel.removeAttribute('aria-describedby');
  }
  /** `entered`: the overlay was just shown, so an account tab reads its session even without a tab change. */
  function setProfileTab(next: ProfileTab, entered = false): void {
    next = resolveProfileTab(next, accountOn(), !!s.profile, inviteOn());
    const changed = pfTab !== next;
    pfTab = next;
    // The row keeps its buttons on a tab switch, so the delayed Enter refocus leaves the focused tab alone.
    renderTabs();
    el.querySelectorAll<HTMLElement>('[data-sec]').forEach(sec => { sec.hidden = sec.dataset.sec !== next; });
    const groups = profileActionGroups(next, ctx.query.phase !== 'paused');
    $('pf-delgrp').style.display = groups.delete ? '' : 'none';
    renderTabTexts();
    resetConfirmIdle('pf-del');
    if (next === 'account' && (changed || entered)) accountTab.activate();
    if (next === 'invite' && (changed || entered)) inviteTab.activate();
    if (changed) handle.onTabChange?.(pfTab);
  }
  function showProfile(from: ProfileFrom, tab: ProfileTab = 'settings'): void {
    // Opened from its header, the leaderboard has this profile open underneath: Change (#2882) returns to it, and Close still leads to its own opener.
    if (!(from === 'leaderboard' && active)) { profileFrom = from; pfDirty = false; active = true; }
    if (s.profile) $<HTMLInputElement>('pf-name').value = s.profile.name;
    ctx.router.show('m-profile'); setCardTitle(''); renderProfile(); setProfileTab(tab, true);
    if (from === 'leaderboard') $('pf-board-visrow').scrollIntoView({ block: 'center' });
    void ctx.cloud?.leaderboard.refresh();   // the rank in the header; the server reads the board live, so a settled match shows here
  }
  function reopenProfile(tab: ProfileTab = 'settings'): void {
    if (!active) { showProfile('step1', tab); return; }
    ctx.router.show('m-profile'); renderProfile(); setProfileTab(tab, true);
  }
  function closeProfile(): void {
    leaveProfile();
    if (profileFrom === 'step2') { ctx.router.show('m-step2'); enterScreen(ctx.screens.matchSetup); replay($('m-step2'), true); }
    else if (profileFrom === 'tour') { ctx.router.show('m-tour'); ctx.screens.tournamentSetup.render(); replay($('m-tour'), true); }
    else if (profileFrom === 'card') a.showOwnProfile();   // Edit profile on the own card (#2325 T4)
    else if (profileFrom === 'leaderboard') a.openLeaderboard('menu');
    else ctx.home.to('m-step1');
  }

  $('pf-back').addEventListener('click', () => (close ?? closeProfile)());
  function leaveProfile(): void {
    if (!active) return;
    active = false;
    resetConfirmIdle('pf-del');
    if (pfDirty) toast(t('screens.profile.toastSaved'));
    pfDirty = false;
    ctx.home.title();
    if (profileFrom === 'step2') { if (s.mode === 'bot') a.applyProfileToPlayer1(); a.applyColors(false); }
    else if (profileFrom === 'tour') ctx.screens.tournamentSetup.syncProfiles();
    ctx.profileActions.refreshButton();
  }
  $('pf-name').addEventListener('input', e => { const v = clipPlayerName((e.target as HTMLInputElement).value); if (v) { ctx.profileActions.setName(v); renderHead(); const on = $('pf-switch').querySelector<HTMLButtonElement>('.chip.on'); if (on) renderChipLabel(on, personOption(s.profile!.id, s.profile!.name)); pfDirty = true; } });
  $('pf-rnd').addEventListener('click', () => { pfDirty = true; ctx.profileActions.setName(randomName(Math.random)); renderProfile(); });
  $('pf-country').addEventListener('change', e => { const v = (e.target as HTMLSelectElement).value; showFlagPreview($('pf-flag'), v); ctx.profileActions.setCountry(v); });
  // The rank is re-rendered with the header, so the click is taken on the stable header element.
  $('pf-head').addEventListener('click', e => { if ((e.target as Element | null)?.closest?.('#pf-rank')) ctx.actions.openLeaderboard('profile'); });
  $('pf-board-profile').addEventListener('change', e => {
    void ctx.cloud?.board.choose((e.target as HTMLSelectElement).value)
      .catch((err: unknown) => toast(isCountryLocked(err) ? t('screens.profile.countryLocked', { date: referralDate(err.countryChangeAt) }) : t('screens.profile.boardError')))
      .finally(renderBoard);
  });
  // The sentence names the profile as it is now, so a rename without a re-render is covered.
  $('pf-del').addEventListener('click', renderTabTexts);
  setupConfirm('pf-del', 'screens.profile.deleteGo', () => {
    if (ctx.query.phase === 'paused' || !s.profile) return;
    const gone = ctx.profileActions.deleteActive();
    if (!s.profile) {
      active = false; pfDirty = false;   // the edited profile is gone: a later leave has nothing to report as saved
      ctx.home.title();
      ctx.router.show('m-onboard'); ctx.screens.onboarding.render();
      return;
    }
    renderProfile(); toast(t('screens.profile.toastDeleted', { name: gone.name }));
  }, { box: 'pf-del-box' });
  applyI18n(el);
  const handle: ProfileHandle = { el, def: PROFILE_DEF, render: renderProfile, show: showProfile, reopen: reopenProfile, setTab: setProfileTab, tab: () => pfTab, from: () => profileFrom,
    close: closeProfile, leave: leaveProfile,
    renderAccount: () => {
      if (el.hidden) return;
      // A sign-in adds the invite tab and a sign-out takes it away: the open invite tab falls back to settings.
      if (pfTab === 'invite' && !inviteOn()) { setProfileTab('settings'); return; }
      renderTabs();
      if (pfTab === 'account') accountTab.render();
    },
    renderInvite: () => { if (!el.hidden && pfTab === 'invite') inviteTab.render(); },
    renderBoard: () => {
      if (el.hidden) return;
      if (pfTab === 'account') accountTab.render(); else renderBoard();
    },
    renderHead: () => { if (!el.hidden) renderHead(); } };
  return handle;
}
