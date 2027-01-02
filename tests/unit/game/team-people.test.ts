import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BINDINGS } from '../../../src/config/bindings';
import type { TeamSeats } from '../../../src/config/team';
import { createFxState } from '../../../src/fx/state';
import { deviceLost, replayLost } from '../../../src/game/match-rules';
import { giveUp } from '../../../src/game/session';
import { createAppState } from '../../../src/game/state';
import { selectTeam } from '../../../src/game/team-match';
import { reactionsAvailable } from '../../../src/game/reaction-actions';
import { seededRng } from '../../../src/sim/rng';
import type { ReplayDoc } from '../../../src/storage/replay-codec';
import { controlHelpText } from '../../../src/ui/mode-defaults';
import { sideLegend } from '../../../src/ui/screens/control-hint';

type Bots = readonly [boolean, boolean, boolean, boolean];
/** Places 0 and 2 are the left side, 1 and 3 the right one. */
const LINE_UPS: [string, Bots, [boolean, boolean]][] = [
  ['one person on the left', [true, true, false, true], [false, true]],
  ['one person on the right', [true, false, true, true], [true, false]],
  ['two people on the right', [true, false, true, false], [true, false]],
  ['two people on opposite sides', [true, false, false, true], [false, false]],
  ['four people', [false, false, false, false], [false, false]],
  ['four bots', [true, true, true, true], [false, false]],
];

describe('the people of a team match (#3000)', () => {
  it.each(LINE_UPS)('%s: has lost when the left side wins or the right one', (_name, bots, lost) => {
    const app = createAppState({ createFxState, rng: seededRng(1) });
    selectTeam(app.session, bots, 1);
    expect([deviceLost(app, 0), deviceLost(app, 1)]).toEqual([lost[0], lost[1]]);
    const doc = { rules: { mode: app.session.mode, team: { v: 1, bots } } } as unknown as ReplayDoc;
    expect([replayLost(doc, 0), replayLost(doc, 1)]).toEqual([lost[0], lost[1]]);
  });
  it.each<[string, Bots, 0 | 1 | null]>([
    ['one person on the left', [false, true, true, true], 0],
    ['one person on the right', [true, false, true, true], 1],
    ['two people on opposite sides', [true, false, false, true], null],
  ])('%s gives up: the other side wins, or nobody', (_name, bots, giver) => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
    selectTeam(s, bots, 1); s.streaks[1] = { cur: 4, best: 4 };
    s.match.phase = 'paused'; s.pausedFrom = 'play'; s.match.score = [1, 0];
    const recordGiveUp = vi.fn(), saveStreak = vi.fn();
    expect(giveUp(app, { closeMenu: vi.fn(), tourRecord: vi.fn(), recordGiveUp, saveStreak }, null)).toBe(true);
    expect(s.giveUp).toEqual({ giver });
    expect(recordGiveUp).toHaveBeenCalledExactlyOnceWith(giver, s.match.stats);
    expect(saveStreak.mock.calls).toEqual(giver === null ? [] : [[1, { cur: 0, best: 4 }]]);   // the streak against the bot ends, as one against one (#3327)
  });
  it('has no reactions: a bubble belongs to a side, not to one of its two players', () => {
    const app = createAppState({ createFxState, rng: seededRng(1) }), s = app.session;
    s.mode = 'bot'; s.match.phase = 'play';
    expect(reactionsAvailable(app)).toBe(true);
    selectTeam(s, [true, true, false, true], 1);
    expect(reactionsAvailable(app)).toBe(false);
  });
});

describe('the controls shown in a team match (#3000)', () => {
  const help = (...team: TeamSeats[number][]) => controlHelpText({ mode: 'bot', two: false, touchJump: 'button', devices: ['mouse', null], team: team as unknown as TeamSeats, tiltDenied: false, bindings: DEFAULT_BINDINGS }).kb;
  it('names the control of the one person, wherever they play', () => {
    expect(help(null, 'wasd', null, null)).toBe(controlHelpText({ mode: 'bot', two: false, touchJump: 'button', devices: ['wasd', null], tiltDenied: false, bindings: DEFAULT_BINDINGS }).kb);
  });
  it('names only the pause key for several people, who each have a legend', () => {
    const text = help('wasd', null, 'arrows', 'pad1');
    expect(text).toContain('Esc');
    expect(text).not.toMatch(/P1|P2| · /);
  });
  it('puts one legend per person on a side', () => {
    const html = sideLegend(['wasd', 'arrows'], 0, DEFAULT_BINDINGS);
    expect(html.match(/class="hintset"/g)).toHaveLength(2);
    expect(html.indexOf('>A<')).toBeLessThan(html.indexOf('←'));
    expect(sideLegend([], 1, DEFAULT_BINDINGS)).toBe('');
  });
});
