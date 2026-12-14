import { afterEach, expect, it } from 'vitest';
import { newProfileStats, type AccountCollection } from '@wobble/shared';
import { ROUTES } from '@wobble/shared/protocol';
import { buildApp } from '../src/app';
import { testApp } from './test-app';
import type { AuthStore } from '../src/auth-store';
import type { MatchConfig } from '../src/config';
import type { DocStore } from '../src/store';
import type { AccountProof } from '../src/account-save-store';
import { contractSuite } from './contract-guard';
import { authDeps, hash, login } from './match-http';
import { economyUrl } from './economy-route-contract';
import { input, limits, ok, ticket } from './ledger-contract';
import { profileBody } from './quest-fixtures';

export const SWITCH_NOW = Date.UTC(2026, 10, 3);
export type EconomyConfig = Pick<MatchConfig, 'economyLive'>;
export type MakeSwitchStore = (config: EconomyConfig) => Promise<{ store: DocStore; auth: AuthStore }>;

/** A single composition exercises HTTP consumers and settlement consumers against the same mutable switch. */
export function economySwitchContract(name: string, make: MakeSwitchStore): void {
  const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
  afterEach(async () => { await Promise.all(apps.splice(0).map(app => app.close())); });
  contractSuite(`2100 ${name} single economy switch`, () => {
    async function setup(epoch: boolean) {
      const config = { economyLive: false }, { store, auth } = await make(config);
      if (epoch) await store.cutover.open(SWITCH_NOW - 1000);
      const authFixture = authDeps(auth, () => SWITCH_NOW);
      const app = await testApp({ store, ...authFixture.deps, matches: { enabled: true, sweepMs: 0 } });
      apps.push(app);
      let serial = 0;
      const account = async (inviter?: string) => {
        const a = await login(app, store, authFixture.token, `switch-${++serial}`);
        const id = (await app.inject({ url: ROUTES.accountSession.path, headers: a.headers })).json().accountId as string;
        const device = (await store.deviceBySecretHash(hash(a.bearer)))!;
        if (inviter) expect(await store.referrals.setPending(device, await store.referrals.code(inviter), SWITCH_NOW)).toBe('stored');
        const selected = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: a.headers,
          payload: { local: [{ key: 'profile:p1', body: profileBody('p1'), updatedAt: SWITCH_NOW }], accountRevision: 0, deviceRevision: 0, choice: 'local' } });
        expect(selected.statusCode).toBe(200);
        const proof: AccountProof = { accountId: id, sessionHash: hash(a.cookie.slice(a.cookie.indexOf('=') + 1)), now: () => SWITCH_NOW };
        return { ...a, id, proof, device };
      };
      const play = async (a: Awaited<ReturnType<typeof account>>, career: string) => {
        const id = `switch-ticket-${++serial}`;
        expect(await store.matches.issue(a.proof, a.device, { ...ticket(id, 'bot', 'p1'), career, issuedAt: SWITCH_NOW - 100, expiresAt: SWITCH_NOW + 100_000 }, limits)).toMatchObject({ kind: 'ok' });
        await store.matches.commit(a.proof, a.device, id, input(1, ok(id), { now: SWITCH_NOW }));
        expect(await store.matches.read(a.proof, a.device, id)).toMatchObject({ status: 'settled' });
      };
      return { app, store, config, account, play };
    }

    for (const epoch of [true, false]) {
      it(epoch ? 'flips all five consumers false → true → false without rebuilding the app or stores' : 'keeps all five consumers closed without an epoch even when the shared switch is true', async () => {
        const r = await setup(epoch);
        const inviter = await r.account();
        for (const [phase, enabled] of [false, true, false].entries()) {
          r.config.economyLive = enabled;
          const live = enabled && epoch, a = await r.account(inviter.id);
          const read = await r.app.inject({ url: economyUrl('p1'), headers: a.headers });
          expect(read.statusCode).toBe(200);
          expect(read.json(), `economy read phase ${phase}`).toMatchObject({ live });
          const collection: AccountCollection = [
            { key: 'profile:p1', body: profileBody('p1'), updatedAt: SWITCH_NOW },
            { key: 'stats:p1', body: { ...newProfileStats(), gold: 77, goldEarned: 77 }, updatedAt: SWITCH_NOW },
          ];
          const saved = await r.app.inject({ method: 'PUT', url: ROUTES.accountSavesWrite.path, headers: a.headers, payload: { collection, revision: 1 } });
          expect(saved.statusCode).toBe(200);
          expect(saved.json()).toMatchObject({ economy: live ? 'live' : 'shadow' });
          const stats = (saved.json().collection as AccountCollection).find(doc => doc.key === 'stats:p1')!.body as Record<string, unknown>;
          expect(stats.gold, `save fence phase ${phase}`).toBe(live ? 0 : 77);
          for (const opponent of ['sunny', 'remy', 'bubbles']) await r.play(a, opponent);
          const rewards = await r.app.inject({ url: '/account/achievements/p1', headers: a.headers });
          expect(rewards.statusCode).toBe(200);
          expect(rewards.json(), `achievement view phase ${phase}`).toMatchObject({ live });
          // Claim commands intentionally continue shadow booking; only their visible reward view is gated.
          const claim = await r.app.inject({ method: 'POST', url: ROUTES.achievementClaim.path, headers: a.headers,
            payload: { profileId: 'p1', id: 'wins', tier: 1, requestId: `switch-claim-${phase}` } });
          expect(claim.statusCode).toBe(200);
          expect(claim.json()).toMatchObject({ gold: 20 });
          const rows = await r.store.ledger.entries(a.id);
          expect(rows.filter(row => row.source === 'career').map(row => row.gold), `career phase ${phase}`).toEqual(live ? [40, 40, 40] : []);
          expect(rows.filter(row => row.source === 'referral').map(row => row.gold), `invitee payout phase ${phase}`).toEqual(live ? [200] : []);
          const inviterRows = (await r.store.ledger.entries(inviter.id)).filter(row => row.source === 'referral');
          expect(inviterRows.map(row => row.gold), `inviter payouts phase ${phase}`).toEqual(epoch && phase >= 1 ? [200] : []);
        }
      });
    }
  });
}
