import { createFxState } from '../../../src/fx/state';
import { describe, expect, it, vi } from 'vitest';
import { createCosmetics } from '../../../src/app/online/cosmetics';
import { COLOR_NAMES } from '../../../src/data/colors';
import { createAppState } from '../../../src/game/state';
import { seededRng, type Rng } from '../../../src/sim/rng';
import type { HandshakeHost } from '../../../src/net/handshake';
import { newProfileStats } from '../../../src/profile/model';

function setup(invite?: Parameters<typeof createCosmetics>[0]['invite'], rng: Rng = seededRng(2)) {
  const S = createAppState({ createFxState, rng: seededRng(1) }).session;
  return { S, cos: createCosmetics({ session: S, rng, invite }) };
}
const inviteOf = (guestId: string | null) => ({ token: () => 'tok', guestId: () => guestId, record: vi.fn() });

describe('online cosmetics', () => {
  it('own() cuts the typed name to 18 characters', () => {
    const { S, cos } = setup();
    S.profile = null;
    S.playerNames[0] = 'x'.repeat(30);
    expect(cos.own().name).toBe('x'.repeat(18));
  });

  it('2365 own() sends the public id only for the board profile of a signed-in account', () => {
    const S = createAppState({ createFxState, rng: seededRng(1) }).session;
    const id = 'AbCdEfGhIjKlMnOpQrSt_-';
    const publicIdOf = vi.fn((profileId: string) => (profileId === 'p1' ? id : null));
    S.profile = { id: 'p1', name: 'Anna', color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] };
    expect(createCosmetics({ session: S, rng: seededRng(2), publicIdOf }).own().publicId).toBe(id);
    expect(createCosmetics({ session: S, rng: seededRng(2) }).own()).not.toHaveProperty('publicId');
    S.profile = { ...S.profile, id: 'p2' };
    expect(createCosmetics({ session: S, rng: seededRng(2), publicIdOf }).own()).not.toHaveProperty('publicId');
    S.profile = null;
    expect(createCosmetics({ session: S, rng: seededRng(2), publicIdOf }).own()).not.toHaveProperty('publicId');
  });

  it('own() sends the level of the server XP while the economy is live (#1983)', () => {
    const S = createAppState({ createFxState, rng: seededRng(1) }).session;
    S.profile = { id: 'p1', name: 'Anna', color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] };
    S.stats = { p1: { ...newProfileStats(), xp: 1600 } };
    expect(createCosmetics({ session: S, rng: seededRng(2) }).own().level).toBe(5);
    expect(createCosmetics({ session: S, rng: seededRng(2), serverEconomy: () => ({ gold: 0, xp: 99 }) }).own().level).toBe(1);
    expect(createCosmetics({ session: S, rng: seededRng(2), serverEconomy: () => null }).own().level).toBe(5);
  });

  it('own() resolves a random colour through the injected rng', () => {
    const rng = { next: () => 0 } as unknown as Rng;
    const { S, cos } = setup(undefined, rng);
    S.profile = null; S.playerColor = 'random';
    expect(cos.own().color).toBe(COLOR_NAMES[0]);
  });

  it('own() keeps a chosen colour', () => {
    const { S, cos } = setup();
    S.profile = null; S.playerColor = COLOR_NAMES[1]!;
    expect(cos.own().color).toBe(COLOR_NAMES[1]);
  });

  it('linkJoinOf answers only for a link join with a guest id', () => {
    expect(setup(inviteOf('g1')).cos.linkJoinOf(true)).toEqual({ profileId: 'g1' });
    expect(setup(inviteOf('g1')).cos.linkJoinOf(false)).toBeUndefined();
    expect(setup(inviteOf(null)).cos.linkJoinOf(true)).toBeUndefined();
    expect(setup().cos.linkJoinOf(true)).toBeUndefined();
  });

  it('inviteOffer is the host token, or nothing', () => {
    expect(setup(inviteOf(null)).cos.inviteOffer()).toBe('tok');
    expect(setup().cos.inviteOffer()).toBeUndefined();
  });

  it('countLinkJoin records the guest hash the handshake saw, if any', () => {
    const inv = inviteOf(null);
    const { cos } = setup(inv);
    cos.countLinkJoin({ linkJoin: () => 'h1' } as unknown as HandshakeHost);
    cos.countLinkJoin({ linkJoin: () => undefined } as unknown as HandshakeHost);
    expect(inv.record.mock.calls).toEqual([['h1']]);
    expect(() => setup().cos.countLinkJoin({ linkJoin: () => 'h' } as unknown as HandshakeHost)).not.toThrow();
  });

  it('newSeed is a 32-bit integer from the rng', () => {
    const rng = { next: () => 0.5 } as unknown as Rng;
    expect(setup(undefined, rng).cos.newSeed()).toBe(0x80000000);
  });
});
