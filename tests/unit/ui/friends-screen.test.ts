import { afterEach, describe, expect, it, vi } from 'vitest';
import { FRIEND_REQUESTS_IN_LIST_MAX, isFriendsReply, type FriendPlayer, type FriendRow, type FriendsReply } from '@wobble/shared/protocol';
import type { FriendsView } from '../../../src/ui/contracts/friends';
import type { ChallengesUi } from '../../../src/ui/contracts/challenges';
import { friendRow, friendsBody, friendsTabs, mountFriends, searchBody, type FriendsPorts } from '../../../src/ui/screens/friends';
import { icon } from '../../../src/ui/components/icon';
import { registry as actions } from '../../../src/render/icons/action-registry';
import { t } from '../../../src/i18n';
import { tabRow } from '../../../src/ui/components/tab-row';
import type { ReferralView } from '../../../src/ui/contracts/referral';
import { fakeDom } from './fake-dom';
import { toast } from '../../../src/ui/components/toast';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/tab-row', () => ({ tabRow: vi.fn() }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const A = 'AdaAdaAdaAdaAdaAdaAda1', B = 'BoBoBoBoBoBoBoBoBoBoB2', C = 'CyCyCyCyCyCyCyCyCyCyC3';
const LOOK = { skin: 'spiky', parts: [], color: 'Lila', ball: 'ball:swirl' };
const p = (name: string, publicId: string, extra: Partial<FriendPlayer> = {}): FriendPlayer => ({ publicId, name, country: 'DE', level: 7, look: null, ...extra });
const f = (name: string, publicId: string, won = 0, lost = 0): FriendRow => ({ ...p(name, publicId), score: { won, lost } });
const reply = (r: Partial<FriendsReply> = {}): FriendsReply => ({ friends: [], incoming: [], outgoing: [], allowRequests: true, ...r });
const ready = (r: FriendsReply, pending: string[] = []): FriendsView => ({ status: 'ready', reply: r, pending });

describe('2326 friend row', () => {
  it('one line: avatar, flag, name linked to the profile, level and the action', () => {
    const html = friendRow(p('Ada', A, { look: LOOK, level: 12 }), '<b>act</b>');
    expect(html).toMatch(/^<li class="lb-row fr-row">/);
    expect(html).toContain('<span class="fr-avatar" aria-hidden="true"><canvas class="fr-look"></canvas></span>');
    expect(html).toContain(`<a class="lb-name" href="#/p/${A}">Ada</a>`);
    expect(html).toContain(`<span class="fr-level">${t('screens.profile.level', { level: 12 })}</span>`);
    expect(html).toContain('<span class="fr-act"><b>act</b></span>');
  });
  it('without a look the avatar slot stays empty', () => {
    expect(friendRow(p('Ada', A), '')).toContain('<span class="fr-avatar" aria-hidden="true"></span>');
  });
  it('2329 a friend has the head-to-head score after the level in the line under the name, labelled in words', () => {
    const html = friendRow(f('Ada', A, 12, 9), '');
    const label = t('screens.friends.scoreLabel', { won: 12, lost: 9, name: 'Ada' });
    expect(html).toContain(`</span> · <span class="fr-score" role="img" aria-label="${label}">12 : 9</span></small>`);
  });
  it('2329 a pair that never played shows 0 : 0', () => {
    expect(friendRow(f('Ada', A), '')).toContain('>0 : 0</span>');
  });
  it('2329 a request row (no score) has no score', () => {
    expect(friendRow(p('Ada', A), '')).not.toContain('fr-score');
  });
});

describe('2326 friends body', () => {
  it('2328 online friends can be challenged; a friend in a match or offline has no button (#2987, #3254)', () => {
    const html = friendsBody({ ...ready(reply({ friends: [f('Ada', A), f('Bo', B), f('Cy', C)] })), presence: { [A]: 'online', [B]: 'match' } }, 'friends', null, { canChallenge: id => id === A });
    expect(html).not.toContain(`id="fr-challenge-${C}"`);
    expect(html).toContain(`id="fr-menu-${C}"`);
    expect(html).toContain(`data-act="challenge" data-id="${A}" title=`);
    expect(html).toContain(`id="fr-challenge-${A}"`);
    expect(html).not.toContain(`id="fr-challenge-${B}"`);
    expect(html).toContain(`data-act="menu" data-id="${A}"`);
    expect(html).toContain(`id="fr-menu-${A}"`);
  });
  it('2987 Challenge and Watch are icon buttons with their words as name and hint, and Remove is only behind the dots', () => {
    const v = { ...ready(reply({ friends: [f('Ada', A), f('Bo', B)] })), presence: { [A]: 'match', [B]: 'online' }, watch: { [A]: 'm1' } } as FriendsView;
    const html = friendsBody(v, 'friends', null, { canChallenge: () => true }, true);
    const button = (id: string) => new RegExp(`<button[^>]* id="${id}"[^>]*>(.*?)</button>`).exec(html)!;
    const watch = button(`fr-watch-${A}`), challenge = button(`fr-challenge-${B}`);
    expect(watch[1]).toBe(`${icon('action:watch', actions)}<span class="row-btn-name">${t('screens.friends.watch')}</span>`);
    expect(challenge[1]).toBe(`${icon('action:challenge', actions)}<span class="row-btn-name">${t('screens.roomFriends.invite')}</span>`);
    for (const [tag] of [watch, challenge]) expect(tag).not.toContain('aria-label');
    expect(watch[0]).toContain(`title="${t('screens.friends.watch')}"`);
    expect(html.match(/data-act="menu"/g)).toHaveLength(2);
    expect(html).not.toContain('data-act="remove"');
  });
  it('2987 the dots wait while an action on that friend is in flight', () => {
    expect(friendsBody(ready(reply({ friends: [f('Ada', A), f('Bo', B)] }), [B]), 'friends')).toMatch(new RegExp(`data-act="menu" data-id="${B}" disabled`));
  });
  it('2895 a friend in a match that can be watched has Watch in the place of Challenge; one in another match has none, an online one keeps the grey button', () => {
    const v = { ...ready(reply({ friends: [f('Ada', A), f('Bo', B), f('Cy', C)] })), presence: { [A]: 'match', [B]: 'match', [C]: 'online' }, watch: { [A]: 'm1', [C]: 'late' } } as FriendsView;
    const html = friendsBody(v, 'friends', null, { canChallenge: () => false }, true);
    expect(html).toContain(`id="fr-watch-${A}"`);
    expect(html).not.toContain(`id="fr-challenge-${A}"`);
    expect(html).not.toContain(`id="fr-challenge-${B}"`);
    expect(html).toContain(`data-act="challenge" data-id="${C}" disabled title=`);
    for (const id of [B, C]) expect(html).not.toContain(`id="fr-watch-${id}"`);
    expect(friendsBody(v, 'friends', null, { canChallenge: () => false }), 'a game without live watching').not.toContain('data-act="watch"');
    expect(friendsBody(v, 'friends', A, { canChallenge: () => false }, true), 'while Remove asks').not.toContain('data-act="watch"');
  });
  it('2328 friend requests never expose a challenge action', () => {
    const html = friendsBody(ready(reply({ incoming: [{ player: p('Ada', A), at: 1 }] })), 'requests', null, { canChallenge: () => true });
    expect(html).not.toContain('data-act="challenge"');
  });

  it('loading, error with Retry and off each draw their status line', () => {
    expect(friendsBody({ status: 'loading', reply: null, pending: [] }, 'friends')).toContain(t('screens.friends.loading'));
    const error = friendsBody({ status: 'error', reply: null, pending: [] }, 'friends');
    expect(error).toContain(t('screens.friends.error'));
    expect(error).toContain('id="fr-retry"');
    expect(friendsBody({ status: 'off', reply: null, pending: [] }, 'friends')).toContain(t('screens.friends.signin'));
    expect(friendsBody({ status: 'off', reply: null, pending: [] }, 'friends')).toContain('id="fr-signin"');
  });
  it('friends tab: the empty line, else a row per friend with its menu', () => {
    expect(friendsBody(ready(reply()), 'friends')).toContain(t('screens.friends.empty'));
    const html = friendsBody(ready(reply({ friends: [f('Ada', A, 12, 9), f('Bo', B)] })), 'friends');
    expect(html.match(/class="lb-row fr-row"/g)).toHaveLength(2);
    expect(html.match(/class="fr-score"/g)).toHaveLength(2);
    expect(html).toContain(`data-act="menu" data-id="${A}"`);
    expect(html).not.toContain(t('screens.friends.empty'));
  });
  it('2329 a reply from a server without the score (older, or deployed apart) is valid and draws its friends without a score cell', () => {
    const older = { friends: [p('Ada', A), p('Bo', B)], incoming: [], outgoing: [], allowRequests: true };
    expect(isFriendsReply(older)).toBe(true);
    const html = friendsBody(ready(older), 'friends');
    expect(html.match(/class="lb-row fr-row"/g)).toHaveLength(2);
    expect(html).not.toMatch(/fr-score|fr-meta|0 : 0/);
  });
  it('2327 friends are grouped Online, In a match, Offline, each row with its status dot; empty groups are left out', () => {
    const r = reply({ friends: [f('Ada', A), f('Bo', B), f('Cy', C)] });
    const html = friendsBody({ ...ready(r), presence: { [C]: 'online', [A]: 'match' } }, 'friends');
    const heads = [...html.matchAll(/<h3 class="section-head fr-head">([^<]*)<\/h3>/g)].map(m => m[1]);
    expect(heads).toEqual([t('screens.friends.groupOnline'), t('screens.friends.groupMatch'), t('screens.friends.groupOffline')]);
    expect(html.indexOf('>Cy<')).toBeLessThan(html.indexOf('>Ada<'));
    expect(html.indexOf('>Ada<')).toBeLessThan(html.indexOf('>Bo<'));
    expect(html).toContain(`<span class="fr-dot fr-dot-match" role="img" aria-label="${t('screens.friends.groupMatch')}"></span>`);
    expect(html).toContain(`<span class="fr-dot fr-dot-offline" role="img" aria-label="${t('screens.friends.groupOffline')}"></span>`);
    // Without presence (no connection, or an older server) everyone reads offline.
    const plain = friendsBody(ready(r), 'friends');
    expect([...plain.matchAll(/<h3 class="section-head fr-head">/g)]).toHaveLength(1);
    expect(plain).toContain(t('screens.friends.groupOffline'));
    // Requests carry no dot.
    expect(friendsBody({ ...ready(reply({ incoming: [{ player: p('Ada', A), at: 1 }] })), presence: { [A]: 'online' } }, 'requests')).not.toContain('fr-dot');
  });
  it('a friend in confirmation shows Really remove and Cancel', () => {
    const html = friendsBody(ready(reply({ friends: [f('Ada', A)] })), 'friends', A);
    expect(html).toContain(`data-act="remove-go" data-id="${A}"`);
    expect(html).toContain(`data-act="remove-cancel" data-id="${A}"`);
    expect(html).not.toContain('data-act="menu"');
  });
  it('requests tab: incoming with Accept and Decline, outgoing with Withdraw, the empty line without either', () => {
    expect(friendsBody(ready(reply()), 'requests')).toContain(t('screens.friends.requestsEmpty'));
    const html = friendsBody(ready(reply({ incoming: [{ player: p('Bo', B), at: 1 }], outgoing: [{ player: p('Cy', C), at: 2 }] })), 'requests');
    expect(html).toContain(t('screens.friends.incoming'));
    expect(html).toContain(t('screens.friends.outgoing'));
    expect(html).toContain(`data-act="accept" data-id="${B}"`);
    expect(html).toContain(`data-act="decline" data-id="${B}"`);
    expect(html).toContain(`data-act="withdraw" data-id="${C}"`);
    expect(html).not.toContain('fr-score');
    expect(html).not.toContain(t('screens.friends.requestsEmpty'));
  });
  it('a full list of received requests says that more wait', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ player: p(`P${i}`, `P${String(i).padStart(21, '0')}`), at: i }));
    const full = friendsBody(ready(reply({ incoming: rows(FRIEND_REQUESTS_IN_LIST_MAX) })), 'requests');
    expect(full).toContain(`<p class="fr-status fr-more">${t('screens.friends.moreRequests')}</p>`);
    expect(friendsBody(ready(reply({ incoming: rows(FRIEND_REQUESTS_IN_LIST_MAX - 1) })), 'requests')).not.toContain('fr-more');
  });
  it('a pending public id disables its buttons', () => {
    const html = friendsBody(ready(reply({ incoming: [{ player: p('Bo', B), at: 1 }] }), [B]), 'requests');
    expect(html).toMatch(/data-act="accept" data-id="[^"]+" disabled/);
  });
  it('the Requests tab names the number of incoming requests', () => {
    const tabs = friendsTabs(ready(reply({ incoming: [{ player: p('Bo', B), at: 1 }, { player: p('Cy', C), at: 2 }] })));
    expect(tabs.map(x => x.id)).toEqual(['friends', 'requests']);
    expect(tabs[1]).toMatchObject({ label: t('screens.friends.requests'), count: 2 });
    expect(friendsTabs(ready(reply()))[1].label).toBe(t('screens.friends.requests'));
  });
});

describe('3067 search body', () => {
  const found = (...players: [FriendPlayer, 'none' | 'friend' | 'outgoing' | 'incoming'][]) => ({ text: 'x', status: 'ready' as const, players: players.map(([player, relation]) => ({ player, relation })) });
  it('AC-3 one fitting action for each relation', () => {
    const html = (relation: 'none' | 'friend' | 'outgoing' | 'incoming', pending: string[] = []) => searchBody(found([p('Ada', A), relation]), pending);
    expect(html('none')).toContain(`data-act="add" data-id="${A}" title="${t('screens.friends.add')}">`);
    expect(html('incoming')).toContain(`data-act="accept" data-id="${A}" title="${t('screens.friends.accept')}">`);
    expect(html('outgoing')).toContain(`data-wait aria-disabled="true" title="${t('screens.friends.sent')}">`);
    expect(html('none', [A])).toContain('data-wait');
    expect(html('friend')).toContain(t('screens.friends.mark'));
    expect(html('friend')).not.toContain('<button');
  });
  it('AC-7 each other state has its line; only no connection has Retry', () => {
    const line = (status: 'short' | 'loading' | 'ready' | 'limited' | 'offline') => searchBody({ text: 'x', status, players: [] }, []);
    expect(line('short')).toContain(t('screens.friends.search.hint'));
    expect(line('loading')).toContain(t('screens.friends.search.loading'));
    expect(line('ready')).toContain(t('screens.friends.search.none'));
    expect(line('limited')).toContain(t('screens.friends.search.limited'));
    expect(line('offline')).toContain(t('screens.friends.search.offline'));
    for (const s of ['short', 'loading', 'ready', 'limited'] as const) expect(line(s)).not.toContain('fr-search-retry');
    expect(line('offline')).toContain('id="fr-search-retry"');
  });
});

describe('2326 friends screen', () => {
  function mount(signedIn: boolean, challenges?: ChallengesUi, accountReady = true, status = 'idle') {
    const accountView = { enabled: true, status, session: signedIn ? { accountId: 'a' } : null as { accountId: string } | null };
    const dom = fakeDom({ hidden: true });
    const show = vi.fn((id: string) => { dom.get(id).hidden = false; });
    const friends = { view: () => ready(reply()), refresh: vi.fn(async () => {}), poll: vi.fn(), incoming: () => 0 };
    const home = { to: vi.fn(), back: vi.fn() }, signIn = vi.fn();
    const referrals = { view: () => ({ status: 'loading', reply: null }), refresh: vi.fn(async () => {}), freshen: vi.fn(async () => {}) };
    const ctx = { router: { show, visible: () => null }, home, cloud: { friends, referrals, account: { ready: accountReady, open: signIn, view: accountView } }, session: { profile: null }, query: { features: { progression: true } }, challenges } as unknown as FriendsPorts;
    return { ...dom, handle: mountFriends(dom.root, ctx), show, friends, home, signIn, accountView };
  }
  it('opens the screen and reads the lists', () => {
    const s = mount(true);
    s.handle.open();
    expect(s.show).toHaveBeenCalledWith('m-friends');
    expect(s.friends.refresh).toHaveBeenCalledOnce();
  });
  it('2328 sends directly only while the selected player is still an eligible friend', () => {
    const challenges: ChallengesUi = {
      view: () => ({ state: 'idle', name: '', seconds: 0 }), canChallenge: vi.fn(() => true), canTeam: () => false, canInvite: () => false, blocked: () => null, invite: vi.fn(),
      send: vi.fn(), confirm: vi.fn(), confirmTeam: vi.fn(), accept: vi.fn(), decline: vi.fn(), cancel: vi.fn(), dismiss: vi.fn(),
    };
    const s = mount(true, challenges);
    s.friends.view = () => ready(reply({ friends: [f('Ada', A)] }));
    const click = (id: string) => s.get('fr-body').fire('click', { target: { closest: (selector: string) => selector === 'button[data-act]' ? { disabled: false, dataset: { act: 'challenge', id } } : null } });
    click(A); expect(challenges.send).toHaveBeenCalledExactlyOnceWith(A);
    click(B); expect(challenges.send).toHaveBeenCalledTimes(1);
    vi.mocked(challenges.canChallenge).mockReturnValue(false);
    click(A); expect(challenges.send).toHaveBeenCalledTimes(1);
  });
  it('2542 a signed-out player gets the pitch with the sign-in action, no tabs and no reads', () => {
    const s = mount(false);
    s.handle.open();
    expect(s.show).toHaveBeenCalledWith('m-friends');
    expect(s.home.to).not.toHaveBeenCalled();
    expect(s.friends.refresh).not.toHaveBeenCalled();
    const html = s.get('fr-list').innerHTML;
    expect(html).toContain(t('screens.friends.signin'));
    expect(html).toContain('id="fr-signin"');
    expect(s.get('fr-tabs').hidden).toBe(true);
  });
  it('2542 the sign-in action opens the existing sign-in', () => {
    const s = mount(false);
    s.handle.open();
    s.get('fr-body').fire('click', { target: { closest: (selector: string) => selector === '#fr-signin' ? {} : null } });
    expect(s.signIn).toHaveBeenCalledOnce();
  });
  it('2542 while the first session read is out the card shows neither pitch nor list', () => {
    const s = mount(false, undefined, false);
    s.handle.open();
    expect(s.get('fr-list').innerHTML).toBe('');
    expect(s.get('fr-body').attrs.get('aria-busy')).toBe('true');
    expect(s.get('fr-tabs').hidden).toBe(true);
  });
  describe('2542 the boot session read: answered signed in, answered signed out, failed', () => {
    it.each(['error', 'unavailable', 'rate-limited', 'cloud-deleted'])('a failed read (%s) shows the load error, neither pitch nor list nor tabs', status => {
      const s = mount(false, undefined, true, status);
      s.handle.open();
      const html = s.get('fr-list').innerHTML;
      expect(html).toContain(t('screens.friends.error'));
      expect(html).not.toContain('fr-signin');
      expect(html).not.toContain('lb-row');
      expect(s.get('fr-tabs').hidden).toBe(true);
      expect(s.get('fr-body').attrs.get('aria-busy')).toBe('false');
      expect(s.friends.refresh).not.toHaveBeenCalled();
    });
    it('a failed read shows the error whether or not the account latch has settled', () => {
      const s = mount(false, undefined, false, 'unavailable');
      s.handle.open();
      expect(s.get('fr-list').innerHTML).toContain(t('screens.friends.error'));
    });
    it('answered signed out: the pitch; answered signed in: the list', () => {
      const out = mount(false); out.handle.open();
      expect(out.get('fr-list').innerHTML).toContain('fr-signin');
      const inn = mount(true); inn.handle.open();
      expect(inn.get('fr-list').innerHTML).not.toContain('fr-signin');
      expect(inn.get('fr-tabs').hidden).toBe(false);
    });
    it('a later answer redraws the open card: from the error to the pitch, and from the error to the list', () => {
      const toPitch = mount(false, undefined, true, 'unavailable'); toPitch.handle.open();
      toPitch.accountView.status = 'idle'; toPitch.handle.render();
      expect(toPitch.get('fr-list').innerHTML).toContain('fr-signin');
      expect(toPitch.get('fr-list').innerHTML).not.toContain(t('screens.friends.error'));
      const toList = mount(false, undefined, true, 'unavailable'); toList.handle.open();
      toList.accountView.status = 'idle'; toList.accountView.session = { accountId: 'a' }; toList.handle.render();
      expect(toList.get('fr-list').innerHTML).not.toContain('fr-signin');
      expect(toList.get('fr-list').innerHTML).not.toContain(t('screens.friends.error'));
      expect(toList.get('fr-tabs').hidden).toBe(false);
    });
  });
  it('2542 a signed-in player never sees the pitch, whether or not the account latch has settled', () => {
    for (const settled of [true, false]) {
      const s = mount(true, undefined, settled);
      s.handle.open();
      expect(s.get('fr-list').innerHTML).not.toContain('fr-signin');
      expect(s.get('fr-tabs').hidden).toBe(false);
      expect(s.friends.refresh).toHaveBeenCalledOnce();
    }
  });
  it('2542 a build without accounts returns home', () => {
    const dom = fakeDom({ hidden: true });
    const home = { to: vi.fn() }, show = vi.fn();
    const handle = mountFriends(dom.root, { router: { show, visible: () => null }, home, cloud: null, session: { profile: null }, query: { features: { progression: true } } } as unknown as FriendsPorts);
    handle.open();
    expect(show).not.toHaveBeenCalled();
    expect(home.to).toHaveBeenCalledWith('m-step1');
  });
});

describe('3180 the Invite tab', () => {
  const LINK = 'https://wobble-beach.gg/?ref=K7MQ2XRA';
  const invite: ReferralView = { status: 'ready', reply: { code: 'K7MQ2XRA', link: LINK, unseen: 0, rows: [] } };
  /** A signed-in player with a profile; `offered` false leaves out one condition of the invite gate. */
  function mount(list: FriendsReply, opts: { progression?: boolean; tab?: 'friends' | 'invite' } = {}) {
    const dom = fakeDom({ hidden: true });
    const referrals = { view: () => invite, refresh: vi.fn(async () => {}), freshen: vi.fn(async () => {}) };
    const ctx = {
      router: { show: (id: string) => { dom.get(id).hidden = false; }, visible: () => null }, home: { to: vi.fn() },
      cloud: {
        friends: { view: () => ready(list), refresh: vi.fn(async () => {}) },
        account: { view: { enabled: true, session: { accountId: 'a' } } }, referrals,
      },
      session: { profile: { id: 'p1', color: 'Blau', skin: { id: 'default' } } },
      query: { features: { progression: opts.progression ?? true } },
    } as unknown as FriendsPorts;
    const handle = mountFriends(dom.root, ctx);
    handle.open(opts.tab ?? 'invite');
    return { ...dom, handle, referrals, ctx: ctx as unknown as { query: { features: { progression: boolean } } } };
  }
  const tabTo = (id: 'friends' | 'requests' | 'invite'): void => (vi.mocked(tabRow).mock.calls.at(-1)![3] as (id: string) => void)(id);
  it('the tab shows the loaded invite link at once and reads nothing', () => {
    const s = mount(reply());
    expect(s.get('fr-invite').hidden).toBe(false);
    expect(s.get('fr-ref-link').hidden).toBe(false);
    expect(s.get('fr-ref-copy').hidden).toBe(false);
    expect(s.get('fr-list').innerHTML).toBe('');
    expect(s.get('fr-search').hidden).toBe(true);
    expect(s.referrals.refresh).not.toHaveBeenCalled();
  });
  it('each appearance asks the service to freshen after the render pass, never to read outright', async () => {
    const s = mount(reply());
    expect(s.referrals.freshen).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(s.referrals.freshen).toHaveBeenCalled();
    for (let i = 0; i < 10; i++) { tabTo('requests'); tabTo('invite'); }
    await Promise.resolve();
    expect(s.referrals.refresh).not.toHaveBeenCalled();
  });
  it('the gate closing while Copy link has focus moves focus out of the hidden invite', () => {
    const s = mount(reply());
    const copy = s.get('fr-ref-copy') as unknown as { closest: (sel: string) => unknown };
    copy.closest = (sel: string) => sel === '[hidden]' && s.get('fr-invite').hidden ? s.get('fr-invite') : null;
    const body = s.get('fr-body') as unknown as { contains: (el: unknown) => boolean };
    body.contains = () => true;
    (document as unknown as { activeElement: unknown }).activeElement = copy;
    const back = vi.spyOn(s.get('fr-back'), 'focus');
    s.ctx.query.features.progression = false;
    s.handle.render();
    expect(s.get('fr-invite').hidden).toBe(true);
    expect(back).toHaveBeenCalled();
  });
  it('the Friends tab has no invite; its empty list has the button that opens the tab', () => {
    const s = mount(reply(), { tab: 'friends' });
    expect(s.get('fr-invite').hidden).toBe(true);
    expect(s.get('fr-list').innerHTML).toContain(t('screens.friends.empty'));
    expect(s.get('fr-list').innerHTML).toContain('id="fr-invite-open"');
    const focus = vi.spyOn(s.get('fr-tab-invite'), 'focus');
    (s.get('fr-body') as unknown as { fire(e: string, ev: unknown): void }).fire('click', { target: { closest: (sel: string) => sel === '#fr-invite-open' ? {} : null } });
    expect(s.get('fr-invite').hidden).toBe(false);
    expect(focus).toHaveBeenCalled();
  });
  it('a friend in the list: no invite under it and no button', () => {
    const s = mount(reply({ friends: [f('Ada', A)] }), { tab: 'friends' });
    expect(s.get('fr-invite').hidden).toBe(true);
    expect(s.get('fr-list').innerHTML).toContain(`data-act="menu" data-id="${A}"`);
    expect(s.get('fr-list').innerHTML).not.toContain('fr-invite-open');
  });
  it.each([['progression off', { progression: false }]] as const)('%s: a request for the tab shows Friends, without the button', (_, opts) => {
    const s = mount(reply(), opts);
    expect(s.get('fr-invite').hidden).toBe(true);
    expect(s.get('fr-list').innerHTML).toContain(t('screens.friends.empty'));
    expect(s.get('fr-list').innerHTML).not.toContain('fr-invite-open');
    expect(vi.mocked(tabRow).mock.calls.at(-1)![2]).toBe('friends');
  });
  it('three tabs while the invite is offered', () => {
    expect(friendsTabs(ready(reply()), true).map(x => x.id)).toEqual(['friends', 'requests', 'invite']);
  });
  it('the Requests tab stays as it is: no invite there', () => {
    const s = mount(reply({ incoming: [{ player: p('Bo', B), at: 1 }] }));
    tabTo('requests');
    expect(s.get('fr-invite').hidden).toBe(true);
    expect(s.get('fr-list').innerHTML).toContain('data-act="accept"');
  });
  const fire = (node: unknown): void => { (node as { fire(e: string): void }).fire('click'); };
  it('a refused copy shows the link itself', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => { throw new Error('denied'); } } });
    const s = mount(reply());
    fire(s.get('fr-ref-copy'));
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(LINK));
    vi.unstubAllGlobals();
  });
  it('Copy writes the link; Share shows only where the device can share', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const s = mount(reply());
    expect(s.get('fr-ref-share').hidden).toBe(true);
    fire(s.get('fr-ref-copy'));
    expect(writeText).toHaveBeenCalledWith(LINK);
    await vi.waitFor(() => expect(toast).toHaveBeenCalledWith(t('online.status.copied')));
    vi.stubGlobal('navigator', { share: vi.fn() });
    s.handle.render();
    expect(s.get('fr-ref-share').hidden).toBe(false);
    vi.unstubAllGlobals();
  });
});
