import { beforeAll, describe, expect, it } from 'vitest';
import { TEAM_ROOM } from '../../../src/config/match-policy';
import type { OnlineView } from '../../../src/config/online-view';
import { onlineTeam, type TeamPlace } from '../../../src/config/team';
import { loadLateTexts, loadTeamTexts, setLang } from '../../../src/i18n';
import { roomCourt, roomStatus } from '../../../src/ui/screens/team-room';

const view = (conn: Record<string, unknown>, seats: [TeamPlace, TeamPlace] = [2, 1], colors = ['Blau', 'Gelb']) => ({
  conn: { role: 'host', phase: 'found', code: 'ABCD', error: null, policy: TEAM_ROOM, ...conn },
  cosmetics: [{ name: 'Mika', color: colors[0], skin: { id: 'bumps', parts: ['cowboyhat'] } }, { name: 'Bo', color: colors[1] }],
  rules: { team: onlineTeam(1, { seats, level: 2 }) },
}) as unknown as OnlineView;
const kinds = (v: OnlineView) => [0, 1, 2, 3].map(p => roomCourt(v)!.spots[p as TeamPlace].kind);

beforeAll(async () => { setLang('en'); await loadTeamTexts(); await loadLateTexts(); });

describe('the court of a room for two against two (#3000)', () => {
  it('shows the own place, the other person and the bots with their level', () => {
    expect(kinds(view({}))).toEqual(['bot', 'person', 'me', 'bot']);
    expect(kinds(view({ role: 'guest' }))).toEqual(['bot', 'me', 'person', 'bot']);
    expect(roomCourt(view({}))).toMatchObject({ level: 2, host: true, spots: { 0: { note: 'Hard', opens: true }, 1: { name: 'Bo', opens: false }, 2: { name: 'Mika' } }, looks: { 2: { skin: { parts: ['cowboyhat'] } } } });
  });
  it('keeps a free place for the guest while the host waits', () => {
    const v = view({ phase: 'waiting' });
    expect(kinds(v)).toEqual(['bot', 'free', 'me', 'bot']);
    expect(roomCourt(v)!.spots[1].opens).toBe(true);
  });
  it('puts both on one side when the host said so', () => { expect(kinds(view({}, [2, 0]))).toEqual(['person', 'bot', 'me', 'bot']); });
  it('gives the guest another colour when both wear the same', () => {
    const { looks } = roomCourt(view({}, [2, 1], ['Blau', 'Blau']))!;
    expect(looks[2].color).toBe('Blau');
    expect(new Set([0, 1, 2, 3].map(p => looks[p as TeamPlace].color)).size).toBe(4);
  });
  it('shows no court to a guest that still connects, after a failure, or in another match', () => {
    expect(roomCourt(view({ role: 'guest', phase: 'waiting' }))).toBeNull();
    expect(roomCourt(view({ phase: 'failed', error: 'closed' }))).toBeNull();
    expect(roomCourt({ ...view({}), rules: {} } as unknown as OnlineView)).toBeNull();
  });
});

describe('what the board says for the room', () => {
  it('names who is here and who starts', () => {
    expect(roomStatus(view({ phase: 'waiting' })).title).toBe('Waiting for the other player');
    expect(roomStatus(view({}))).toMatchObject({ title: 'Bo is here', code: null, players: [] });
    expect(roomStatus(view({ role: 'guest' })).title).toContain('Mika');
  });
  it('lets only the host open the room again after the other person left', () => {
    const gone = { phase: 'failed', error: 'closed' };
    expect(roomStatus(view(gone))).toMatchObject({ canRetry: true, canQuickInstead: false });
    expect(roomStatus(view({ ...gone, role: 'guest' })).canRetry).toBeUndefined();
  });
  it('waits in a room reserved by an invitation without asking to hand out a code (#3248)', () => {
    expect(roomStatus(view({ phase: 'waiting', code: '', privateRoom: true }))).toEqual({ title: 'Waiting for the other player', spinning: false });
  });
  it('leaves the words for another version alone', () => { expect(roomStatus(view({ phase: 'failed', error: 'version' }))).toEqual({}); });
});
