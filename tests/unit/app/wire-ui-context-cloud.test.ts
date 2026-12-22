import { afterEach, describe, expect, it, vi } from 'vitest';

import type { buildUiContext as BuildUiContext } from '../../../src/app/wire/ui-context';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';

// The wiring hands every account-bound port to the screens as one `cloud` object (#2227). The services behind the ports
// are doubles; only the shape and the economy rule are in question.
const app = createAppState({ createFxState, rng: seededRng(1) });
const view = () => ({ status: 'off', reply: null });
const stub = (extra: object = {}) => extra as never;

function inputs(economy: object | null, identity: object = {}) {
  const service = { view: view(), refresh: vi.fn(), loadAccounts: vi.fn(), connect: vi.fn() };
  return {
    core: {
      host: { app, S: app.session, blobs: [], twoHumans: () => false, nameOf: () => '', replayService: stub(), accountCloud: null, deviceRepo: stub() },
      persistence: { saveSettings: async () => ({ ok: true }) },
      quests: { quests: stub() },
      profiles: { inputSelection: vi.fn(), runningStats: vi.fn(), profileById: vi.fn(), profileAt: vi.fn(), profileActions: stub(), recentUnlocks: stub(), buySet: vi.fn(), equipSet: vi.fn(), claimQuest: vi.fn() },
    },
    destination: stub({ dest: { view: {} } }),
    account: {
      accountNudge: stub(), adminService: service, identity: stub({ view: { status: 'idle', session: null }, ...identity }), account: { ready: true }, saveConflictGate: stub(),
      board: stub({ view: vi.fn() }), leaderboard: stub({ view: vi.fn() }), publicProfiles: stub({ read: vi.fn() }), friends: stub({ view: vi.fn(), send: vi.fn() }),
      rating: stub({ read: vi.fn() }), economy: economy as never, achievementRewards: stub(), referralUi: stub({ view: vi.fn() }), referralOffer: stub(),
    },
    match: { session: stub(), deps: stub(), matchAdmissionSlot: { bind: vi.fn() } },
    online: { online: stub({ service: null }), onlineActions: stub(), eventNow: () => 0 },
    routing: { router: stub(), home: stub(), screenNav: stub(), wardrobe: stub(), setPurist: vi.fn(), replayViewer: stub(), replayState: { loading: false } },
    menuScreens: stub(), profileScreens: stub({ career: { open: vi.fn() } }), input: stub(), navigation: stub({ navigation: {} }), menu: stub(),
  } as unknown as Parameters<typeof BuildUiContext>[0];
}

/** The UI device module reads `document` while it loads, so the wiring loads under a stub. */
async function build(economy: object | null, identity?: object) {
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, getElementById: () => ({}) });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  const { buildUiContext } = await import('../../../src/app/wire/ui-context');
  return buildUiContext(inputs(economy, identity)).uiCtx;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('2227 the UI context holds the account-bound ports as one cloud object', () => {
  it('ports present: all of them sit under `cloud`, none at the top of the context', async () => {
    const uiCtx = await build(null);
    expect(Object.keys(uiCtx.cloud ?? {}).sort()).toEqual(['account', 'admin', 'board', 'friendOffer', 'friends', 'leaderboard', 'publicProfiles', 'rating', 'referrals']);
    for (const name of ['account', 'admin', 'board', 'leaderboard', 'publicProfiles', 'friends', 'friendOffer', 'referrals', 'rating', 'economy']) expect(uiCtx).not.toHaveProperty(name);
  });

  it('tells the screen when the service dropped a sign-in mail (#2780)', async () => {
    const uiCtx = await build(null, { requestLink: async () => false });
    expect(await uiCtx.cloud!.account.actions.requestLink('player@example.com')).toBe(false);
  });

  it('the economy port rides on the cloud object only while an economy service exists', async () => {
    const economy = { shown: () => null, mode: () => 'local', offline: () => false, unconfirmed: () => false, busy: () => false };
    expect((await build(economy)).cloud?.economy?.mode?.('p')).toBe('local');
    expect((await build(null)).cloud).not.toHaveProperty('economy');
  });
});
