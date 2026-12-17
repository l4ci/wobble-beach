import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountMainMenu } from '../../../src/ui/screens/main-menu';
import { newProfileStats } from '../../../src/profile/model';
import { NEWS } from '../../../src/data/news';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';
import type { MainMenuPorts } from '../../../src/ui/screens/main-menu';

vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function dom() {
  return fakeDom({ hidden: true, extend: () => ({ querySelector: () => document.createElement('div') }) });
}

const showSettings = vi.fn();
function mount(opts: { enabled: boolean; signedIn?: boolean; previousVisit?: string; ready?: boolean; nudges?: boolean; label?: string; purist?: boolean; }) {
  const d = dom();
  const pill = d.get('m-profile1');
  const ctx = fakePorts<MainMenuPorts>({
    router: { show: vi.fn() }, session: { profile: { id: 'p', inventory: [] }, newsRead: [], stats: { p: { ...newProfileStats(), gold: 42 } }, purist: opts.purist ?? false },
    cloud: { account: { ready: opts.ready ?? true, view: { enabled: opts.enabled, session: opts.signedIn ? { accountId: 'a', previousVisit: opts.previousVisit } : null }, open: vi.fn() } },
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
  expect(badge.textContent).toBe(String(NEWS.filter(e => e.date >= '2026-11-11').length));
  expect(badge.hidden).toBe(false);
});

describe('523 account state on the profile pill', () => {
  it('has no account dock button', () => {
    expect(mount({ enabled: true }).d.html()).not.toContain('m-account1');
  });
  it('signed in: check class, name with state suffix', () => {
    const { pill } = mount({ enabled: true, signedIn: true });
    expect(pill.classes.has('account-signed-in')).toBe(true);
    expect(pill.classes.has('account-signed-out')).toBe(false);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · angemeldet');
  });
  it('signed out with nudges on: dot class and suffix', () => {
    const { pill } = mount({ enabled: true });
    expect(pill.classes.has('account-signed-out')).toBe(true);
    expect(pill.attrs.get('aria-label')).toBe('Volker · Level 1 · nicht angemeldet');
  });
  it('purist signed out: no class, suffix stays', () => {
    const { pill } = mount({ enabled: true, nudges: false, label: 'Volker' });
    expect(pill.classes.size).toBe(0);
    expect(pill.attrs.get('aria-label')).toBe('Volker · nicht angemeldet');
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
