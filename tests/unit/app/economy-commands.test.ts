import { describe, expect, it } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import { economyCommand, type EconomyCommand } from '../../../src/app/economy-commands';

describe('economy command descriptors', () => {
  const cases = [
    { cmd: { kind: 'shop', profileId: 'p1', itemId: 'cap:rot' }, route: ROUTES.shopPurchase, target: 'cap:rot',
      body: { profileId: 'p1', itemId: 'cap:rot', requestId: 'r1', quoteVersion: 17 },
      reply: { profileId: 'p1', requestId: 'r1', itemId: 'cap:rot', price: 60, gold: 40, revision: 1 } },
    { cmd: { kind: 'set', profileId: 'p1', setId: 'basic' }, route: ROUTES.shopSetPurchase, target: 'basic',
      body: { profileId: 'p1', setId: 'basic', requestId: 'r1', quoteVersion: 17 },
      reply: { profileId: 'p1', requestId: 'r1', setId: 'basic', items: ['cap:rot'], price: 60, gold: 40, revision: 1 } },
    { cmd: { kind: 'achievement', profileId: 'p1', id: 'wins', tier: 2 }, route: ROUTES.achievementClaim, target: 'wins:2',
      body: { profileId: 'p1', id: 'wins', tier: 2, requestId: 'r1' },
      reply: { profileId: 'p1', requestId: 'r1', id: 'wins', tier: 2, gold: 10, revision: 1 } },
    { cmd: { kind: 'quest', profileId: 'p1', questId: 'p1:daily:2026-11-19:A' }, route: ROUTES.questClaim, target: 'p1:daily:2026-11-19:A',
      body: { profileId: 'p1', questId: 'p1:daily:2026-11-19:A', requestId: 'r1' },
      reply: { profileId: 'p1', requestId: 'r1', questId: 'p1:daily:2026-11-19:A', gold: 10, revision: 1 } },
  ] satisfies { cmd: EconomyCommand; route: { method: string; path: string }; target: string; body: unknown; reply: unknown }[];

  it.each(cases)('$cmd.kind binds its target, route, wire body and reply guard', ({ cmd, route, target, body, reply }) => {
    const prepared = economyCommand(cmd);
    expect(prepared.target).toBe(target);
    expect(prepared.route).toBe(route);
    expect(prepared.body({ requestId: 'r1', quoteVersion: 17 })).toEqual(body);
    expect(route.req(body)).toBe(true);
    expect(prepared.route.res(reply)).toBe(true);
    for (const other of cases.filter(c => c.cmd.kind !== cmd.kind)) expect(prepared.route.res(other.reply)).toBe(false);
    expect(prepared.route.res({})).toBe(false);
  });

  it('ignores caller fields outside the wire payload', () => {
    const cmd = { kind: 'shop' as const, profileId: 'p1', itemId: 'cap:rot', injected: true, requestId: 'wrong' };
    expect(economyCommand(cmd).body({ requestId: 'saved', quoteVersion: 17 })).toEqual({ profileId: 'p1', itemId: 'cap:rot', requestId: 'saved', quoteVersion: 17 });
  });
});
