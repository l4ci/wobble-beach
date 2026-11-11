import { describe, expect, it } from 'vitest';
import type { GameMode } from '../../../src/config/rules';
import type { Profile } from '../../../src/config/types';
import type { CurrentMatch } from '../../../src/tournament/model';
import { setupLayout, setupSides, type SideSources } from '../../../src/ui/screens/match-setup-model';

const MODES: GameMode[] = ['bot', '2p', 'bots', 'tournament', 'online'];
const profile = { id: 'p1', name: 'Ada', country: 'DE' } as Profile;

/** The conditions the screen used before they moved into the model, written as the screen had them. */
function legacy(mode: GameMode, two: boolean, tn: boolean, customOn: boolean, p: Profile | null) {
  const botsM = mode === 'bots', p0 = mode === 'bot' ? p : null, coop = two && !tn;
  const cu = (two || mode === 'bot') && !tn;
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

  it('offers the Custom switch for local coop and bot play, never in a bracket', () => {
    expect(setupLayout({ mode: '2p', twoHumans: true, bracketMatch: false, customOn: true, profile: null })).toMatchObject({ rulesSwitch: true, customRows: true, coopSlots: true, botLevel: false });
    expect(setupLayout({ mode: 'tournament', twoHumans: true, bracketMatch: true, customOn: true, profile: null })).toMatchObject({ rulesSwitch: false, customRows: false, coopSlots: false, inputRows: true });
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
