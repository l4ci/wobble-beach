import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { memoryAuthStore } from '../src/auth-store';
import { memoryStore } from '../src/memory-store';
import { authDeps } from './match-http';
import { economySwitchContract, SWITCH_NOW } from './economy-switch-contract';

const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });

economySwitchContract('memory', async config => ({
  store: memoryStore(() => SWITCH_NOW, undefined, {}, config), auth: memoryAuthStore(),
}));

describe('2100 rejects stale economy compositions', () => {
  it('refuses an old store-side option instead of silently accepting two switches', () => {
    const stale = { referral: {}, economyLive: true };
    expect(() => memoryStore(undefined, undefined, stale)).toThrow(/economyLive/);
  });

  it('refuses the old route-side switch before building an app', async () => {
    const store = memoryStore();
    const matches = { enabled: true, sweepMs: 0, economyLive: true };
    const construction = buildApp({ store, ...authDeps(memoryAuthStore()).deps, matches });
    // Close the unexpected successful construction as well, so RED leaves no app behind.
    void construction.then(app => { apps.push(app); }, () => {});
    expect(await construction.then(() => null, (error: Error) => error.message)).toMatch(/economyLive/);
  });
});
