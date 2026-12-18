import { describe, expect, it } from 'vitest';
import type { GameMode } from '../../../src/config/rules';
import type { Profile } from '../../../src/config/types';
import type { CurrentMatch } from '../../../src/tournament/model';
import * as Model from '../../../src/ui/screens/match-setup-model';
import { padClaimShown, setupConflict, setupLayout, setupSides, setupView, type SideSources, type SetupViewFacts } from '../../../src/ui/screens/match-setup-model';

const MODES: GameMode[] = ['bot', '2p', 'bots', 'tournament', 'online'];
const profile = { id: 'p1', name: 'Ada', country: 'DE' } as Profile;

/** The conditions the screen used before they moved into the model, written as the screen had them. */
function legacy(mode: GameMode, two: boolean, tn: boolean, customOn: boolean, p: Profile | null) {
  const botsM = mode === 'bots', p0 = mode === 'bot' ? p : null, coop = two && !tn;
  const cu = (two || mode === 'bot' || botsM) && !tn;
  return {
    rulesSwitch: cu, customRows: cu && customOn, botLevel: !two,
    inputRows: mode !== 'bot' && !botsM && (!two || tn),
    nameRows: !(mode === 'bot' || botsM || tn || two), coopSlots: coop,
    profileChip: !(coop || botsM || !p0), nameField: !(coop || botsM || !!p0), secondInput: two,
    colorRow1: !(tn || !!p0 || botsM), colorRow2: !(tn || mode === 'bot' || botsM), colorSection: !(tn || mode === 'bot' || botsM || two),
  };
}

describe('setupLayout', () => {
  it('matches the screen conditions for every mode and flag combination', () => {
    for (const mode of MODES) for (const two of [false, true]) for (const tn of [false, true]) for (const customOn of [false, true]) for (const p of [null, profile]) {
      expect(setupLayout({ mode, twoHumans: two, bracketMatch: tn, customOn, profile: p }), `${mode} two=${two} bracket=${tn} custom=${customOn} profile=${!!p}`)
        .toEqual(legacy(mode, two, tn, customOn, p));
    }
  });

  it('offers the Custom switch for local coop, bot play and bot versus bot, never in a bracket', () => {
    expect(setupLayout({ mode: '2p', twoHumans: true, bracketMatch: false, customOn: true, profile: null })).toMatchObject({ rulesSwitch: true, customRows: true, coopSlots: true, botLevel: false });
    expect(setupLayout({ mode: 'bots', twoHumans: false, bracketMatch: false, customOn: true, profile: null })).toMatchObject({ rulesSwitch: true, customRows: true, inputRows: false });
    expect(setupLayout({ mode: 'bots', twoHumans: false, bracketMatch: false, customOn: false, profile: null })).toMatchObject({ rulesSwitch: true, customRows: false });
    expect(setupLayout({ mode: 'tournament', twoHumans: true, bracketMatch: true, customOn: true, profile: null })).toMatchObject({ rulesSwitch: false, customRows: false, coopSlots: false, inputRows: true });
  });

  // #1667 T1 review: the step before each bracket match showed Sets and Tempo from the settings while a Custom run played by its own copy.
  it('shows the Custom rows in a bracket match of a Custom run, whatever the settings say; a Standard run keeps Sets and Tempo', () => {
    const bracket = { mode: 'tournament', twoHumans: true, bracketMatch: true, profile: null } as const;
    expect(setupLayout({ ...bracket, customOn: false, runCustom: true })).toMatchObject({ rulesSwitch: true, customRows: true });
    expect(setupLayout({ ...bracket, customOn: true, runCustom: false })).toMatchObject({ rulesSwitch: false, customRows: false });
    // Outside a bracket the run's rules play no part.
    expect(setupLayout({ mode: '2p', twoHumans: true, bracketMatch: false, customOn: false, runCustom: true, profile: null })).toMatchObject({ rulesSwitch: true, customRows: false });
  });

  it('shows the profile chip versus a bot only with a signed-in profile', () => {
    expect(setupLayout({ mode: 'bot', twoHumans: false, bracketMatch: false, customOn: false, profile })).toMatchObject({ profileChip: true, nameField: false, colorRow1: false });
    expect(setupLayout({ mode: 'bot', twoHumans: false, bracketMatch: false, customOn: false, profile: null })).toMatchObject({ profileChip: false, nameField: true, colorRow1: true });
  });
});

describe('setupSides', () => {
  const asked: string[] = [];
  const base = (over: Partial<SideSources>): SideSources => ({
    mode: '2p', level: 2, bracket: null, botName: side => { asked.push(`bot${side}`); return `Bot${side}`; }, playerNames: ['One', 'Two'],
    profile: null, profileAt: () => null, profileById: () => null, xp: () => 0, ...over,
  });

  it('labels two local humans with their typed names', () => {
    expect(setupSides(base({}))).toEqual([{ kind: 'human', name: 'One', country: null, level: null }, { kind: 'human', name: 'Two', country: null, level: null }]);
  });

  it('puts the signed-in profile first versus a bot, and the bot second at the chosen level', () => {
    asked.length = 0;
    const [a, b] = setupSides(base({ mode: 'bot', profile, profileAt: i => i === 0 ? profile : null }));
    expect(a).toMatchObject({ kind: 'human', name: 'Ada', country: 'DE' });
    expect(b).toEqual({ kind: 'bot', name: 'Bot1', difficulty: 2 });
    expect(asked).toEqual(['bot1']);
  });

  it('makes both sides bots in a bot-versus-bot match', () => {
    expect(setupSides(base({ mode: 'bots' }))).toEqual([{ kind: 'bot', name: 'Bot0', difficulty: 2 }, { kind: 'bot', name: 'Bot1', difficulty: 2 }]);
  });

  it('takes both sides from the bracket match, with the level of their profiles', () => {
    asked.length = 0;
    const bracket = { a: { name: 'Ann', profileId: 'p1' }, b: { name: 'Ben', profileId: null } } as unknown as CurrentMatch;
    const [a, b] = setupSides(base({ mode: 'tournament', bracket, profileById: ref => ref === 'p1' ? profile : null, xp: () => 0 }));
    expect(a).toMatchObject({ kind: 'human', name: 'Ann', country: 'DE', level: expect.any(Number) });
    expect(b).toEqual({ kind: 'human', name: 'Ben', country: null, level: null });
    expect(asked).toEqual([]);
  });
});

describe('setupView', () => {
  const human = { kind: 'human', name: 'Ada', country: 'DE', level: 4 } as const;
  const bot = { kind: 'bot', name: 'Bob', difficulty: 2 } as const;
  const facts = (): SetupViewFacts => ({
    mode: 'bot', twoHumans: false, bracketMatch: false, customOn: false,
    profile, paused: false, purist: false, sides: [human, bot],
    colors: ['#123', '#456'], bracketColors: null,
  });
  const view = (over: Partial<SetupViewFacts> = {}) => setupView({ ...facts(), ...over });

  it('derives the bot header and regular kickoff without changing its inputs', () => {
    const input = facts(), before = structuredClone(input);
    const result = view(input);
    expect(result).toMatchObject({
      botVs: true, colors: ['#123', '#456'], soloProfile: profile,
      policy: { showLevel: true, showIdentity: true },
      headerKey: 'menu.setup.header', playKey: 'menu.setup.kickoff',
      layout: { profileChip: true, coopSlots: false },
    });
    expect(input).toEqual(before);
  });

  it('hides local identity only when a human has no profile', () => {
    expect(view({ mode: '2p', twoHumans: true, sides: [human, { ...human, level: null }] }).policy.showIdentity).toBe(false);
    expect(view({ mode: '2p', twoHumans: true, sides: [human, { ...human, level: 0 }] }).policy.showIdentity).toBe(true);
  });

  it('uses bracket colors and keeps tournament identity for a guest', () => {
    expect(view({ mode: 'tournament', bracketMatch: true, bracketColors: ['#abc', '#def'], sides: [human, { ...human, level: null }] }))
      .toMatchObject({ botVs: false, colors: ['#abc', '#def'], soloProfile: null, policy: { showIdentity: true } });
  });

  it('keeps purist and pause policies independent of participant and layout selection', () => {
    expect(view({ purist: true, paused: true })).toMatchObject({
      policy: { showLevel: false, showIdentity: true },
      headerKey: 'menu.setup.headerPause', playKey: 'menu.setup.resume',
      layout: { profileChip: true },
    });
    expect(view({ mode: 'bots', profile: null })).toMatchObject({ botVs: true, soloProfile: null });
  });
});

describe('setupConflict', () => {
  const env = { hasFine: true, hasCoarse: false, hasTilt: false, gamepads: 0 };
  const conflict = (mode: GameMode, two: boolean, paused: boolean) =>
    setupConflict({ mode, twoHumans: two, paused, devices: ['wasd', 'wasd'], environment: env });
  it('blocks conflicting local inputs even while paused', () => {
    expect(conflict('2p', true, false)).toBe('shared');
    expect(conflict('2p', true, true)).toBe('shared');
  });
  it('checks a tournament before kickoff, while allowing resume and solo play', () => {
    expect(conflict('tournament', true, false)).toBe('shared');
    expect(conflict('tournament', true, true)).toBeNull();
    expect(conflict('bot', false, false)).toBeNull();
  });
});

// #2571: an open pad side claim blocks the start of a local match, after every device conflict.
describe('pad side claim', () => {
  const pads = { hasFine: true, hasCoarse: false, hasTilt: false, gamepads: 2 };
  const claim = (devices: ['gamepad' | 'wasd', 'gamepad' | 'wasd'], gamepads: number, paused = false) =>
    setupConflict({ mode: '2p', twoHumans: true, paused, devices, environment: { ...pads, gamepads }, padClaim: true });
  it('reports pad-claim only when no device conflict applies and the setup is not paused', () => {
    expect(claim(['gamepad', 'gamepad'], 2)).toBe('pad-claim');
    expect(claim(['gamepad', 'gamepad'], 1)).toBe('gamepads');
    expect(claim(['gamepad', 'gamepad'], 2, true)).toBeNull();
    expect(setupConflict({ mode: '2p', twoHumans: true, paused: false, devices: ['gamepad', 'gamepad'], environment: pads })).toBeNull();
  });
  it('shows the claim only in an unlocked local setup with both players on two pads', () => {
    const shown = (mode: GameMode, devices: ['gamepad' | 'wasd', 'gamepad' | 'wasd'], gamepads = 2, paused = false) => padClaimShown({ mode, paused, devices, gamepads });
    expect(shown('2p', ['gamepad', 'gamepad'])).toBe(true);
    expect(shown('2p', ['gamepad', 'wasd'])).toBe(false);
    expect(shown('2p', ['gamepad', 'gamepad'], 1)).toBe(false);
    expect(shown('2p', ['gamepad', 'gamepad'], 2, true)).toBe(false);
    expect(shown('tournament', ['gamepad', 'gamepad'])).toBe(false);
    expect(shown('online', ['gamepad', 'gamepad'])).toBe(false);
  });
});

// #1815: the setup offers no bot personality in any mode; every bot match draws one at random.
describe('no personality row', () => {
  const base = { twoHumans: false, bracketMatch: false, customOn: false, profile: null } as const;
  it('has no personality row in any mode and no choice list', () => {
    for (const mode of ['bot', 'bots', '2p', 'tournament', 'online'] as const) {
      expect(setupLayout({ ...base, mode, twoHumans: mode === '2p' || mode === 'tournament' }), mode).not.toHaveProperty('botPersonality');
    }
    expect(Model).not.toHaveProperty('personalityChoices');
  });
});
