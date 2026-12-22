import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';

// #2576: a server-backed purchase answers later. The auto-equip belongs to the profile that bought; when another profile is
// active by then, the item stays unworn and nothing is put on in the background. A deferred economy adapter holds the answer.

import { createAppState } from '../../../src/game/state';
import * as G from '../../../src/game/session';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { createPersistence } from '../../../src/app/persistence';
import { createProfileService } from '../../../src/app/profile-service';
import { createWeeklyEventPorts } from '../../../src/app/weekly-event';
import { selectCareer } from '../../../src/game/career';
import { CAREER_OPPONENTS } from '../../../src/data/career';
import type { BuyOutcome } from '../../../src/app/economy-port';
import type { Profile } from '../../../src/config/types';
import { defaultSkinRef } from '../../../src/config/skin';
import { COLORS } from '../../../src/data/colors';
import type { MatchState } from '../../../src/sim/types';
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

describe('a colour purchase answered after a match started (#2739)', () => {
  const SEATS = [['#111111', '#222222'], ['#333333', '#444444']] as const;   // no shop colour, so any write shows
  const figures = (match: MatchState) => match.blobs.map(b => [b.color, b.light]);
  const dress = (match: MatchState): void => { for (const i of [0, 1] as const) [match.blobs[i].color, match.blobs[i].light] = SEATS[i]; };
  const PINK = [...COLORS.Pink];
  const started = (mode: 'bot' | '2p' | 'tournament' | 'online', phase: 'play' | 'paused') => {
    const x = rig();
    const result = x.service.buyItem('color:Pink');
    x.S.mode = mode; x.S.match.phase = phase;
    dress(x.S.match);
    x.S.resolvedColor[0] = 'Rot'; x.S.resolvedColor[1] = 'Gelb';
    return { ...x, result };
  };
  const leave = (x: ReturnType<typeof started>): void =>
    G.toMainMenu(x.app, { rng: seededRng(2), openMenu: vi.fn() } as unknown as Parameters<typeof G.toMainMenu>[1]);

  // An online pause keeps `match.phase`, so online has no 'paused' row.
  it.each([['bot', 'play'], ['bot', 'paused'], ['2p', 'play'], ['2p', 'paused'], ['tournament', 'play'], ['tournament', 'paused'], ['online', 'play']] as const)(
    'leaves the colours of both sides alone in a %s match in phase %s and stores the colour', async (mode, phase) => {
      const x = started(mode, phase);
      x.answer();
      expect(await x.result).toBe(true);
      expect(figures(x.S.match)).toEqual(SEATS);
      expect(x.S.resolvedColor).toEqual(['Rot', 'Gelb']);   // the quest loadout reads the colours in play from here
      expect(x.A.color).toBe('Pink');
    });

  it('leaves the figures of a running replay alone', async () => {
    const x = rig();
    const result = x.service.buyItem('color:Pink');
    const match = structuredClone(x.S.match);
    dress(match); match.phase = 'play';
    x.S.replayPlayer = { match } as unknown as typeof x.S.replayPlayer;
    x.answer();
    expect(await result).toBe(true);
    expect(figures(match)).toEqual(SEATS);
  });

  it.each(['bot', 'tournament'] as const)('shows the bought colour on the menu figure after a %s match', async mode => {
    const x = started(mode, 'play');
    x.answer();
    await x.result;
    leave(x);
    expect(figures(x.S.match)[0]).toEqual(PINK);
  });

  it('a new match starts in the bought colour', async () => {
    const x = started('bot', 'play');
    x.answer();
    await x.result;
    x.S.match.phase = 'over';   // a rematch starts from here, outside the menu
    G.newGame(x.app, { rng: seededRng(2), profileOf: (i: number) => x.service.profileAt(i) } as unknown as Parameters<typeof G.newGame>[1]);
    expect(figures(x.S.match)[0]).toEqual(PINK);
  });
});

describe('a profile answer during a running match keeps the players of the match (#2776)', () => {
  const PINK = [...COLORS.Pink];
  const LIVE = ['play', 'paused', 'over'] as const;
  /** A match of `mode` in progress; `seats` are the profiles of a local two-player match, null for a guest named Gast. */
  const started = (mode: 'bot' | '2p', phase: (typeof LIVE)[number], seats: (x: ReturnType<typeof rig>) => [Profile | null, Profile | null] = x => [x.A, null]) => {
    const x = rig(), pair = seats(x);
    x.S.mode = mode; x.S.coopProf = [pair[0]?.id ?? null, pair[1]?.id ?? null];
    x.S.playerNames.splice(0, 2, pair[0]?.name ?? 'Gast', pair[1]?.name ?? 'Gast');
    x.S.playerColor = 'Rot'; x.S.botColorChoice = 'Gelb';
    const result = x.service.buyItem('color:Pink');
    x.S.match.phase = phase;
    return { ...x, result };
  };
  const rematch = (x: ReturnType<typeof started>): void => {
    x.S.match.phase = 'over';
    G.newGame(x.app, { rng: seededRng(2), profileOf: (i: number) => x.service.profileAt(i) } as unknown as Parameters<typeof G.newGame>[1]);
  };
  const names = (x: ReturnType<typeof started>) => [G.nameOf(x.app, 0), G.nameOf(x.app, 1)];
  const figure = (x: ReturnType<typeof started>, i: 0 | 1) => [x.S.match.blobs[i].color, x.S.match.blobs[i].light];

  it.each(LIVE)('two players, buyer on no side, phase %s: side 0 keeps its name and colour, also in the rematch', async phase => {
    const x = started('2p', phase, r => [r.B, null]);
    x.answer();
    expect(await x.result).toBe(true);
    expect(names(x)).toEqual(['Bo', 'Gast']);
    expect([x.S.playerColor, x.S.botColorChoice]).toEqual(['Rot', 'Gelb']);
    rematch(x);
    expect(names(x)).toEqual(['Bo', 'Gast']);
    expect(figure(x, 0)).not.toEqual(PINK);
  });

  it.each([0, 1] as const)('two players, buyer on side %i: the names stay and the rematch gives that side the bought colour', async side => {
    const x = started('2p', 'play', r => side === 0 ? [r.A, r.B] : [r.B, r.A]);
    const before = names(x), colours = [figure(x, 0), figure(x, 1)];
    x.answer();
    expect(await x.result).toBe(true);
    expect(names(x)).toEqual(before);
    expect([figure(x, 0), figure(x, 1)]).toEqual(colours);
    rematch(x);
    expect(names(x)).toEqual(before);
    expect(figure(x, side)).toEqual(PINK);
    expect(figure(x, side === 0 ? 1 : 0)).not.toEqual(PINK);
  });

  const directStarts = {
    career: (x: ReturnType<typeof started>, start: () => void) => { selectCareer(x.S, CAREER_OPPONENTS[0].id); start(); },
    'weekly event': (x: ReturnType<typeof started>, start: () => void) => {
      const now = 1794787200000, unused = vi.fn();
      createWeeklyEventPorts({ session: x.S, now: () => now, startMatch: start, openEvent: unused, openOnline: unused, online: { currentEvent: vi.fn(), quick: unused, host: unused } })
        .ports.startBot(weeklyEventAt(now), 1);
    },
  };
  it.each([
    ['career', 'on side 1'], ['career', 'not playing'], ['weekly event', 'on side 1'], ['weekly event', 'not playing'],
  ] as const)('a direct %s start after a two-player match with the buyer %s gives the buyer the bought colour', async (kind, seat) => {
    const x = started('2p', 'play', r => [r.B, seat === 'on side 1' ? r.A : null]);
    x.answer();
    expect(await x.result).toBe(true);
    G.toMainMenu(x.app, { rng: seededRng(2), openMenu: vi.fn() } as unknown as Parameters<typeof G.toMainMenu>[1]);
    // Both starts skip the match setup, which would take the profile colour.
    directStarts[kind](x, () => G.startMatch(x.app, {
      rng: seededRng(2), profileOf: (i: number) => x.service.profileAt(i), closeMenu: vi.fn(), flashControlHint: vi.fn(),
    } as unknown as Parameters<typeof G.startMatch>[1]));
    expect(x.S.mode).toBe('bot');
    expect(G.nameOf(x.app, 0)).toBe('Ada');
    expect(figure(x, 0)).toEqual(PINK);
    expect(figure(x, 1)).not.toEqual(PINK);
  });

  it.each(['bot', '2p'] as const)('a new name of the player on side 0 in a %s match shows from the next match on', mode => {
    const x = started(mode, 'play');
    x.service.setProfileName('Neu');
    expect(G.nameOf(x.app, 0)).toBe('Ada');
    rematch(x);
    expect(G.nameOf(x.app, 0)).toBe('Neu');
  });

  it('versus a bot the device in use stays', async () => {
    const x = started('bot', 'play');
    x.S.devs[0] = 'mouse';
    x.answer();
    await x.result;
    expect(x.S.devs[0]).toBe('mouse');
  });
});
