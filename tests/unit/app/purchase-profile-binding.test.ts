import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// #2576: a server-backed purchase answers later. The auto-equip belongs to the profile that bought; when another profile is
// active by then, the item stays unworn and nothing is put on in the background. A deferred economy adapter holds the answer.

import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import type { BuyOutcome } from '../../../src/app/economy-port';
import type { Profile } from '../../../src/config/types';
import { defaultSkinRef } from '../../../src/config/skin';
import { economyPortOf } from './support/economy-port';
import { fakeProfileUi } from './support/profile-ui';

const ui = fakeProfileUi();

/** A purchase whose answer the test releases: it books the item into the profile like the server mirror does, then answers. */
function rig() {
  const hostRng = seededRng(1);
  const app = createAppState({ createFxState, rng: hostRng });
  const repo = new MemoryRepository(() => 'id' + Math.random().toString(36).slice(2, 8));
  const persistence = createPersistence({ app, repo, deviceRepo: repo });
  const { reportSave, saveProfile, saveStatsOf } = persistence;
  const held: Array<(out: BuyOutcome | 'bought') => void> = [];
  const economy = {
    ...economyPortOf({ S: app.session, persistence: { saveProfile, saveStatsOf } }),
    buyItem: (p: Profile, id: string) => new Promise<BuyOutcome>(resolve => {
      held.push(out => {
        if (out === 'bought') { if (!p.inventory.includes(id)) p.inventory.push(id); resolve({ kind: 'bought', unlocks: [] }); } else resolve(out);
      });
    }),
  };
  const service = createProfileService({
    host: { app, repo, applyColors: vi.fn((reroll: boolean) => G.applyColors(app, reroll, hostRng)), twoHumans: () => G.twoHumans(app) },
    persistence: { reportSave, saveProfile, saveStatsOf },
    quests: { activateQuestProfile: vi.fn(), settleQuestMatch: vi.fn(), settleQuestGiveUp: vi.fn(), settleQuestDeparture: vi.fn(), quests: { claim: vi.fn(async () => 0) } },
    ui,
    economy,
  });
  const mk = (name: string) => service.createProfile({ name, color: 'Blau', inputs: ['wasd'], explicitInputs: true, country: 'DE' } as Parameters<typeof service.createProfile>[0]);
  const A = mk('Ada'), B = mk('Bo');
  service.switchProfile(A.id);
  const worn = (p: Profile) => JSON.stringify({ color: p.color, ball: p.ball, skin: p.skin, ballRandom: p.ballRandom });
  return { app, S: app.session, service, A, B, held, worn, answer: (out: BuyOutcome | 'bought' = 'bought') => held.shift()!(out) };
}

const ITEMS = [{ kind: 'colour', id: 'color:Pink' }, { kind: 'ball', id: 'ball:white' }, { kind: 'overlay item', id: 'cap:rot' }] as const;
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); });

describe('a purchase answered after the active profile changed (#2576)', () => {
  for (const item of ITEMS) {
    for (const bOwns of [false, true]) {
      it(`${item.kind} ${item.id}: B ${bOwns ? 'owns' : 'lacks'} it, A's item stays unworn, B and A wear nothing new`, async () => {
        const x = rig();
        if (bOwns) x.B.inventory.push(item.id);
        const result = x.service.buyItem(item.id);
        expect(result).toBeInstanceOf(Promise);
        x.service.switchProfile(x.B.id);
        const wornA = x.worn(x.A), wornB = x.worn(x.B);
        x.answer();
        expect(await result, 'the charge itself stays booked').toBe(true);
        await flush();
        expect(x.A.inventory).toContain(item.id);
        expect(x.worn(x.A)).toBe(wornA);
        expect(x.worn(x.B)).toBe(wornB);
        expect(x.S.profile).toBe(x.B);
      });
    }
  }
});

describe('a purchase answered while its profile is still active', () => {
  it.each(ITEMS)('$kind $id is worn on the buyer', async ({ id }) => {
    const x = rig();
    const result = x.service.buyItem(id);
    x.answer();
    expect(await result).toBe(true);
    const a = x.A;
    if (id === 'color:Pink') expect(a.color).toBe('Pink');
    else if (id === 'ball:white') expect(a.ball).toBe('ball:white');
    else expect(a.skin.parts).toContain('cap:rot');
  });

  it('a refusal wears nothing and answers false', async () => {
    const x = rig();
    const before = x.worn(x.A);
    const result = x.service.buyItem('cap:rot');
    x.answer({ kind: 'refused', status: { kind: 'short', missing: 10 }, unlocks: [] });
    expect(await result).toBe(false);
    expect(x.worn(x.A)).toBe(before);
  });

  it('the same profile object replaced by a reload without the item does not throw', async () => {
    const x = rig();
    const result = x.service.buyItem('cap:rot');
    x.held.shift()!('bought');
    x.A.inventory.splice(x.A.inventory.indexOf('cap:rot'), 1);   // the active copy lost the item before the follow-up ran
    expect(await result).toBe(true);
    await flush();
    expect(x.A.skin.parts).not.toContain('cap:rot');
  });
});

describe('a purchase answered after a match started (#2709)', () => {
  const started = (phase: 'play' | 'paused') => {
    const x = rig();
    const result = x.service.buyItem('cap:rot');
    x.S.match.phase = phase;
    x.S.skins = [{ id: 'bumps', parts: ['lei'] }, { id: 'plain', parts: ['tophat'] }];   // both sides as the match start dressed them
    return { ...x, result, worn: structuredClone(x.S.skins) };
  };

  it.each(['play', 'paused'] as const)('leaves the skins of both sides alone in phase %s and stores the item as worn', async phase => {
    const x = started(phase);
    x.answer();
    expect(await x.result).toBe(true);
    x.service.profileActions.clearPreview();   // the wardrobe ends its trial after the answer
    expect(x.S.skins).toEqual(x.worn);
    expect(x.A.skin.parts).toContain('cap:rot');
  });

  it('shows the bought item on the menu figure after the match', async () => {
    const x = started('play');
    x.answer();
    await x.result;
    G.toMainMenu(x.app, { rng: seededRng(2), openMenu: vi.fn() } as unknown as Parameters<typeof G.toMainMenu>[1]);
    expect(x.S.skins[0].parts).toContain('cap:rot');
    expect(x.S.skins[1]).toEqual(defaultSkinRef());
  });
});
