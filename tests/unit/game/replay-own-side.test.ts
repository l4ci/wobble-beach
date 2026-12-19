import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { newGame } from '../../../src/game/session';
import { ReplayRecorder } from '../../../src/game/replay-recorder';
import type { Profile } from '../../../src/profile/model';
import { seededRng } from '../../../src/sim/rng';
import { newPlayerStats, newTournament } from '../../../src/tournament/model';
import { buildBracket } from '../../../src/tournament/bracket';
import { nextMatch } from '../../../src/tournament/run';

const profile = (id: string): Profile => ({ id, name: id, color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', skin: { id: 'bumps', parts: [] }, inventory: ['bumps'] });
const ME = profile('me'), OTHER = profile('other');

afterEach(() => { vi.restoreAllMocks(); });

type Seat = string | null;
/** Starts the first bracket match of a two-seat tournament (seat ids = profile ids, null = guest) and returns the recorder meta. */
function startMeta(seats: [Seat, Seat], active: Profile | null = ME, mode: 'tournament' | 'bot' | '2p' | 'bots' = 'tournament') {
  const rng = seededRng(1);
  const app = createAppState({ createFxState, rng });
  const s = app.session;
  s.mode = mode; s.devs = ['wasd', 'arrows']; s.profile = active; s.profiles = [ME, OTHER];
  const players = seats.map((id, i) => ({ name: id ?? `Guest${i}`, color: i ? 'Blue' : 'Orange', device: i ? 'arrows' : 'wasd', stats: newPlayerStats(), profileId: id }));
  if (mode === 'tournament') {
    s.tour = newTournament(); s.tour.players = players as never; buildBracket(s.tour, seededRng(2)); nextMatch(s.tour);
  }
  const byId = (id: Seat) => [ME, OTHER].find(p => p.id === id) ?? null;
  const start = vi.spyOn(ReplayRecorder.prototype, 'start');
  // Like the profile service: a tournament side is the profile of its seat, whichever way the bracket seeded the pair.
  const side = (i: 0 | 1) => (mode === 'tournament' ? byId((i ? s.tour.cur!.b : s.tour.cur!.a).profileId) : byId(seats[i]));
  expect(newGame(app, { rng, profileOf: i => side(i as 0 | 1), replay: { meta: () => ({ id: 'r', createdAt: 0, build: 't' }), save: () => {} } })).toBe(true);
  return start.mock.calls[0]![2];
}

describe('2641 a tournament replay stores the own side only when exactly one seat is the active profile', () => {
  it('active profile on side 0 or side 1', () => {
    const meta = startMeta(['me', null]);
    const sideOfMe = meta.names[0] === 'me' ? 0 : 1;
    expect(meta.ownSide).toBe(sideOfMe);
    const other = startMeta([null, 'me']);
    expect(other.ownSide).toBe(other.names[0] === 'me' ? 0 : 1);
  });
  it('on neither seat: two guests, a guest and a second profile', () => {
    expect(startMeta([null, null])).not.toHaveProperty('ownSide');
    expect(startMeta([null, 'other'])).not.toHaveProperty('ownSide');
    expect(startMeta(['other', null])).not.toHaveProperty('ownSide');
  });
  it('on both seats: neutral', () => {
    expect(startMeta(['me', 'me'])).not.toHaveProperty('ownSide');
  });
  it('no active profile on the device: neutral', () => {
    expect(startMeta(['me', null], null)).not.toHaveProperty('ownSide');
  });
  it('active profile against a second device profile: own side is the active one', () => {
    const meta = startMeta(['me', 'other']);
    expect(meta.ownSide).toBe(meta.names[0] === 'me' ? 0 : 1);
  });
  it('non-tournament local matches store none (two-player, bot, bots-only)', () => {
    expect(startMeta(['me', 'other'], ME, '2p')).not.toHaveProperty('ownSide');
    expect(startMeta(['me', null], ME, 'bot')).not.toHaveProperty('ownSide');
    expect(startMeta([null, null], ME, 'bots')).not.toHaveProperty('ownSide');
  });
});
