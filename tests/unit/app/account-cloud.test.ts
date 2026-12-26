import { describe, expect, it, vi } from 'vitest';
import type { AccountCollection } from '../../../packages/shared/src/protocol';
import { client, collection, server } from './support/account-server';
import { replyOf } from './memory-account';
import type { SentRequest } from './memory-account';
import type { AccountReply } from '../../../src/app/account-request';
import { carryEdits, holdSave, type HeldSave } from '../../../src/profile/window-edits';
import { KEYS } from '../../../src/storage/keys';
import { ACCOUNT_STORE_KEY } from '../../../src/storage/account-root';
import { newProfileStats } from '../../../src/profile/model';
import { settleGame } from '../../../src/profile/settle';
import type { Award } from '../../../src/profile/economy';
import type { ProfileStats } from '../../../src/profile/model';
import type { ProfileView } from '../../../packages/server/src/economy-fence';
import { thresholdFor } from '../../../src/profile/level';
import { MILESTONE_ITEMS } from '../../../src/data/level-rewards';

const identity = { accountId: 'a', csrfToken: 'csrf' };
/** A new account takes the save of this device without a question (one empty side). */
async function linked(s: ReturnType<typeof server>) { const c = await client(s); await c.cloud.connect(identity); expect(c.cloud.view.status).toBe('ready'); c.reboot(); await c.cloud.connect(identity); return c; }
const names = (docs: AccountCollection | readonly { key: string; body: unknown }[]) => docs.filter(d => d.key.startsWith('profile:') && d.body).map(d => (d.body as { name: string }).name);
/** Runs the timers the cloud scheduled (an immediate re-read after a 409 or a resolved conflict) and waits for the refresh. */
async function settleTimers(c: Awaited<ReturnType<typeof client>>) { for (const timer of c.timers.splice(0)) timer(); await vi.waitFor(() => expect(c.cloud.view.busy).toBe(false)); }

it('disconnecting a live identity pauses sync and preserves the dirty account copy', async () => {
  const c = await linked(server());
  const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Still local';
  await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
  const envelope = c.cloud.repo.root().accounts.a;
  c.pause.mockClear();
  await c.cloud.connect(null);
  expect(c.pause).toHaveBeenCalled();
  expect(c.cloud.view.status).toBe('signed-out');
  expect(c.cloud.repo.scope).toBe('a');
  expect(c.cloud.repo.root().accounts.a).toEqual(envelope);
});

describe('2687 outfit slots across devices', () => {
  const outfit = (color: string) => ({ skin: { id: 'bumps', parts: [] }, color, ball: 'ball:logo' });
  const slotsOf = (docs: readonly { key: string; body: unknown }[]) => (docs.find(d => d.key === 'profile:p')!.body as { outfits?: unknown }).outfits;
  const slotsAt = (s: ReturnType<typeof server>) => slotsOf(s.account!.collection);
  const puts = (s: ReturnType<typeof server>) => s.log.filter(r => r.method === 'PUT').length;
  type Client = Awaited<ReturnType<typeof client>>;
  async function edit(c: Client, change: (p: { name: string; outfits?: unknown }) => void) {
    const { profiles } = await c.cloud.repo.loadProfiles(); change(profiles[0]!);
    expect((await c.cloud.repo.saveProfiles(profiles, 'p')).ok).toBe(true);
  }
  /** Device A stored `slots`; device B synced that revision with a version before the slots, which dropped the field, and now runs this one. */
  async function updated(slots: unknown[], games = 1) {
    const s = server(), a = await linked(s), b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.resolve('other'); b.reboot(); await b.cloud.connect(identity);
    await a.cloud.refresh(); await edit(a, p => { p.outfits = slots; }); await a.cloud.refresh(); await b.cloud.refresh();
    expect(slotsAt(s)).toEqual(slots);
    const root = JSON.parse(b.data.get(ACCOUNT_STORE_KEY)!), save = root.accounts.a;
    for (const doc of [...save.collection, ...save.base]) if (doc.key === 'profile:p') delete doc.body.outfits;
    // `games` 0: neither side holds progress.
    if (!games) {
      const fresh = (docs: AccountCollection) => docs.map(d => d.key === 'stats:p' ? { ...d, body: newProfileStats() } : { ...d, body: { ...(d.body as object), inventory: ['bumps'], skin: { id: 'bumps', parts: [] } } }) as AccountCollection;
      s.setCollection(fresh(s.account!.collection)); save.collection = fresh(save.collection); save.base = fresh(save.base); save.revision = s.account!.revision;
    }
    b.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root)); b.reboot();
    expect((await b.cloud.repo.loadProfiles()).profiles[0]!.outfits).toBeUndefined();
    s.log.length = 0;
    return { s, b };
  }

  it('a set saved on one device is there on the second device after sync', async () => {
    const s = server(), a = await linked(s);
    const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.resolve('other'); b.reboot(); await b.cloud.connect(identity);
    await a.cloud.refresh();
    const { profiles } = await a.cloud.repo.loadProfiles();
    profiles[0]!.outfits = [null, outfit('Blau') as never];
    expect((await a.cloud.repo.saveProfiles(profiles, 'p')).ok).toBe(true);
    await a.cloud.refresh();
    expect(slotsOf(s.account!.collection)).toEqual([null, outfit('Blau')]);
    await b.cloud.refresh();
    expect((await b.cloud.repo.loadProfiles()).profiles[0]!.outfits).toEqual([null, outfit('Blau')]);
  });

  it('a device that updates with an unsent edit takes the slots the server kept, loads them and stops pushing', async () => {
    const kept = [outfit('Gelb')], { s, b } = await updated(kept);
    await edit(b, p => { p.name = 'Edited'; });
    b.onCollectionChanged.mockClear();
    await b.cloud.connect(identity);
    expect(b.cloud.view.status).toBe('ready');
    expect(b.onCollectionChanged).toHaveBeenCalledWith('incoming');
    expect((await b.cloud.repo.loadProfiles()).profiles[0]).toMatchObject({ name: 'Edited', outfits: kept });
    const before = puts(s);
    await b.cloud.refresh();
    expect(puts(s)).toBe(before);
  });

  it('a set saved into a free slot before the first sync joins the stored slots', async () => {
    const { s, b } = await updated([outfit('Gelb'), outfit('Blau'), outfit('Grün')]);
    await edit(b, p => { p.outfits = [null, null, null, outfit('Orange')]; });
    await b.cloud.connect(identity);
    const all = [outfit('Gelb'), outfit('Blau'), outfit('Grün'), outfit('Orange')];
    expect(slotsAt(s)).toEqual(all);
    expect(b.cloud.view.status).toBe('ready');
    expect((await b.cloud.repo.loadProfiles()).profiles[0]!.outfits).toEqual(all);
  });

  it.each([['local', 'Orange'], ['other', 'Gelb']] as const)('a set saved into a slot the device did not know is used asks first; %s keeps the other slots', async (keep, first) => {
    const stored = [outfit('Gelb'), outfit('Blau'), outfit('Grün')], { s, b } = await updated(stored);
    await edit(b, p => { p.outfits = [outfit('Orange')]; });
    await b.cloud.connect(identity);
    expect(b.cloud.view.status).toBe('conflict');
    expect(puts(s)).toBe(0);
    await b.cloud.refresh();
    expect(slotsAt(s)).toEqual(stored);
    await b.cloud.resolve(keep); await settleTimers(b);
    expect(b.cloud.view.status).toBe('ready');
    expect(slotsAt(s)).toEqual([outfit(first), outfit('Blau'), outfit('Grün')]);
    expect(slotsOf(b.cloud.repo.state()!.collection)).toEqual(slotsAt(s));
  });

  it('a set saved while the first push is under way asks too', async () => {
    const stored = [outfit('Gelb'), outfit('Blau')], { s, b } = await updated(stored);
    await edit(b, p => { p.name = 'Edited'; });
    const answer = s.answer.getMockImplementation()!;
    let saved = false;
    s.answer.mockImplementation(async req => {
      const reply = await answer(req);
      if (req.method === 'PUT' && !saved) { saved = true; await edit(b, p => { p.outfits = [outfit('Orange')]; }); }
      return reply;
    });
    await b.cloud.connect(identity); await b.cloud.refresh();
    expect(saved).toBe(true);
    expect(slotsAt(s)).toEqual(stored);
    expect(b.cloud.view.status).toBe('conflict');
  });

  it('a set saved while the menu loads the slots of the account goes into a free slot', async () => {
    const { s, b } = await updated([outfit('Gelb'), outfit('Blau')]);
    const load = async (): Promise<HeldSave> => ({ ...await b.cloud.repo.loadProfiles(), stats: {} });
    // As the menu reloads (`bootstrap.ts`): a copy, the load, the player's edit during it, the merge.
    const menu = await load();
    let merged: HeldSave | null = null;
    b.onCollectionChanged.mockImplementation(async () => {
      const base = holdSave(menu), theirs = await load();
      menu.profiles[0]!.outfits = [outfit('Orange') as never];
      carryEdits(base, menu, theirs); merged = theirs;
      return true;
    });
    await edit(b, p => { p.name = 'Edited'; });
    await b.cloud.connect(identity);
    expect(merged).not.toBeNull();
    expect((await b.cloud.repo.saveProfiles(merged!.profiles, 'p')).ok).toBe(true);
    await b.cloud.refresh();
    expect(b.cloud.view.status).toBe('ready');
    expect(slotsAt(s)).toEqual([outfit('Gelb'), outfit('Blau'), outfit('Orange')]);
  });

  it('replacing a slot while its first save is under way needs no question', async () => {
    const s = server(), c = await linked(s);
    await edit(c, p => { p.outfits = [outfit('Blau')]; });
    const answer = s.answer.getMockImplementation()!;
    let replaced = false;
    s.answer.mockImplementation(async req => {
      const reply = await answer(req);
      if (req.method === 'PUT' && !replaced) { replaced = true; await edit(c, p => { p.outfits = [outfit('Orange')]; }); }
      return reply;
    });
    await c.cloud.refresh(); await c.cloud.refresh();
    expect(replaced).toBe(true);
    expect(c.cloud.view.status).toBe('ready');
    expect(slotsAt(s)).toEqual([outfit('Orange')]);
  });

  it('a kept account save whose request fails is not replaced by the next refresh', async () => {
    const stored = [outfit('Gelb'), outfit('Blau')], { s, b } = await updated(stored, 0);
    await edit(b, p => { p.outfits = [outfit('Orange')]; });
    await b.cloud.connect(identity);
    expect(b.cloud.view.status).toBe('conflict');
    const answer = s.answer.getMockImplementation()!;
    let failed = 0;
    s.answer.mockImplementation(req => req.path.endsWith('/select') && !failed++ ? Promise.resolve(replyOf(503, {})) : answer(req));
    await b.cloud.resolve('other');
    expect(failed).toBe(1);
    await b.cloud.refresh();
    expect(slotsAt(s)).toEqual(stored);
    expect(b.cloud.view.status).toBe('conflict');
    await b.cloud.resolve('other'); await settleTimers(b);
    expect(b.cloud.view.status).toBe('ready');
    expect(slotsAt(s)).toEqual(stored);
    expect(slotsOf(b.cloud.repo.state()!.collection)).toEqual(stored);
  });

  it('replacing a slot the device knows needs no question', async () => {
    const s = server(), c = await linked(s);
    await edit(c, p => { p.outfits = [outfit('Blau'), outfit('Gelb')]; }); await c.cloud.refresh();
    await edit(c, p => { p.outfits = [outfit('Orange'), outfit('Gelb')]; }); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('ready');
    expect(slotsAt(s)).toEqual([outfit('Orange'), outfit('Gelb')]);
  });
});

describe('223 account collection controller', () => {
  it('1865 keeps a linked device local conflict choice through the normal write when local select is refused', async () => {
    const s = server(), c = await linked(s);
    const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Keep local';
    await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
    s.setAccount('Remote');
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('conflict');
    const answer = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(req => req.path.endsWith('/select') && req.body?.choice === 'local'
      ? Promise.resolve(replyOf(400, { error: 'invalid-choice' })) : answer(req));
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('ready');
    expect(names(s.account!.collection)).toEqual(['Keep local']);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Keep local');
    expect(c.cloud.repo.root()).not.toHaveProperty('selection');
  });
  it.each([['local', 1130, 1700], ['account', 1110, 1650]] as const)('997 two devices settle milestone rewards, resolve with %s and reload without double pay or item loss', async (choice, gold, xp) => {
    const s = server(), a = await client(s);
    await a.guest.saveStats('p', { ...newProfileStats(), xp: 1550, gold: 1000, goldEarned: 1000, rewardLevel: 4 });
    await a.cloud.connect(identity); a.reboot(); await a.cloud.connect(identity);
    const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.resolve('other'); b.reboot(); await b.cloud.connect(identity);
    await a.cloud.refresh();

    const settle = async (c: typeof a, base: Award) => {
      const { profiles, activeId } = await c.cloud.repo.loadProfiles(), p = profiles[0];
      const st = await c.cloud.repo.loadStats(p.id);
      const settled = settleGame(st, { kind: 'game', name: p.name, side: 0, base, full: true, result: {
        mode: '2p', level: 1, winner: 0, score: [15, 10], points: [15, 10], sets: [1, 0], maxDeficit: [0, 0],
        stats: { longest: 0, rally: 0, smashes: [0, 0], faults: [0, 0], touches: [0, 0] },
        playSeconds: 60, turbo: false, setsMode: 1,
      } }, { hour: 12, inventory: p.inventory });
      expect((await c.cloud.repo.saveStats(p.id, st)).ok).toBe(true);
      expect((await c.cloud.repo.saveProfiles(profiles, activeId)).ok).toBe(true);
      return settled;
    };
    // Both play against the same pre-milestone account, without seeing the other's settlement.
    expect((await settle(a, { gold: 10, xp: 100 })).view).toMatchObject({ levelGold: 100, levelItems: ['headband:gold'] });
    expect((await settle(b, { gold: 30, xp: 150 })).view).toMatchObject({ levelGold: 100, levelItems: ['headband:gold'] });
    await a.cloud.refresh(); await b.cloud.refresh();
    expect(b.cloud.view.status).toBe('conflict');
    await b.cloud.resolve(choice === 'account' ? 'other' : 'local');
    expect(b.cloud.view.status).toBe('ready');

    for (const c of [a, b]) {
      c.reboot(); await c.cloud.connect(identity);
      expect(c.cloud.repo.scope).toBe('a');
      expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold, goldEarned: gold, xp, rewardLevel: 5 });
      const p = (await c.cloud.repo.loadProfiles()).profiles[0];
      expect(p.inventory.filter(id => id === 'headband:gold')).toEqual(['headband:gold']);
      const next = await settle(c, { gold: 10, xp: 100 });
      expect(next.view).not.toHaveProperty('levelGold');
      expect(next.view).not.toHaveProperty('levelItems');
    }
    // Equal subsequent settlements converge without adding either copy of the level payment.
    await a.cloud.refresh(); await b.cloud.refresh();
    for (const c of [a, b]) {
      c.reboot(); await c.cloud.connect(identity);
      expect(c.cloud.view.status).toBe('ready');
      expect(c.cloud.repo.state()?.dirty).toBe(false);
      expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold: gold + 10, goldEarned: gold + 10, xp: xp + 100, rewardLevel: 5 });
      expect((await c.cloud.repo.loadProfiles()).profiles[0].inventory.filter(id => id === 'headband:gold')).toEqual(['headband:gold']);
    }
  });
  it('936 sign-in with progress on both sides opens a two-save conflict; keeping the account deletes the guest save and the device docs', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s);
    await c.cloud.connect(identity);
    expect(c.pause).toHaveBeenCalled(); expect(c.cloud.view.status).toBe('conflict');
    expect(c.cloud.view.conflict?.local.source).toBe('local'); expect(c.cloud.view.conflict?.other.source).toBe('account');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']); expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
    expect(s.log.some(x => x.path.endsWith('/select'))).toBe(false);
    await c.cloud.resolve('other');
    expect(s.log.at(-1)).toMatchObject({ path: '/v4/account/saves/select', device: 'device', body: { choice: 'account', accountRevision: 1, deviceRevision: 2 } });
    expect(s.log.at(-1)?.auth).toBeUndefined();
    expect(s.log.at(-1)?.body).not.toHaveProperty('localBackups');
    expect(c.cloud.view.status).toBe('ready'); expect(c.cloud.view.conflict).toBeNull(); expect(c.cloud.view.scope).toBe('a');
    expect((await c.cloud.repo.loadProfiles()).profiles.map(p => p.name)).toEqual(['Account']);
    expect((await c.guest.loadProfiles()).profiles).toEqual([]); expect((await c.guest.loadStats('p')).games).toBe(0);
    expect(s.devices.get('device')?.collection).toEqual([]);
    expect(c.onCollectionChanged).toHaveBeenCalledWith('explicit');
  });
  it('936 keeping this device sends it to the account and keeps the guest save; the account save is replaced', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s);
    await c.cloud.connect(identity); await c.cloud.resolve('local');
    expect(s.log.at(-1)?.body).toMatchObject({ choice: 'local', accountRevision: 1, deviceRevision: 2 });
    expect(names(s.account!.collection)).toEqual(['Local']); expect(s.account?.revision).toBe(2);
    expect((await c.guest.loadProfiles()).profiles.map(p => p.name)).toEqual(['Local']);
    expect(c.cloud.view.status).toBe('ready');
  });
  it('936 equal saves or one empty side never open the popup: the side with data is taken', async () => {
    const fresh = server(); const a = await client(fresh); await a.cloud.connect(identity);
    expect(a.cloud.view.status).toBe('ready'); expect(fresh.log.find(x => x.path.endsWith('/select'))?.body).toMatchObject({ choice: 'local', accountRevision: 0 });
    const same = server(); const b = await client(same); same.setCollection((await b.cloud.repo.capture()).collection); await b.cloud.connect(identity);
    expect(b.cloud.view.status).toBe('ready'); expect(b.cloud.view.conflict).toBeNull();
    const empty = server(); empty.setAccount('Account'); const e = await client(empty);
    e.data.set(KEYS.identities, '[]'); e.data.delete(KEYS.stats('p'));
    await e.cloud.connect(identity);
    expect(e.cloud.view.status).toBe('ready'); expect(empty.log.find(x => x.path.endsWith('/select'))?.body).toMatchObject({ choice: 'account' });
    expect((await e.cloud.repo.loadProfiles()).profiles.map(p => p.name)).toEqual(['Account']);
    const blank = server(); blank.setCollection([]); const f = await client(blank); await f.cloud.connect(identity);
    expect(f.cloud.view.status).toBe('ready'); expect(blank.log.find(x => x.path.endsWith('/select'))?.body).toMatchObject({ choice: 'local' });
  });
  it('936 a failed select keeps both saves and the conflict open', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const pair = c.cloud.view.conflict; const before = [...c.data];
    s.answer.mockResolvedValueOnce(replyOf(500, {})); await c.cloud.resolve('other');
    expect(c.cloud.view.status).toBe('conflict'); expect(c.cloud.view.conflict).toBe(pair);
    expect([...c.data].filter(([key]) => key !== ACCOUNT_STORE_KEY)).toEqual(before.filter(([key]) => key !== ACCOUNT_STORE_KEY)); expect(c.cloud.view.scope).toBeNull();
    expect(names(s.account!.collection)).toEqual(['Account']); expect(s.account?.revision).toBe(1);
    expect(names(s.devices.get('device')!.collection)).toEqual(['Device cloud']);
    await c.cloud.resolve('other'); expect(c.cloud.view.status).toBe('ready');
  });
  it('936 a failed selection staging prevents select and keeps both saves', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const original = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
    await c.cloud.resolve('other');
    expect(s.log.some(x => x.path.endsWith('/select'))).toBe(false);
    expect(c.cloud.view.status).toBe('conflict'); expect(c.cloud.view.scope).toBeNull();
    expect((await c.guest.loadProfiles()).profiles.map(p => p.name)).toEqual(['Local']);
    c.kv.set = original; await settleTimers(c);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']); expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
  });
  it('pushes revision-bound full collections, and a second device pulls clean updates while in the menu', async () => {
    const s = server(); const a = await linked(s); const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.resolve('other'); b.reboot(); await b.cloud.connect(identity);
    // A discovers B's selection revision before its next write.
    await a.cloud.refresh();
    const profiles = await a.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Changed by A';
    await a.cloud.repo.saveProfiles(profiles.profiles, 'p'); await a.cloud.refresh();
    expect(s.log.at(-1)?.method).toBe('PUT');
    await b.cloud.refresh();
    expect((await b.cloud.repo.loadProfiles()).profiles[0].name).toBe('Changed by A');
    expect(b.onCollectionChanged).toHaveBeenCalledWith('incoming');
    expect(b.cloud.view.status).toBe('ready');
  });
  it('pushes a dirty collection when another device selected the unchanged account before the next poll', async () => {
    const s = server(); const a = await linked(s); const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.resolve('other');
    expect(a.cloud.repo.state()?.revision).toBe(1);
    expect(s.account?.revision).toBe(2);

    const profiles = await a.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Before poll A';
    expect((await a.cloud.repo.saveProfiles(profiles.profiles, 'p')).ok).toBe(true);
    await a.cloud.refresh();

    expect(a.cloud.view.status).toBe('ready');
    expect(a.cloud.repo.state()).toMatchObject({ revision: 3, dirty: false });
    expect(s.log.at(-1)).toMatchObject({ method: 'PUT', body: { revision: 2 } });
    b.reboot(); await b.cloud.connect(identity);
    expect((await b.cloud.repo.loadProfiles()).profiles[0].name).toBe('Before poll A');
    expect(b.cloud.view.status).toBe('ready');
  });
  it('defers the entire incoming adoption during gameplay and shows conflict if local edits then diverge', async () => {
    const s = server(); const c = await linked(s); c.setApply(false); s.setAccount('Remote change');
    await c.cloud.refresh(); expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect(c.cloud.view.status).toBe('pending');
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'Offline change'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    c.setApply(true); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('conflict');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Offline change');
    expect(s.account?.collection[0].body).toMatchObject({ name: 'Remote change' });
  });
  it('936 two devices both changed the save: a two-save conflict, no write on either side until the player decides', async () => {
    const s = server(); const c = await linked(s); s.offline(true);
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'Offline'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    await c.cloud.refresh(); expect(c.cloud.repo.state()?.dirty).toBe(true);
    s.offline(false); s.setAccount('Other device'); await c.cloud.refresh(); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Offline']); expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Other device']);
    expect(s.log.some(x => x.method === 'PUT')).toBe(false);
    expect(names(s.account!.collection)).toEqual(['Other device']); expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Offline');
    await c.cloud.resolve('local');
    expect(s.log.at(-1)).toMatchObject({ method: 'PUT', path: '/v4/account/saves', body: { revision: 2 } });
    expect(names(s.account!.collection)).toEqual(['Offline']); expect(c.cloud.view.status).toBe('ready'); expect(c.cloud.repo.state()?.dirty).toBe(false);
  });
  it('936 keeping the account on a linked device replaces the changed device save', async () => {
    const s = server(); const c = await linked(s);
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'Mine'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    s.setAccount('Theirs'); await c.cloud.refresh(); expect(c.cloud.view.status).toBe('conflict');
    await c.cloud.resolve('other');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Theirs'); expect(c.cloud.repo.state()).toMatchObject({ dirty: false, conflicts: [] });
    expect(names(s.account!.collection)).toEqual(['Theirs']);
  });
  it('936 a 409 on write re-reads at once and shows the two-save conflict without a second PUT', async () => {
    const s = server(); const c = await linked(s);
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'Mine'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    s.onPut(() => { s.setAccount('Raced'); s.onPut(null); });
    await c.cloud.refresh(); expect(c.cloud.view.status).toBe('pending');
    await settleTimers(c);
    expect(c.cloud.view.status).toBe('conflict'); expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Raced']);
    expect(s.log.filter(x => x.method === 'PUT')).toHaveLength(1);
    await c.cloud.refresh(); expect(s.log.filter(x => x.method === 'PUT')).toHaveLength(1);
  });
  it('936 a stale tab result is settled before the account pair; keeping it replaces this save, then the sync pushes', async () => {
    const s = server(); const c = await linked(s); const older = c.cloud; const newer = c.reboot(); await newer.connect(identity);
    await older.repo.loadProfiles(); await newer.repo.loadProfiles();
    await newer.repo.saveStats('p', { ...newProfileStats(), games: 5 });
    await older.repo.saveStats('p', { ...newProfileStats(), games: 8 });
    s.setAccount('Account moved');
    await newer.refresh();
    expect(newer.view.status).toBe('conflict'); expect(newer.view.conflict?.other.source).toBe('tab');
    const stats = (docs: readonly { key: string; body: unknown }[]) => (docs.find(d => d.key === 'stats:p')?.body as { games: number }).games;
    expect(stats(newer.view.conflict!.local.collection)).toBe(5); expect(stats(newer.view.conflict!.other.collection)).toBe(8);
    const selects = s.log.filter(x => x.path.endsWith('/select')).length;
    await newer.resolve('other');
    expect(s.log.filter(x => x.path.endsWith('/select'))).toHaveLength(selects);
    expect(newer.repo.state()?.conflicts).toEqual([]); expect(stats(newer.repo.state()!.collection)).toBe(8);
    expect(c.onCollectionChanged).toHaveBeenCalledWith('incoming');
    await vi.waitFor(() => expect(newer.view.busy).toBe(false)); for (const timer of c.timers.splice(0)) timer();
    await vi.waitFor(() => expect(newer.view.status).toBe('conflict'));
    expect(newer.view.conflict?.other.source).toBe('account');
  });
  it('936 keeping this save against a tab result deletes the tab result locally', async () => {
    const s = server(); const c = await linked(s); const older = c.cloud; const newer = c.reboot(); await newer.connect(identity);
    await older.repo.loadProfiles(); await newer.repo.loadProfiles();
    await newer.repo.saveStats('p', { ...newProfileStats(), games: 5 }); await older.repo.saveStats('p', { ...newProfileStats(), games: 8 });
    await newer.refresh(); await newer.resolve('local');
    expect(newer.repo.state()?.conflicts).toEqual([]);
    expect((newer.repo.state()!.collection.find(d => d.key === 'stats:p')?.body as { games: number }).games).toBe(5);
  });
  it('sign out removes the local account collection, preserves guest data and restores cloud directly after login', async () => {
    const s = server(); const c = await linked(s);
    const guestBefore = [...c.data].filter(([key]) => key !== ACCOUNT_STORE_KEY);
    const staleWriter = c.cloud; c.reboot();
    await c.cloud.connect(identity);
    const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Stale offline copy';
    await c.cloud.repo.saveProfiles(profiles.profiles, 'p');
    expect(c.cloud.repo.state()?.dirty).toBe(true);
    // Server account data differs from the pending device copy.
    s.setAccount('Latest cloud');
    await c.cloud.signOut();
    expect(c.cloud.view.scope).toBeNull();
    expect(c.cloud.repo.root().accounts).toEqual({});
    expect([...c.data].filter(([key]) => key !== ACCOUNT_STORE_KEY)).toEqual(guestBefore);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect((await staleWriter.repo.saveStats('p', { ...newProfileStats(), games: 99 })).ok).toBe(false);
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('ready');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Latest cloud');
    expect(s.log.filter(x => x.path.endsWith('/select'))).toHaveLength(1);
    expect(c.start).not.toHaveBeenCalled();
  });
  it('936 a re-signed-in device whose guest save did not change since sign-out adopts the account save without a popup', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.signOut();
    expect((await c.guest.loadProfiles()).profiles[0].name).toBe('Local');
    // Progress made while signed in lives in the account save only.
    s.setAccount('Signed-in play');
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('ready'); expect(c.cloud.view.conflict).toBeNull();
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Signed-in play');
    expect(names(s.account!.collection)).toEqual(['Signed-in play']);
  });
  it('936 a re-signed-in device with guest progress made while signed out gets the two-save popup', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.signOut();
    const guest = await c.guest.loadProfiles(); guest.profiles[0].name = 'Guest progress'; expect((await c.guest.saveProfiles(guest.profiles, 'p')).ok).toBe(true);
    s.setAccount('Account save');
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    // Before the player confirms, the guest save is intact (the server save is checked below).
    expect((await c.guest.loadProfiles()).profiles[0].name).toBe('Guest progress');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Guest progress']); expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account save']);
    expect(names(s.account!.collection)).toEqual(['Account save']);
    await c.cloud.resolve('other');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Account save');
  });
  it('requires an explicit fresh-device action before another account can link; never overwrites the original guest token', async () => {
    const s = server(); const c = await linked(s); await c.cloud.connect({ accountId: 'b', csrfToken: 'other' });
    expect(c.cloud.view.status).toBe('device-bound'); const before = s.log.length;
    await c.cloud.refresh(); expect(s.log.length).toBe(before);
    await c.cloud.newDevice(); expect(s.log.some(x => x.path === '/devices')).toBe(true);
    expect(s.log.find(x => x.path === '/devices')).toMatchObject({ method: 'POST', auth: { session: 'required', device: 'none' }, device: null });
    // The fresh device holds no guest docs; the account save equals the save of this device, so it is taken at once.
    expect(c.kv.get(KEYS.syncToken)).toBe('device'); expect(c.cloud.view.status).toBe('ready');
  });
  it('holds guest uploads on a pending email or uncertain authentication even without a collection scope', async () => {
    const s = server(); const c = await client(s); await c.cloud.hold(); await c.cloud.start();
    expect(c.start).not.toHaveBeenCalled(); expect(c.cloud.view.scope).toBeNull();
  });
});

describe('223 account response boundaries', () => {
  it('a stale response from a previous account session cannot enter a newer scope or become its outbox base', async () => {
    const s = server(); const c = await linked(s);
    let resolve!: (response: AccountReply) => void;
    s.answer.mockImplementationOnce(() => new Promise<AccountReply>(done => { resolve = done; }));
    const pending = c.cloud.refresh();
    await c.cloud.connect({ accountId: 'b', csrfToken: 'new-csrf' });
    resolve(replyOf(200, { account: { collection: collection('Old account reply'), revision: 99 }, device: { collection: [], revision: 1, linked: true } }));
    await pending;
    expect(c.cloud.view.scope).toBe('a');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect(c.cloud.repo.state()?.revision).not.toBe(99);
  });
  it('401 pauses account requests until explicit reconnect and never starts guest backup', async () => {
    const s = server(), c = await client(s); await c.cloud.connect(identity);
    s.answer.mockResolvedValueOnce(replyOf(401, {})); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('signed-out'); const count = s.log.length;
    await c.cloud.refresh();
    for (const timer of c.timers.splice(0)) timer();
    await Promise.resolve();
    expect(s.log.length).toBe(count); expect(c.start).not.toHaveBeenCalled();
    await c.cloud.connect(identity); expect(c.cloud.view.status).toBe('ready');
  });
  it('a quota failure before server selection keeps the old local namespace and all original data', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const before = [...c.data]; const set = c.kv.set;
    c.kv.set = () => { throw new Error('quota'); };
    await c.cloud.resolve('local');
    expect(s.log.some(x => x.path.endsWith('/select'))).toBe(false);
    expect(c.cloud.view.status).toBe('conflict'); expect(c.cloud.view.scope).toBeNull();
    expect([...c.data]).toEqual(before); expect(names(s.account!.collection)).toEqual(['Account']);
    c.kv.set = set;
  });
  it.each(['local', 'other'] as const)('974 retries the same choice after server select succeeds but local activation fails keeping %s', async keep => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const set = c.kv.set, fetch = s.answer.getMockImplementation()!;
    // Fail only after the server committed, at activation's final atomic account-store write.
    s.answer.mockImplementation(async req => {
      const response = await fetch(req);
      if (req.path.endsWith('/select') && response.kind === 'ok') c.kv.set = (key, value) => {
        if (key === ACCOUNT_STORE_KEY) throw new Error('activation quota');
        set(key, value);
      };
      return response;
    });
    await c.cloud.resolve(keep);
    const kept = keep === 'local' ? 'Local' : 'Account';
    expect(names(s.account!.collection)).toEqual([kept]); expect(s.account?.revision).toBe(2);
    expect(s.devices.get('device')).toMatchObject({ collection: [], linked: true });
    expect(c.cloud.view.scope).toBeNull(); expect(c.cloud.view.status).toBe('conflict');
    expect(c.onCollectionChanged).not.toHaveBeenCalled();

    c.kv.set = set; s.answer.mockImplementation(fetch);
    await settleTimers(c);
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
    await c.cloud.resolve(keep);
    expect(c.cloud.view.status).toBe('ready'); expect(c.cloud.view.conflict).toBeNull();
    expect((await c.cloud.repo.loadProfiles()).profiles.map(p => p.name)).toEqual([kept]);
    expect(names(s.account!.collection)).toEqual([kept]);
    expect(c.cloud.repo.root()).not.toHaveProperty('selection');
    expect(c.onCollectionChanged).toHaveBeenCalledWith('explicit');
  });
  it.each([['local', false], ['other', false], ['local', true], ['other', true]] as const)('936 recovers both saves after a post-select write failure keeping %s (only final write: %s), including reload', async (keep, finalOnly) => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const set = c.kv.set;
    const fetch = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(async req => {
      const response = await fetch(req);
      if (req.path.endsWith('/select') && response.kind === 'ok') c.kv.set = (key, value) => {
        if (!finalOnly || key === ACCOUNT_STORE_KEY) throw new Error('quota after select');
        set(key, value);
      };
      return response;
    });
    await c.cloud.resolve(keep);
    expect(c.cloud.view.status).toBe('conflict');
    c.kv.set = set; s.answer.mockImplementation(fetch);
    c.reboot(); await c.cloud.connect(identity);
    const recoverable = new Set([...names((await c.cloud.repo.capture()).collection), ...names(c.cloud.view.conflict?.other.collection ?? []), ...names(s.account!.collection)]);
    expect(recoverable.size).toBe(2);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
    // The player can reverse the interrupted choice; both original saves remain recoverable.
    await c.cloud.resolve(keep === 'local' ? 'other' : 'local');
    expect(c.cloud.view.status).toBe('ready');
    const kept = keep === 'local' ? 'Account' : 'Local';
    expect(names(s.account!.collection)).toEqual([kept]);
    expect((await c.cloud.repo.loadProfiles()).profiles.map(p => p.name)).toEqual([kept]);
    expect(c.cloud.repo.root()).not.toHaveProperty('selection');
  });
  it('936 recovers both saves when the select response is lost and an immediate retry gets 409', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const fetch = s.answer.getMockImplementation()!;
    let loseResponse = true;
    s.answer.mockImplementation(async req => {
      const response = await fetch(req);
      if (loseResponse && req.path.endsWith('/select') && response.kind === 'ok') { loseResponse = false; return replyOf(0); }
      return response;
    });
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('conflict');
    await c.cloud.resolve('local'); // Retries the displayed revision before the next poll.
    await settleTimers(c);
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
    await c.cloud.resolve('other');
    expect(c.cloud.view.status).toBe('ready');
    expect(names(s.account!.collection)).toEqual(['Account']);
  });
  it.each([0, 1])('936 competing tab 409 cannot erase recovery after tab %s commits and fails its device write', async winner => {
    const s = server(); s.setAccount('Account'); const c = await client(s);
    const a = c.cloud; await a.connect(identity);
    const b = c.reboot(); await b.connect(identity);
    const fetch = s.answer.getMockImplementation()!;
    const requests: { req: SentRequest; finish: (response: AccountReply) => void }[] = [];
    s.answer.mockImplementation(req => req.path.endsWith('/select')
      ? new Promise<AccountReply>(finish => { requests.push({ req, finish }); }) : fetch(req));
    const resolving = [a.resolve('local'), b.resolve('local')];
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const kept = await fetch(requests[winner].req); expect(kept).toMatchObject({ kind: 'ok', status: 200 });
    const loser = 1 - winner;
    requests[loser].finish(await fetch(requests[loser].req)); await resolving[loser];
    expect(c.cloud.repo.root().selection?.other).toEqual(collection('Account'));
    const set = c.kv.set; c.kv.set = () => { throw new Error('quota after select'); };
    requests[winner].finish(kept); await resolving[winner]; c.kv.set = set;
    s.answer.mockImplementation(fetch); c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
    await c.cloud.resolve('other');
    expect(c.cloud.view.status).toBe('ready'); expect(names(s.account!.collection)).toEqual(['Account']);
  });
  it('936 an empty device cancels its own auto-adoption staging on 409', async () => {
    const s = server(); s.setAccount('Old account'); const c = await client(s);
    c.data.set(KEYS.identities, '[]'); c.data.delete(KEYS.stats('p'));
    const fetch = s.answer.getMockImplementation()!; let raced = false;
    s.answer.mockImplementation(async req => {
      if (!raced && req.path.endsWith('/select')) { raced = true; s.setAccount('New account'); }
      return fetch(req);
    });
    await c.cloud.connect(identity);
    expect(c.cloud.repo.root()).not.toHaveProperty('selection');
    await settleTimers(c);
    expect(c.cloud.view.status).toBe('ready'); expect(c.cloud.view.conflict).toBeNull();
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('New account');
  });
  it('936 recovers both saves when the select response is a 409 after local progress', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const fetch = s.answer.getMockImplementation()!;
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>(done => { entered = done; });
    const gate = new Promise<void>(done => { release = done; });
    s.answer.mockImplementation(async req => {
      if (req.path.endsWith('/select')) { entered(); await gate; }
      return fetch(req);
    });
    const resolving = c.cloud.resolve('local'); await waiting;
    expect((await c.cloud.repo.saveStats('p', { ...newProfileStats(), games: 9 })).ok).toBe(true);
    s.setAccount('Concurrent'); release(); await resolving; await settleTimers(c);
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect((await c.cloud.repo.loadStats('p')).games).toBe(9);
  });
  it('936 recovers the original pair before asking about a newer account save', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const set = c.kv.set, fetch = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(async req => {
      const response = await fetch(req);
      if (req.path.endsWith('/select') && response.kind === 'ok') c.kv.set = () => { throw new Error('quota'); };
      return response;
    });
    await c.cloud.resolve('local'); c.kv.set = set; s.answer.mockImplementation(fetch);
    s.setAccount('Newest'); c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    await c.cloud.resolve('other'); await settleTimers(c);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Account']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Newest']);
    expect(names(s.account!.collection)).toEqual(['Newest']);
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('ready');
    expect(names(s.account!.collection)).toEqual(['Account']);
    expect((await c.guest.loadProfiles()).profiles).toEqual([]);
    expect(c.cloud.repo.root()).not.toHaveProperty('selection');
  });
  it.each(['410', 'account deletion'])('1002 %s after keeping the original account save never restores the discarded guest', async loss => {
    const s = server(); s.setCollection(collection('Account', 10));
    const c = await client(s); await c.cloud.connect(identity);
    const set = c.kv.set, fetch = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(async req => {
      const response = await fetch(req);
      if (req.path.endsWith('/select') && response.kind === 'ok') c.kv.set = () => { throw new Error('quota after select'); };
      return response;
    });
    await c.cloud.resolve('local'); c.kv.set = set; s.answer.mockImplementation(fetch);
    s.setAccount('Newest'); c.reboot(); await c.cloud.connect(identity);
    await c.cloud.resolve('other');
    expect(names((await c.cloud.repo.capture()).collection)).toEqual(['Account']);
    if (loss === '410') { s.answer.mockResolvedValueOnce(replyOf(410, {})); await c.cloud.refresh(); }
    else expect(await c.cloud.prepareDeletion()).toBe(true);
    expect(c.cloud.view.status).toBe('disabled');
    c.reboot();
    expect((await c.cloud.repo.loadProfiles()).profiles.map(p => p.name)).toEqual(['Account']);
    expect((await c.cloud.repo.loadStats('p')).games).toBe(10);
    expect(c.cloud.repo.root()).not.toHaveProperty('selection');
  });
  it.each([KEYS.activeProfile, KEYS.stats('p')])('936 partial guest removal at %s reopens the original conflict after reload', async key => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const remove = c.kv.remove;
    c.kv.remove = k => { if (k === key) throw new Error('remove refused'); remove(k); };
    await c.cloud.resolve('other');
    expect(c.cloud.view.status).toBe('conflict');
    expect(c.cloud.view.scope).toBeNull();
    c.kv.remove = remove;
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Local']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Account']);
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('ready');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
    expect((await c.cloud.repo.loadStats('p')).games).toBe(1);
  });
  it('936 recovers guest progress saved after an interrupted removal', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity);
    const remove = c.kv.remove;
    c.kv.remove = () => { throw new Error('remove refused'); };
    await c.cloud.resolve('other'); c.kv.remove = remove;
    expect((await c.cloud.repo.saveStats('p', { ...newProfileStats(), games: 9 })).ok).toBe(true);
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect((await c.cloud.repo.loadStats('p')).games).toBe(9);
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('ready');
    expect((await c.cloud.repo.loadStats('p')).games).toBe(9);
    expect((await c.guest.loadStats('p')).games).toBe(9);
    expect(s.account!.collection.find(d => d.key === 'stats:p')?.body).toMatchObject({ games: 9 });
  });
  it('936 an interrupted signed-in choice survives a refused local sign-out and reconnect', async () => {
    const s = server(), c = await linked(s);
    const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'Changed locally';
    await c.cloud.repo.saveProfiles(profiles.profiles, 'p'); s.setAccount('Remote'); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('conflict');
    const set = c.kv.set, fetch = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(async req => {
      const response = await fetch(req);
      if (req.method === 'PUT' && response.kind === 'ok') c.kv.set = () => { throw new Error('quota'); };
      return response;
    });
    await c.cloud.resolve('local'); c.kv.set = set; s.answer.mockImplementation(fetch);
    await c.cloud.signOut();
    expect(c.cloud.view.status).toBe('conflict');
    c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect(names(c.cloud.view.conflict!.local.collection)).toEqual(['Changed locally']);
    expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Remote']);
    await c.cloud.resolve('other');
    expect(c.cloud.view.status).toBe('ready');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Remote');
  });
  it.each([false, true])('936 a 410 preserves pending local progress (account scope: %s)', async account => {
    const s = server(), c = account ? await linked(s) : await client(s);
    if (!account) { s.setAccount('Remote'); await c.cloud.connect(identity); }
    await c.cloud.repo.loadProfiles(); const local = await c.cloud.repo.capture();
    await c.cloud.repo.stageSelection('a', local, collection('Remote'));
    expect((await c.cloud.repo.saveStats('p', { ...newProfileStats(), games: 9 })).ok).toBe(true);
    s.answer.mockResolvedValueOnce(replyOf(410, {})); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('disabled'); expect(c.cloud.repo.root()).not.toHaveProperty('selection');
    c.reboot(); expect((await c.cloud.repo.loadStats('p')).games).toBe(9);
  });
  it('936 pending account hydration re-enables later writes using the pending generation', async () => {
    const s = server(), c = await linked(s), cloud = c.cloud; await cloud.repo.loadProfiles();
    const local = await cloud.repo.capture(); await cloud.repo.stageSelection('a', local, collection('Remote'));
    expect((await cloud.repo.saveStats('p', { ...newProfileStats(), games: 9 })).ok).toBe(true);
    // A full menu hydration reads the pending collection rather than the older envelope.
    await cloud.repo.loadProfiles(); await cloud.refresh();
    expect((await cloud.repo.saveStats('p', { ...newProfileStats(), games: 10 })).ok).toBe(true);
    // Another tab's pending write must trigger hydration of that same pending generation.
    const other = c.reboot(); await other.repo.loadProfiles();
    expect((await other.repo.saveStats('p', { ...newProfileStats(), games: 11 })).ok).toBe(true);
    await cloud.refresh();
    expect((await cloud.repo.saveStats('p', { ...newProfileStats(), games: 12 })).ok).toBe(true);
    expect((await cloud.repo.loadStats('p')).games).toBe(12);
  });
  it('936 refused pending sign-out keeps the live session able to resolve the conflict', async () => {
    const s = server(); s.setAccount('Remote'); const c = await client(s); await c.cloud.connect(identity);
    const remove = c.kv.remove; c.kv.remove = () => { throw new Error('remove refused'); };
    await c.cloud.resolve('other'); c.kv.remove = remove;
    await c.cloud.refresh(); expect(c.cloud.view.status).toBe('conflict');
    await c.cloud.signOut(); expect(c.cloud.view.status).toBe('conflict');
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('ready'); expect(names(s.account!.collection)).toEqual(['Local']);
  });
  it('unacknowledged or raced hydration keeps saves fenced instead of letting stale application state overwrite the collection', async () => {
    const s = server(); const c = await linked(s); c.onCollectionChanged.mockResolvedValue(false);
    s.setAccount('Remote'); await c.cloud.refresh();
    expect((await c.cloud.repo.saveStats('p', newProfileStats())).ok).toBe(false);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Remote');
  });
  it('a stale account revision never overwrites the server; the fresh pair can be chosen after the conflict', async () => {
    const s = server(); s.setAccount('Before'); const c = await client(s); await c.cloud.connect(identity);
    s.setAccount('Concurrent'); await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('conflict'); expect(c.cloud.view.scope).toBeNull();
    expect(s.account?.collection[0].body).toMatchObject({ name: 'Concurrent' });
    await settleTimers(c); expect(names(c.cloud.view.conflict!.other.collection)).toEqual(['Concurrent']);
    await c.cloud.resolve('other');
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Concurrent');
  });
});

describe('223 adoption preservation', () => {
  it('does not send a destructive selection until local input migration has completed', async () => {
    const s = server(); const c = await client(s); c.data.delete(KEYS.settings);
    await c.cloud.connect(identity);
    expect(s.log.some(x => x.path.endsWith('/select'))).toBe(false);
    expect(c.cloud.view.status).toBe('local-error');
  });
});

describe('223 acknowledgement crash recovery', () => {
  it('keeps a dirty outbox after local acknowledgement failure and recognizes its already-committed collection on retry', async () => {
    const s = server(); const c = await linked(s);
    const local = await c.cloud.repo.loadProfiles(); local.profiles[0].name = 'New name'; await c.cloud.repo.saveProfiles(local.profiles, 'p');
    const original = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
    await c.cloud.refresh(); expect(c.cloud.repo.state()?.dirty).toBe(true);
    expect(s.account?.collection[0].body).toMatchObject({ name: 'New name' });
    c.kv.set = original; const writes = s.log.filter(x => x.method === 'PUT').length;
    await c.cloud.refresh(); expect(c.cloud.repo.state()?.dirty).toBe(false);
    expect(s.log.filter(x => x.method === 'PUT')).toHaveLength(writes);
  });
});

describe('223 persistent cloud disable and explicit reactivation', () => {
  it('durably disables before deletion, remains playable, and never sends the account copy as guest after reload', async () => {
    const s = server(); const c = await linked(s); const before = s.log.length;
    expect(await c.cloud.prepareDeletion()).toBe(true);
    expect(c.cloud.view.status).toBe('disabled');
    expect((await c.cloud.repo.saveStats('p', { ...newProfileStats(), games: 10 })).ok).toBe(true);
    await c.cloud.refresh(); await c.cloud.start(); expect(s.log.length).toBe(before);
    c.reboot(); await c.cloud.connect(identity); await c.cloud.start();
    expect(c.cloud.view.status).toBe('disabled'); expect((await c.cloud.repo.loadStats('p')).games).toBe(10);
    expect(s.log.length).toBe(before); expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it('only an explicit reconnect with a fresh device clears the persistent disable marker; a differing save asks first', async () => {
    const s = server(); const c = await linked(s); await c.cloud.prepareDeletion();
    s.setAccount('Elsewhere');
    await c.cloud.reactivate();
    expect([...s.log].reverse().find(x => x.path === '/devices')).toMatchObject({ device: null });
    expect(c.cloud.repo.root().disabled).toBe(true); expect(c.cloud.view.status).toBe('conflict');
    await c.cloud.resolve('local');
    expect(c.cloud.repo.root().disabled).toBe(false);
    expect(c.cloud.repo.state()?.deviceToken).not.toBe('device'); expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it('another tab observing the marker stops existing account requests but retains its local repository', async () => {
    const s = server(); const c = await linked(s); const first = c.cloud; const second = c.reboot(); await second.connect(identity);
    await first.prepareDeletion(); const count = s.log.length;
    await second.refresh(); expect(s.log.length).toBe(count); expect(second.view.status).toBe('disabled');
    expect((await second.repo.loadProfiles()).profiles[0].name).toBe('Local');
  });
  it('a typed410 from an account operation persists disable across reboot without resetting bearer or creating a new device', async () => {
    const s = server(); const c = await linked(s); s.answer.mockResolvedValueOnce(replyOf(410, { error: 'cloud-deleted' }));
    await c.cloud.refresh(); expect(c.cloud.repo.root().disabled).toBe(true);
    const count = s.log.length; c.reboot(); await c.cloud.connect(identity); await c.cloud.refresh(); await c.cloud.start();
    expect(s.log.length).toBe(count); expect(c.cloud.repo.state()?.deviceToken).toBe('device');
    expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it('storage failure prevents a deletion fence from claiming durability, and still pauses the current tab network', async () => {
    const s = server(); const c = await linked(s); const original = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
    expect(await c.cloud.prepareDeletion()).toBe(false); expect(c.cloud.view.status).toBe('local-error');
    const count = s.log.length; await c.cloud.start(); expect(s.log.length).toBe(count);
    c.kv.set = original;
  });
});

describe('223 disabled account identity discovery', () => {
  it('probes an unaware retained bearer once, then omits it after the durable marker including a fresh-login restart', async () => {
    const s = server(); const c = await linked(s);
    expect(c.cloud.deviceSecret()).toBe('device');
    await c.cloud.prepareDeletion(); expect(c.cloud.deviceSecret()).toBeNull();
    c.reboot(); expect(c.cloud.deviceSecret()).toBeNull();
    await c.cloud.connect({ accountId: 'new-identity', csrfToken: 'new-session' });
    const count = s.log.length; await c.cloud.start();
    expect(c.cloud.view.status).toBe('disabled'); expect(s.log.length).toBe(count);
    expect(c.cloud.repo.root().accounts.a.deviceToken).toBe('device');
  });
});

describe('223 stale revocation responses', () => {
  it('1134 a 410 disables only where the request left, judged under the lock: another tab moving on first wins', async () => {
    const s = server(), c = await linked(s); c.pause.mockClear();
    let release!: () => void;
    s.answer.mockImplementationOnce(async () => {
      // Another tab takes the storage lock while the deletion answer is on its way, then moves the device on.
      void c.exclusive(() => new Promise<void>(done => { release = done; }));
      return replyOf(410, { error: 'cloud-deleted' });
    });
    const refresh = c.cloud.refresh();
    await vi.waitFor(() => expect(release).toBeDefined());
    const root = JSON.parse(c.data.get(ACCOUNT_STORE_KEY)!) as { epoch: number };
    c.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...root, epoch: root.epoch + 1 }));
    release(); await refresh;
    expect(c.cloud.repo.root().disabled).toBe(false);
    expect(c.pause).not.toHaveBeenCalled();
  });
  it('a delayed410 from an old scope cannot disable a newly selected account or supply its discovery bearer', async () => {
    const s = server(); const c = await linked(s);
    let resolve!: (response: AccountReply) => void;
    s.answer.mockImplementationOnce(() => new Promise<AccountReply>(done => { resolve = done; }));
    const old = c.cloud.refresh(); const capture = await c.cloud.repo.capture();
    await c.cloud.repo.activate({ accountId: 'b', collection: capture.collection, revision: 1, deviceToken: 'fresh-b-device', capture, transferPreferences: false });
    resolve(replyOf(410, { error: 'cloud-deleted' })); await old;
    expect(c.cloud.repo.root().disabled).toBe(false);
    expect(c.cloud.deviceSecret()).toBe('fresh-b-device');
  });
});


it('2785 an identity change during a device request starts the save read of the new session', async () => {
  const s = server(), c = await linked(s), answer = s.answer.getMockImplementation()!;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  s.answer.mockImplementation(async req => { if (req.path === '/devices') await held; return answer(req); });
  const device = c.cloud.newDevice();
  await c.cloud.connect({ accountId: 'a', csrfToken: 'new-csrf' });
  c.timers.length = 0; c.delays.length = 0;
  const before = s.log.length;
  release(); await device;
  expect(c.delays).toEqual([0]);
  await settleTimers(c);
  expect(s.log.slice(before).map(x => x.path)).toEqual(['/devices', expect.stringContaining('/saves')]);
  expect(c.cloud.view.status).toBe('ready');
});

describe('request deadline state boundary', () => {
  it('a device request that hits the deadline cannot bind a new secret', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.connect({ accountId: 'b', csrfToken: 'new-csrf' });
    // The adapter owns the deadline: a late body never reaches the cloud, the request settles as status 0.
    s.answer.mockResolvedValueOnce(replyOf(0));
    await c.cloud.newDevice();
    expect(s.answer.mock.calls.at(-1)?.[0]).toMatchObject({ path: '/devices', auth: { session: 'required', device: 'none' }, device: null });
    expect(c.cloud.view.status).toBe('error');
    const count = s.log.length;
    await c.cloud.refresh();
    expect(s.log.length).toBe(count);
    expect(c.cloud.repo.root().accounts.a.deviceToken).toBe('device');
    expect(c.kv.get(KEYS.syncToken)).toBe('device');
  });
  it.each([[403, 'device-bound'], [409, 'pending'], [429, 'rate-limited'], [400, 'error'], [426, 'error'], [404, 'error'], [500, 'error']] as const)('preserves save HTTP %s as %s', async (code, status) => {
    const s = server(); const c = await linked(s);
    s.answer.mockResolvedValueOnce(replyOf(code, {}));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe(status);
    expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
  });
  it.each(['origin', 'csrf'])('shows a save 403 %s as a failed sync, not as device-bound', async (error) => {
    const s = server(); const c = await linked(s);
    s.answer.mockResolvedValueOnce(replyOf(403, { error }));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('error');
  });
  it('idles at a slow poll, honors 429 Retry-After, backs off on errors and still syncs local changes promptly', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.refresh();
    expect(c.delays.at(-1)).toBeGreaterThanOrEqual(10_000);
    s.answer.mockResolvedValueOnce(replyOf(429, {}, 60_000));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('rate-limited');
    expect(c.delays.at(-1)).toBeGreaterThanOrEqual(59_000);
    const n = c.delays.length;
    const p = await c.cloud.repo.loadProfiles(); p.profiles[0].name = 'During backoff'; await c.cloud.repo.saveProfiles(p.profiles, 'p');
    expect(c.delays.slice(n).every(ms => ms >= 59_000)).toBe(true);
    s.answer.mockResolvedValueOnce(replyOf(500, {})); const e1 = (await c.cloud.refresh(), c.delays.at(-1)!);
    s.answer.mockResolvedValueOnce(replyOf(500, {})); await c.cloud.refresh();
    expect(c.delays.at(-1)!).toBeGreaterThan(e1);
  });
  it('a local write replaces a pending idle timer with a prompt one', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.refresh();
    expect(c.delays.at(-1)!).toBeGreaterThanOrEqual(10_000);
    const p = await c.cloud.repo.loadProfiles(); p.profiles[0].name = 'Prompt'; await c.cloud.repo.saveProfiles(p.profiles, 'p');
    expect(c.delays.at(-1)!).toBeLessThanOrEqual(300);
    const before = s.log.length; c.timers.at(-1)!(); await vi.waitFor(() => expect(s.log.slice(before).some(l => l.method === 'PUT')).toBe(true));
  });
  it('817 idle polls send only the known revisions and keep the last collections while the server answers unchanged', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s); await c.cloud.connect(identity); await c.cloud.resolve('other');
    c.reboot(); await c.cloud.connect(identity);
    const paths = () => s.log.map(l => l.path).filter(p => p.startsWith('/v4/account/saves') && !p.includes('/select'));
    expect(paths()[0]).toBe('/v4/account/saves'); // the first read is the full one
    const before = s.log.length;
    await c.cloud.refresh(); await c.cloud.refresh();
    expect(s.log.slice(before).map(l => l.path)).toEqual(Array(2).fill('/v4/account/saves/poll?account=2&device=2&linked=1'));
    expect(c.cloud.view.status).toBe('ready');
    expect(c.cloud.view.conflict).toBeNull();
  });
  it('817 a change on another device arrives through the poll as a full read', async () => {
    const s = server(); const a = await linked(s); const b = await client(s, 'Second device', 'other');
    await b.cloud.connect(identity); await b.cloud.resolve('other'); b.reboot(); await b.cloud.connect(identity);
    await a.cloud.refresh(); // a holds the current revisions
    const profiles = await b.cloud.repo.loadProfiles(); profiles.profiles[0].name = 'From B'; await b.cloud.repo.saveProfiles(profiles.profiles, 'p');
    await b.cloud.refresh();
    const before = s.log.length; await a.cloud.refresh();
    expect(s.log.slice(before).map(l => l.path)).toEqual([expect.stringContaining('/saves/poll?account=')]);
    expect((await a.cloud.repo.loadProfiles()).profiles[0].name).toBe('From B');
    await a.cloud.refresh();
    expect(s.log.at(-1)!.path).toContain('/saves/poll?account=3');
  });
  it('817 a hidden tab with nothing to push stops the idle poll, a visible tab continues, and resume polls at once', async () => {
    const s = server(); const c = await linked(s);
    c.setHidden(true);
    const n = c.delays.length;
    await c.cloud.refresh();
    expect(c.delays.slice(n)).toEqual([]); // no idle timer was armed
    c.cloud.resume(); expect(c.delays.at(-1)).toBe(0); // visible again: one poll right away
    c.setHidden(false);
    const before = s.log.length; c.timers.at(-1)!(); await vi.waitFor(() => expect(s.log.length).toBeGreaterThan(before));
    await vi.waitFor(() => expect(c.delays.at(-1)!).toBeGreaterThanOrEqual(10_000)); // and the idle poll is back
    const m = c.delays.length; c.cloud.resume(); expect(c.delays.length).toBe(m); // not paused: resume adds nothing
  });
  it('817 a hidden tab still pushes a pending local change', async () => {
    const s = server(); const c = await linked(s);
    await c.cloud.refresh(); c.setHidden(true);
    const p = await c.cloud.repo.loadProfiles(); p.profiles[0].name = 'Hidden edit'; await c.cloud.repo.saveProfiles(p.profiles, 'p');
    expect(c.delays.at(-1)!).toBeLessThanOrEqual(300);
    const before = s.log.length; c.timers.at(-1)!(); await vi.waitFor(() => expect(s.log.slice(before).some(l => l.method === 'PUT')).toBe(true));
  });
  it('a 410 arriving after the deadline cannot disable the retained account', async () => {
    const s = server(); const c = await linked(s);
    // The adapter owns the deadline: the late 410 is dropped there, the cloud sees status 0.
    s.answer.mockResolvedValueOnce(replyOf(0));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('error');
    expect(c.cloud.repo.root().disabled).toBe(false);
    expect(c.cloud.deviceSecret()).toBe('device');
  });
});

it('preserves disabled local copies on sign-out and leaves guest writes available on a fresh device', async () => {
  const s = server(); const c = await linked(s); await c.cloud.prepareDeletion();
  await c.cloud.signOut();
  expect(c.cloud.view.status).toBe('disabled');
  expect((await c.cloud.repo.loadProfiles()).profiles[0].name).toBe('Local');
  const fresh = await client(server()); await fresh.cloud.signOut();
  expect(fresh.pause).not.toHaveBeenCalled();
  expect((await fresh.cloud.repo.saveStats('p', { ...newProfileStats(), games: 7 })).ok).toBe(true);
});
it('fences writes when the atomic sign-out commit fails and allows a later retry', async () => {
  const c = await linked(server()); const before = c.kv.get('bv.accounts.v1');
  const set = c.kv.set; c.kv.set = () => { throw new Error('quota'); };
  await c.cloud.signOut();
  expect(c.cloud.view.status).toBe('local-error');
  expect(c.kv.get('bv.accounts.v1')).toBe(before);
  expect((await c.cloud.repo.saveStats('p', newProfileStats())).ok).toBe(false);
  c.kv.set = set; await c.cloud.signOut();
  expect(c.cloud.view.scope).toBeNull(); expect(c.cloud.repo.root().accounts).toEqual({});
});

describe('848 a tab without a session follows a scope change made by another tab', () => {
  async function staleGuestTab() {
    const s = server(); const c = await client(s);
    const guestTab = c.cloud; expect(guestTab.repo.scope).toBeNull();
    const signedInTab = c.reboot(); await signedInTab.connect(identity);
    expect(signedInTab.repo.scope).toBe('a');
    c.onCollectionChanged.mockClear(); c.timers.length = 0;
    return { c, guestTab };
  }
  it('in the menu it reloads at once and refuses saves until then', async () => {
    const { c, guestTab } = await staleGuestTab();
    for (const fn of c.foreign) fn();
    await vi.waitFor(() => expect(c.onCollectionChanged).toHaveBeenCalledWith('scope'));
    expect(guestTab.repo.scope).toBe('a');
    expect(guestTab.view.status).toBe('paused');
  });
  it('in a match it does not reload, keeps refusing saves, and reloads once back in the menu', async () => {
    const { c, guestTab } = await staleGuestTab();
    c.setIdle(false);
    for (const fn of c.foreign) fn();
    await Promise.resolve(); await Promise.resolve();
    expect(c.onCollectionChanged).not.toHaveBeenCalled();
    const accountBefore = JSON.stringify(c.cloud.repo.root().accounts);
    expect((await guestTab.repo.saveProfiles((await guestTab.repo.loadProfiles()).profiles, 'p')).ok).toBe(false);
    expect(JSON.stringify(c.cloud.repo.root().accounts)).toBe(accountBefore);
    // Still in the match at the next poll: still no reload, and exactly one poll is pending.
    expect(c.timers).toHaveLength(1);
    c.timers.shift()!(); await Promise.resolve();
    expect(c.onCollectionChanged).not.toHaveBeenCalled();
    expect(c.timers).toHaveLength(1);
    c.setIdle(true); c.timers.shift()!();
    await vi.waitFor(() => expect(c.onCollectionChanged).toHaveBeenCalledWith('scope'));
  });
  it('ignores an account store write that did not change the scope', async () => {
    const c = await client(server()); c.onCollectionChanged.mockClear();
    for (const fn of c.foreign) fn();
    await Promise.resolve();
    expect(c.onCollectionChanged).not.toHaveBeenCalled();
  });
});

describe('guest import note from save replies (#1347)', () => {
  /** Adds `economy` to every successful save reply of the fake server, as plan T2 of #1347 will. */
  const withEconomy = (s: ReturnType<typeof server>, economy: () => 'live' | 'shadow' | undefined) => {
    const inner = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(async req => {
      const res = await inner(req);
      const e = economy();
      if (res.kind !== 'ok' || res.status !== 200 || !req.path.includes('/account/saves') || e === undefined) return res;
      return replyOf(200, { ...(res.body as object), economy: e });
    });
  };
  it('a conflict read that says live sets the note before the popup opens; a select reply keeps it', async () => {
    const s = server(); s.setAccount('Account'); const c = await client(s);
    withEconomy(s, () => 'live');
    expect(c.cloud.guestImportNote()).toBe(false);
    await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect(c.cloud.guestImportNote()).toBe(true);
    await c.cloud.resolve('local');
    expect(c.cloud.view.status).toBe('ready');
    expect(c.cloud.guestImportNote()).toBe(true);
  });
  it.each([['shadow', 'shadow'], ['no field', undefined]] as const)('a conflict read with %s leaves no note', async (_label, economy) => {
    const s = server(); s.setAccount('Account'); const c = await client(s);
    withEconomy(s, () => economy);
    await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('conflict');
    expect(c.cloud.guestImportNote()).toBe(false);
  });
  it('a later reply without live and a sign-out clear the note', async () => {
    let economy: 'live' | 'shadow' | undefined = 'live';
    const s = server(); s.setAccount('Account'); const c = await client(s);
    withEconomy(s, () => economy);
    await c.cloud.connect(identity);
    expect(c.cloud.guestImportNote()).toBe(true);
    economy = 'shadow'; s.setAccount('Account 2'); await c.cloud.refresh();
    expect(c.cloud.guestImportNote()).toBe(false);
    economy = 'live'; s.setAccount('Account 3'); await c.cloud.refresh();
    expect(c.cloud.guestImportNote()).toBe(true);
    await c.cloud.signOut();
    expect(c.cloud.guestImportNote()).toBe(false);
  });
  it('a write reply sets or clears the note; an unchanged poll keeps it', async () => {
    let economy: 'live' | 'shadow' | undefined = 'live';
    const s = server(); const c = await client(s);
    withEconomy(s, () => economy);
    await c.cloud.connect(identity); c.reboot(); await c.cloud.connect(identity);
    expect(c.cloud.view.status).toBe('ready');
    expect(c.cloud.guestImportNote()).toBe(true);
    economy = undefined; const before = s.log.length; await c.cloud.refresh();
    expect(s.log.slice(before).map(l => l.path)).toEqual([expect.stringContaining('/saves/poll?')]);
    expect(c.cloud.guestImportNote()).toBe(true);
    const write = async (name: string) => {
      const profiles = await c.cloud.repo.loadProfiles(); profiles.profiles[0].name = name;
      await c.cloud.repo.saveProfiles(profiles.profiles, 'p'); await c.cloud.refresh();
      expect(s.log.at(-1)?.method).toBe('PUT');
    };
    economy = 'shadow'; await write('Shadow write');
    expect(c.cloud.guestImportNote()).toBe(false);
    economy = 'live'; await write('Live write');
    expect(c.cloud.guestImportNote()).toBe(true);
  });
});

describe('1533 fence: the client takes the server\'s protected fields from each write reply (#1347 T9)', () => {
  type Server = ReturnType<typeof server>;
  type Client = Awaited<ReturnType<typeof client>>;
  /** The server's view of profile `p`: the stored items and XP, other gold, as the ledger books it. */
  const viewOf = (s: Server, patch: Partial<ProfileView> = {}) => {
    const docs = new Map(s.account!.collection.map(d => [d.key, d.body as Record<string, unknown>]));
    const view: ProfileView = { gold: 120, xp: docs.get('stats:p')!.xp as number, inventory: docs.get('profile:p')!.inventory as string[], goldEarned: 120, rewardStreak: 0, rewardLevel: 1, achClaims: {}, careerStep: 0, ...patch };
    return () => view;
  };
  /** The player finishes a game: the stats change, with the client's own gold. `st`: the stats the app holds in memory. */
  async function play(c: Client, st?: ProfileStats): Promise<ProfileStats> {
    const stats = st ?? await c.cloud.repo.loadStats('p');
    stats.games++; stats.gold += 50; stats.goldEarned = (stats.goldEarned ?? 0) + 50;
    expect((await c.cloud.repo.saveStats('p', stats)).ok).toBe(true);
    return stats;
  }
  const writes = (s: Server, from: number) => s.log.slice(from).filter(l => l.method === 'PUT').length;
  /** A second device on the same account, holding the account save. */
  async function second(s: Server) { const b = await client(s, 'Second device', 'other'); await b.cloud.connect(identity); await b.cloud.resolve('other'); b.reboot(); await b.cloud.connect(identity); return b; }

  it('fence: two passes after a fenced write send one write and leave one revision', async () => {
    const s = server(); const c = await linked(s); s.live(viewOf(s));
    await play(c);
    const revision = s.account!.revision, from = s.log.length;
    await c.cloud.refresh(); await c.cloud.refresh();
    const sent = writes(s, from);
    expect(sent, `expected 1 write, received ${sent}`).toBe(1);
    expect(s.account!.revision).toBe(revision + 1);
    expect(c.cloud.repo.state()?.dirty).toBe(false);
    expect(c.cloud.view.status).toBe('ready');
    expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold: 120, goldEarned: 120, games: 2 });
  });
  it('fence: a second device that polls after the first device\'s pass adopts the save instead of a conflict', async () => {
    const s = server(); const a = await linked(s); const b = await second(s);
    s.live(viewOf(s));
    await play(b); await b.cloud.refresh();
    await a.cloud.refresh(); expect(a.cloud.view.status).toBe('ready');
    await play(a); await a.cloud.refresh();
    b.onCollectionChanged.mockClear();
    await b.cloud.refresh();
    expect(b.cloud.view.conflict, 'expected adopt-account, received a conflict').toBeNull();
    expect(b.cloud.view.status).toBe('ready');
    expect(b.onCollectionChanged).toHaveBeenCalledWith('incoming');
    expect(b.cloud.repo.state()?.collection).toEqual(s.account!.collection);
    const from = s.log.length; await a.cloud.refresh(); await b.cloud.refresh();
    expect(writes(s, from)).toBe(0);
  });
  it('fence: a game saved from the stats in memory after the fenced pass is no stale result of another tab', async () => {
    const s = server(); const c = await linked(s); s.live(viewOf(s));
    const memory = await play(c); await c.cloud.refresh();
    await play(c, memory);
    expect(c.cloud.repo.state()?.conflicts, 'expected no parked tab result').toEqual([]);
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('ready'); expect(c.cloud.view.conflict).toBeNull();
    expect(c.cloud.repo.state()?.dirty).toBe(false);
    expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold: 120, games: 3 });
  });
  it('fence: a milestone item the client sent stays after the reply when the server keeps it up to its level (contract of #1529)', async () => {
    const s = server(); const c = await linked(s);
    const xp = thresholdFor(5);
    const st = await c.cloud.repo.loadStats('p'); st.xp = xp; expect((await c.cloud.repo.saveStats('p', st)).ok).toBe(true);
    await c.cloud.refresh();
    s.live(viewOf(s, { xp }));
    const { profiles, activeId } = await c.cloud.repo.loadProfiles();
    profiles[0]!.inventory.push(MILESTONE_ITEMS[5]!); expect((await c.cloud.repo.saveProfiles(profiles, activeId)).ok).toBe(true);
    // The server half of #1529 (not on main yet): a sent milestone item at or below the server level is kept.
    const base = viewOf(s, { xp })();
    s.live(() => ({ ...base, inventory: [...base.inventory, MILESTONE_ITEMS[5]!] }));
    await c.cloud.refresh(); await c.cloud.refresh();
    expect((await c.cloud.repo.loadProfiles()).profiles[0]!.inventory).toContain(MILESTONE_ITEMS[5]);
    expect(c.cloud.repo.state()?.dirty).toBe(false);
  });
  it('fence: a reply without `economy: live` is not taken over', async () => {
    const s = server(); const c = await linked(s); s.live(viewOf(s));
    const inner = s.answer.getMockImplementation()!;
    s.answer.mockImplementation(async req => {
      const res = await inner(req); if (res.kind !== 'ok' || res.status !== 200) return res;
      const { economy: _drop, ...rest } = res.body as Record<string, unknown>; return replyOf(200, rest);
    });
    const own = (await play(c)).gold; await c.cloud.refresh();
    expect(c.cloud.repo.state()?.dirty).toBe(true);
    expect(await c.cloud.repo.loadStats('p')).toMatchObject({ gold: own, games: 2 });
  });
});

describe('#2888: the shown save state follows the outbox', () => {
  const rename = async (c: Awaited<ReturnType<typeof client>>, name: string) => {
    const { profiles } = await c.cloud.repo.loadProfiles(); profiles[0].name = name;
    expect((await c.cloud.repo.saveProfiles(profiles, 'p')).ok).toBe(true);
  };
  it('a local write is on its way until the push answers, and redraws at once', async () => {
    const s = server(), c = await linked(s);
    c.changed.mockClear();
    await rename(c, 'Renamed');
    expect(c.cloud.view.status).toBe('pending');
    expect(c.changed).toHaveBeenCalledOnce();
    await rename(c, 'Renamed again');
    expect(c.changed).toHaveBeenCalledOnce();
    await settleTimers(c);
    expect(c.cloud.view.status).toBe('ready');
    expect(names(s.account!.collection)).toEqual(['Renamed again']);
  });
  it('a write that changes nothing keeps the check, without a redraw', async () => {
    const c = await linked(server());
    c.changed.mockClear();
    await rename(c, 'Local');
    expect(c.cloud.view.status).toBe('ready');
    expect(c.changed).not.toHaveBeenCalled();
  });
});

describe('#2888: the browser is online again', () => {
  const requests = (s: ReturnType<typeof server>) => s.answer.mock.calls.length;
  it('ends the wait after failed polls with one refresh at once', async () => {
    const s = server(), c = await linked(s);
    s.offline(true);
    await c.cloud.refresh(); await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('error');
    s.offline(false); c.timers.splice(0);
    const before = requests(s);
    c.cloud.online();
    expect(c.cloud.view.status).not.toBe('error');
    await vi.waitFor(() => expect(c.cloud.view.busy).toBe(false));
    expect(c.cloud.view.status).toBe('ready');
    expect(requests(s)).toBe(before + 1);
    c.cloud.online();
    expect(requests(s)).toBe(before + 1);
  });
  it('a poll that was under way and fails after the event is repeated at once', async () => {
    const s = server(), c = await linked(s);
    let drop: (r: AccountReply) => void = () => {};
    s.answer.mockImplementationOnce(() => new Promise<AccountReply>(resolve => { drop = resolve; }));
    const poll = c.cloud.refresh();
    await vi.waitFor(() => expect(s.answer).toHaveBeenCalled());
    c.cloud.online();
    drop(replyOf(0)); await poll;
    await vi.waitFor(() => expect(c.cloud.view.busy).toBe(false));
    expect(c.cloud.view.status).toBe('ready');
  });
  it('keeps the wait the server asked for, also after a later network failure', async () => {
    const s = server(), c = await linked(s);
    s.answer.mockImplementationOnce(() => Promise.resolve(replyOf(429, {}, 90_000)));
    await c.cloud.refresh();
    expect(c.cloud.view.status).toBe('rate-limited');
    const before = requests(s);
    c.cloud.online();
    expect(c.cloud.view).toMatchObject({ status: 'rate-limited', busy: false });
    expect(requests(s)).toBe(before);
    s.offline(true); await c.cloud.refresh(); s.offline(false);
    const after = requests(s);
    c.cloud.online();
    expect(requests(s)).toBe(after);
    // The live timer is the last one armed.
    expect(c.delays.at(-1)).toBeGreaterThan(80_000);
  });
});
