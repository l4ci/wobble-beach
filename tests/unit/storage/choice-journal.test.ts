import { describe, expect, it, vi } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import { AccountRepository } from '../../../src/storage/account-repository';
import { ChoiceJournal } from '../../../src/storage/choice-journal';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import type { SaveRepository } from '../../../src/storage/repository';
import { SyncingRepository } from '../../../src/storage/syncing-repository';

type Kind = 'local' | 'guest' | 'account';
const CAPS = { hasFine: true, hasCoarse: false, hasTilt: false };
const profile = (id: string): Profile => ({ id, name: id, color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'wasd', skin: { id: 'plain', parts: [] }, inventory: ['bumps', 'ball:logo', 'plain'] });

/** One browser: pages share the storage and one FIFO lock, and a page that goes away loses its waiting requests (as with Web Locks). */
function browser() {
  const data = new Map<string, string>();
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); }, keys: () => [...data.keys()] };
  let queue: { page: number; run: () => Promise<void> }[] = [], busy = false, pages = 0;
  const gone = new Set<number>();
  const pump = (): void => {
    const next = busy ? undefined : queue.shift();
    if (next) { busy = true; void next.run().finally(() => { busy = false; pump(); }); }
  };
  const request = <T>(page: number, fn: () => Promise<T>): Promise<T> => new Promise<T>((resolve, reject) => {
    if (gone.has(page)) return;
    queue.push({ page, run: () => fn().then(resolve, reject) }); pump();
  });
  /** Another tab holds the lock until `release`. */
  const hold = (): (() => void) => {
    let release!: () => void;
    const until = new Promise<void>(r => { release = r; });
    void request(-1, () => until); return release;
  };
  function open(kind: Kind) {
    const page = ++pages, exclusive = <T>(fn: () => Promise<T>): Promise<T> => request(page, fn), genId = () => 'new';
    const local = new KvRepository(kv, genId, kind === 'local' ? exclusive : undefined);
    const offline = { push: () => Promise.reject(new Error('offline')), pull: () => Promise.reject(new Error('offline')) };
    const guest = kind === 'local' ? local : new SyncingRepository(local, kv, offline, { exclusive, clock: () => 1, schedule() {} });
    const account = kind === 'local' ? null : new AccountRepository({ guest, kv, exclusive, genId, onWrite() {} });
    const repo: SaveRepository = new ChoiceJournal(account ?? guest, { kv, scope: () => account?.scope ?? null, pageId: `page${page}` });
    return { repo, account, close: () => { gone.add(page); queue = queue.filter(q => q.page !== page); } };
  }
  /** The reads of a page start, in the order of `bootSteps`. */
  async function boot(kind: Kind) {
    const page = open(kind);
    await page.repo.initializeInputs(CAPS);
    const [settings, save] = await Promise.all([page.repo.loadSettings(), page.repo.loadProfiles()]);
    return { ...page, ...save, choices: settings?.inputPreferences.choices };
  }
  async function seeded(kind: Kind) {
    const page = await boot(kind);
    await page.repo.saveProfiles([profile('p'), profile('q'), profile('r')], 'p');
    if (kind === 'account') {
      const a = page.account!, capture = await a.capture();
      expect(await a.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 't', capture, transferPreferences: true })).toBe(true);
    }
    page.close();
  }
  const records = () => [...data.keys()].filter(k => k.startsWith('bv.choice.'));
  return { kv, data, hold, boot, seeded, records };
}
const tasks = () => new Promise<void>(r => { setTimeout(r, 0); });

describe.each<Kind>(['local', 'guest', 'account'])('a choice whose write waits for the storage lock (%s)', kind => {
  it('keeps a profile switch when the page reloads before the write', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), release = b.hold();
    void page.repo.saveProfiles(page.profiles, 'q'); page.close();
    const next = b.boot(kind); await tasks(); release();
    expect((await next).activeId).toBe('q');
    expect(b.records()).toEqual([]);
    expect((await b.boot(kind)).activeId).toBe('q');
  });

  it('keeps an input choice when the page reloads before the write', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), release = b.hold();
    void page.repo.setInputSelection('p', ['arrows']); void page.repo.setInputSelection('q', ['wasd']); page.close();
    const next = b.boot(kind); await tasks(); release();
    expect((await next).choices).toMatchObject({ 'profile:p': ['arrows'], 'profile:q': ['wasd'] });
    expect(b.records()).toEqual([]);
  });

  it('does not overwrite a profile another tab saved meanwhile', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), other = await b.boot(kind), release = b.hold();
    other.profiles[0]!.name = 'Renamed';
    const renamed = other.repo.saveProfiles(other.profiles, 'p');
    void page.repo.saveProfiles(page.profiles, 'q'); page.close();
    release(); expect(await renamed).toEqual({ ok: true });
    const next = await b.boot(kind);
    expect(next.activeId).toBe('q');
    expect(next.profiles.map(p => p.name)).toEqual(['Renamed', 'q', 'r']);
  });

  it('never undoes a newer choice of another tab', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), other = await b.boot(kind), release = b.hold();
    void page.repo.saveProfiles(page.profiles, 'q'); void page.repo.setInputSelection('p', ['arrows']); page.close();
    const newer = [other.repo.saveProfiles(other.profiles, 'r'), other.repo.setInputSelection('p', ['wasd'])];
    const next = b.boot(kind); await tasks(); release(); await Promise.all(newer);
    for (const at of [await next, await b.boot(kind)]) {
      expect(at.activeId).toBe('r');
      expect(at.choices).toMatchObject({ 'profile:p': ['wasd'] });
    }
  });

  it('leaves the pending choice alone when an older write of another tab lands', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), other = await b.boot(kind), release = b.hold();
    const older = other.repo.saveProfiles(other.profiles, 'q');
    void page.repo.saveProfiles(page.profiles, 'r'); page.close();
    release(); await older;
    expect((await b.boot(kind)).activeId).toBe('r');
  });

  it('is superseded by a later save of another tab, as without the reload', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), other = await b.boot(kind), release = b.hold();
    void page.repo.saveProfiles(page.profiles, 'q'); page.close();
    const later = other.repo.saveProfiles(other.profiles, 'p');
    release(); await later;
    expect(b.records()).toEqual([]);
    expect((await b.boot(kind)).activeId).toBe('p');
  });

  it('records no switch when the active profile is deleted', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), release = b.hold();
    void page.repo.saveProfiles(page.profiles.filter(p => p.id !== 'p'), 'q'); page.close();
    expect(b.records()).toEqual([]);
    release();
    const next = await b.boot(kind);
    expect(next.profiles.map(p => p.id)).toEqual(['p', 'q', 'r']);
    expect(next.activeId).toBe('p');
  });

  it('keeps a rename that another tab requests while a start applies the choice', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), other = await b.boot(kind); let release = b.hold();
    void page.repo.saveProfiles(page.profiles, 'q'); page.close(); release();
    // The rename is requested at the first read of the profile list by the start that applies the record.
    const get = b.kv.get; let asked = false, renamed: Promise<unknown> | undefined;
    release = b.hold(); const next = b.boot(kind); await tasks();
    b.kv.get = key => {
      if (key === 'bv.choice.active' && !asked) {
        asked = true;   // first: the save below reads the same key
        other.profiles[0]!.name = 'Renamed'; renamed = other.repo.saveProfiles(other.profiles, 'q');
      }
      return get(key);
    };
    release(); await next; await renamed;
    expect(renamed).toBeDefined();
    expect((await b.boot(kind)).profiles.map(p => p.name)).toEqual(['Renamed', 'q', 'r']);
  });

  it('drops a choice for a profile that is gone', async () => {
    const b = browser(); await b.seeded(kind);
    const page = await b.boot(kind), other = await b.boot(kind), release = b.hold();
    const removed = other.repo.saveProfiles(other.profiles.filter(p => p.id !== 'q'), 'p');
    void page.repo.saveProfiles(page.profiles, 'q'); void page.repo.setInputSelection('q', ['arrows']); page.close();
    release(); await removed;
    const next = await b.boot(kind);
    expect(next.activeId).toBe('p');
    expect(next.choices).not.toHaveProperty('profile:q');
    expect(b.records()).toEqual([]);
  });
});

const accept = async () => ({ ok: true }) as const, refuse = async () => ({ ok: false, reason: 'local' }) as const;
const stub = { saveProfiles: accept, setInputSelection: accept, deleteInputSelection: accept } as unknown as SaveRepository;

it('hands statistics to the wrapped repository', async () => {
  const saveStats = vi.fn(accept), stats = newProfileStats();
  const repo = new ChoiceJournal({ ...stub, saveStats }, { kv: browser().kv, scope: () => null, pageId: 'x' });
  expect(await repo.saveStats('p', stats)).toEqual({ ok: true });
  expect(saveStats).toHaveBeenCalledExactlyOnceWith('p', stats);
});

describe('the record of a choice', () => {
  it('is written in the same task and gone once the save landed', async () => {
    const b = browser(); await b.seeded('guest');
    const page = await b.boot('guest'), saved = page.repo.saveProfiles(page.profiles, 'q');
    expect(b.records()).toHaveLength(1);
    await saved;
    expect(b.records()).toEqual([]);
  });

  it('is not written by a save that keeps the active profile', async () => {
    const b = browser(); await b.seeded('guest');
    const page = await b.boot('guest'), saved = page.repo.saveProfiles(page.profiles, 'p');
    expect(b.records()).toEqual([]);
    await saved;
  });

  it('of one account never reaches the guest or another account', async () => {
    const b = browser(); await b.seeded('guest');
    const guest = await b.boot('guest'); b.hold();
    void guest.repo.saveProfiles(guest.profiles, 'q'); guest.close();
    const c = browser(); await c.seeded('account');
    for (const key of b.records()) c.kv.set(key, b.kv.get(key)!);
    expect((await c.boot('account')).activeId).toBe('p');
    expect(c.records()).toEqual([]);
  });

  it('stays when the save fails', async () => {
    const b = browser(), repo = new ChoiceJournal({ ...stub, saveProfiles: refuse, setInputSelection: refuse }, { kv: b.kv, scope: () => null, pageId: 'x' });
    expect(await repo.saveProfiles([profile('p')], 'p')).toEqual({ ok: false, reason: 'local' });
    expect(await repo.setInputSelection('p', ['wasd'])).toEqual({ ok: false, reason: 'local' });
    expect(b.records().sort()).toEqual(['bv.choice.active', 'bv.choice.input.profile:p']);
  });

  it('goes with the deleted input choice', async () => {
    const b = browser(), repo = new ChoiceJournal({ ...stub, setInputSelection: refuse }, { kv: b.kv, scope: () => null, pageId: 'x' });
    await repo.setInputSelection('p', ['wasd']);
    expect(b.records()).toHaveLength(1);
    expect(await repo.deleteInputSelection('p')).toEqual({ ok: true });
    expect(b.records()).toEqual([]);
  });

  it.each(['get', 'set', 'remove'] as const)('never fails the click or the save when localStorage throws on %s', async method => {
    const b = browser(), kv = { ...b.kv, [method]: () => { throw new Error('blocked'); } };
    const repo = new ChoiceJournal(stub, { kv, scope: () => null, pageId: 'x' });
    let saves: Promise<unknown>[] = [];
    expect(() => { saves = [repo.saveProfiles([profile('p')], 'p'), repo.setInputSelection('p', ['wasd'])]; }).not.toThrow();
    expect(await Promise.all(saves)).toEqual([{ ok: true }, { ok: true }]);
  });

  it('ignores a damaged record', async () => {
    const b = browser(); await b.seeded('guest');
    b.kv.set('bv.choice.active', '{'); b.kv.set('bv.choice.input.guest', '{"scope":null,"id":null,"inputs":"x"}');
    expect((await b.boot('guest')).activeId).toBe('p');
    expect(b.records()).toEqual([]);
  });
});
