import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { newProfileStats } from '../../../src/profile/model';
import { t } from '../../../src/i18n';
import { NEWS, PLAYTEST_NEWS_ID } from '../../../src/data/news';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';
import type { AccountSaveView } from '../../../src/ui/contracts/account';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  return fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div') }) });
}

const showSettings = vi.fn();
function mount(opts: { enabled: boolean; signedIn?: boolean; previousVisit?: string; ready?: boolean; nudges?: boolean; label?: string; purist?: boolean; save?: AccountSaveView['status'] }) {
  const d = dom();
  const pill = d.get('m-profile1');
  const ctx = fakePorts<MainMenuPorts>({
    router: { show: vi.fn(), onShown() {} }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: { ...newProfileStats(), gold: 42 } }, purist: opts.purist ?? false },
    cloud: { account: { ready: opts.ready ?? true, view: { enabled: opts.enabled, session: opts.signedIn ? { accountId: 'a', previousVisit: opts.previousVisit } : null }, open: vi.fn(), ...(opts.save ? { saves: { view: { scope: 'a', status: opts.save } } } : {}) } },
    query: { phase: 'menu', menuMode: 'start', features: { inventory: true, replays: true, achievements: true, progression: !opts.purist, accountNudges: opts.nudges ?? true } },
    actions: { showSettings: showSettings }, deviceEnv: () => ({ coarseOnly: false, shortSide: 1200, gamepads: 0 }),
  });
  const handle = mountMainMenu(d.root, ctx);
  pill.dataset.label = opts.label ?? 'Volker · Level 1';
  handle.render();
  return { d, pill, handle, ctx };
}

it('942 hides the news badge until identity resolves, then uses the account visit day', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T12:00:00Z'));
  const m = mount({ enabled: true, ready: false });
  const badge = m.d.get('m-news-badge');
  expect(badge.hidden).toBe(true);
  const account = m.ctx.cloud!.account as { ready: boolean; view: { session: object | null } };
  account.view.session = { accountId: 'a', previousVisit: '2026-11-11T23:59:59Z' };
  account.ready = true;
  m.handle.render();
  expect(m.d.get('m-news-icon').attrs.get('aria-label')).toContain(String(NEWS.filter(e => e.date >= '2026-11-11').length));
  expect(badge.hidden).toBe(false);
});

it('3082 a running playtest is one more unread item until the news was opened; an unresolved identity still hides it', () => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-01-01T12:00:00Z'));   // no post is recent
  const m = mount({ enabled: false }), badge = m.d.get('m-news-badge');
  expect(badge.hidden).toBe(true);
  (m.ctx as { playtest?: object }).playtest = {};
  m.handle.render();
  expect(badge.hidden).toBe(false);
  m.ctx.session.newsRead.push(PLAYTEST_NEWS_ID);
  m.handle.render();
  expect(badge.hidden).toBe(true);
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-14T12:00:00Z'));
  const both = mount({ enabled: false }), unread = () => Number(/\d+/.exec(both.d.get('m-news-icon').attrs.get('aria-label')!)![0]), posts = unread();
  expect(posts).toBeGreaterThan(1);
  (both.ctx as { playtest?: object }).playtest = {};
  both.handle.render();
  expect(unread()).toBe(posts + 1);   // the dot carries no number (#3080): the accessible name does
  const waiting = mount({ enabled: true, ready: false });
  (waiting.ctx as { playtest?: object }).playtest = {};
  waiting.handle.render();
  expect(waiting.d.get('m-news-badge').hidden).toBe(true);
});

describe('523 account state on the profile pill', () => {
  it('has no account dock button', () => {
    expect(mount({ enabled: true }).d.html()).not.toContain('m-account1');
  });
  it('signed in with the save in sync: check class, name with state suffix', () => {
    const { pill } = mount({ enabled: true, signedIn: true, save: 'ready' });
    expect([...pill.classes]).toEqual(['account-synced']);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · Spielstand gesichert');
  });
  it('signed in with a save that needs the player: warning class instead of the check', () => {
    const { pill } = mount({ enabled: true, signedIn: true, save: 'conflict' });
    expect([...pill.classes]).toEqual(['account-warn']);
    expect(pill.attrs.get('aria-label')).toBe(`Volker · Level 1 · ${t('account.status.conflict')}`);
  });
  it('signed in with a save on its way: no mark, the suffix says Saving', () => {
    const { pill } = mount({ enabled: true, signedIn: true, save: 'pending' });
    expect(pill.classes.size).toBe(0);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · Wird gesichert …');
  });
  it('signed out with nudges on: dot class and suffix', () => {
    const { pill } = mount({ enabled: true });
    expect(pill.classes.has('account-signed-out')).toBe(true);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · Nur auf diesem Gerät');
  });
  it('purist signed out: no class, suffix stays', () => {
    const { pill } = mount({ enabled: true, nudges: false, label: 'Volker' });
    expect(pill.classes.size).toBe(0);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Nur auf diesem Gerät');
  });
  it('service disabled: no class, name equals data-label', () => {
    const { pill } = mount({ enabled: false });
    expect(pill.classes.size).toBe(0);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1');
  });
});

describe('1242 Purist edition on the main screen', () => {
  it('shows the gold chip with the balance outside Purist', () => {
    const { d } = mount({ enabled: false });
    expect(d.get('m-gold').hidden).toBe(false);
    expect(d.get('m-gold-n').textContent).toBe('42');
  });
  it('hides the gold chip in Purist even with a profile', () => {
    expect(mount({ enabled: false, purist: true }).d.get('m-gold').hidden).toBe(true);
  });
  it('shows the Purist Edition label only in Purist', () => {
    expect(mount({ enabled: false }).d.get('m-purist').hidden).toBe(true);
    const d = mount({ enabled: false, purist: true }).d;
    expect(d.get('m-purist').hidden).toBe(false);
  });
});
