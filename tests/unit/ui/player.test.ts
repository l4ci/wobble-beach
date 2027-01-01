import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BoardVisibility, PublicProfile } from '@wobble/shared/protocol';
import { mountPlayer, type PlayerPorts } from '../../../src/ui/screens/player';
import type { PublicProfileRead } from '../../../src/ui/contracts/public-profile';
import type { BoardView } from '../../../src/ui/contracts/board';
import { toast } from '../../../src/ui/components/toast';
import { setLang, t } from '../../../src/i18n';
import { fakeDom } from './fake-dom';
import { fakePorts } from './fake-ports';

vi.mock('../../../src/ui/i18n-dom', () => ({ applyI18n() {} }));
vi.mock('../../../src/ui/components/toast', () => ({ toast: vi.fn() }));
beforeEach(() => { setLang('de'); });
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

const OWN = 'Pq3xV9sLm2Rt8Kd4Hw6Ny1', OTHER = 'AdaAdaAdaAdaAdaAdaAda1';
const PROFILE: PublicProfile = {
  name: 'Robin', country: 'DE', level: 12, rating: 1688, provisional: false, rank: 2,
  stats: { matches: 48, wins: 31, bestStreak: 7, onlineWins: 12, smashes: 156, seconds: 9000 }, look: null,
};

/** The page of `publicId` after its read; the account shows the profile p1 with the public id OWN. */
async function page(visibility: BoardVisibility, opts: { publicId?: string; signedIn?: boolean; read?: PublicProfileRead; status?: BoardView['status'] } = {}) {
  const d = fakeDom({ hidden: true });
  const read: PublicProfileRead = opts.read ?? (visibility === 'private' ? { state: 'not-found' } : { state: 'public', profile: PROFILE });
  const view: BoardView = { status: opts.status ?? 'ready', visibility, boardProfileId: 'p1', saving: false, countryChangeAt: null }, open = vi.fn();
  const screen = mountPlayer(d.root, fakePorts<PlayerPorts>({
    router: { show: (id: string) => { d.get(id).hidden = false; } }, home: { to: vi.fn() }, session: { profiles: [{ id: 'p1', name: 'Robin' }] }, query: { features: { skins: true } },
    cloud: {
      publicProfiles: { read: async () => read }, friends: {},
      account: { open, view: { enabled: true, session: opts.signedIn === false ? null : { accountId: 'a' } } },
      board: { view: () => view, publicIdOf: id => (id === 'p1' ? OWN : null) },
    },
  }));
  screen.open(opts.publicId ?? OWN);
  await vi.waitFor(() => expect(d.get('pl-body').innerHTML).not.toContain('data-state="loading"'));
  /** What the player sees of the own part; everything in it is hidden with it. */
  const own = () => {
    const shown = !d.get('pl-own').hidden, note = shown && !d.get('pl-own-note').hidden;
    return { share: shown && !d.get('pl-share').hidden, change: note, note: note ? d.get('pl-own-text').textContent : null };
  };
  return { ...d, screen, view, open, own, card: () => /data-state="([^"]+)"/.exec(d.get('pl-body').innerHTML)?.[1] };
}

describe('the own public page (#2888)', () => {
  it('public: Share link and no note', async () => {
    const s = await page('public');
    expect(s.card()).toBe('public');
    expect(s.own()).toEqual({ share: true, change: false, note: null });
  });
  it('friends: the note with Change, and Share link, which friends can open', async () => {
    const s = await page('friends');
    expect(s.card()).toBe('public');
    expect(s.own()).toEqual({ share: true, change: true, note: t('screens.ownProfile.friendsNote') });
  });
  it('private: the private card with the own name, the note, Change and no dead link', async () => {
    const s = await page('private');
    expect(s.card()).toBe('private');
    expect(s.get('pl-body').innerHTML).toContain('Robin');
    expect(s.own()).toEqual({ share: false, change: true, note: t('screens.ownProfile.privateNote') });
  });
  it('Change opens the account at the visibility; the page follows the new choice on its next render', async () => {
    const s = await page('friends');
    s.get('pl-change').click();
    expect(s.open).toHaveBeenCalledExactlyOnceWith('visibility');
    Object.assign(s.view, { visibility: 'public' }); s.screen.render();
    expect(s.own()).toEqual({ share: true, change: false, note: null });
  });
  it.each<[string, BoardVisibility, Parameters<typeof page>[1]]>([
    ["someone else's page", 'friends', { publicId: OTHER, read: { state: 'public', profile: PROFILE } }],
    ["someone else's closed page", 'private', { publicId: OTHER }],
    ['a guest', 'public', { signedIn: false }],
    ['a board that is off', 'public', { status: 'off' }],
  ])('%s has none of it', async (_name, visibility, opts) => {
    const s = await page(visibility, opts);
    expect(s.get('pl-own').hidden).toBe(true);
    expect(s.own()).toEqual({ share: false, change: false, note: null });
    expect(s.card()).toBe(visibility === 'private' ? 'not-found' : 'public');
  });
});

describe('Share link on the own public page', () => {
  const URL = `https://wobble-beach.gg/de/#/p/${OWN}`;
  const shareWith = async (navigator: object) => {
    vi.stubGlobal('location', { origin: 'https://wobble-beach.gg', pathname: '/de/' });
    const s = await page('public');
    vi.stubGlobal('navigator', navigator);
    s.get('pl-share').click();
  };
  it('uses the share sheet where there is one', async () => {
    const share = vi.fn(async () => {}), writeText = vi.fn(async () => {});
    await shareWith({ share, clipboard: { writeText } });
    await vi.waitFor(() => expect(share).toHaveBeenCalledExactlyOnceWith({ title: t('screens.ownProfile.title'), url: URL }));
    expect(writeText).not.toHaveBeenCalled();
  });
  it('else copies the link and says so', async () => {
    const writeText = vi.fn(async () => {});
    await shareWith({ clipboard: { writeText } });
    await vi.waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith(t('screens.ownProfile.copied')));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL);
  });
  it('a refused clipboard is not reported as copied', async () => {
    await shareWith({});
    await vi.waitFor(() => expect(toast).toHaveBeenCalledExactlyOnceWith(t('screens.ownProfile.copyFailed')));
  });
});
