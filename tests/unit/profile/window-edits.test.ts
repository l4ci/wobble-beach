import { describe, expect, it } from 'vitest';
import { carryEdits, carryInputEdits, holdSave, type HeldSave } from '../../../src/profile/window-edits';
import { newProfileStats } from '../../../src/profile/model';
import { BALL_IDS, DEFAULT_BALL } from '../../../src/data/balls';
import type { InputPreferences, Profile, ProfileStats } from '../../../src/config/types';

// #2660: edits made while an incoming account save loads. `base` = copy at the start of the load, `mine` = the menu
// state after the player's edit, `theirs` = the loaded save. The merge result is `theirs`.
const OTHER_BALL = BALL_IDS.find(id => id !== DEFAULT_BALL)!;
const profile = (over: Partial<Profile> = {}): Profile => ({
  id: 'me', name: 'Me', color: 'Blau', ball: DEFAULT_BALL, ballEquipmentVersion: 2, country: 'FR', device: 'auto',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', DEFAULT_BALL, 'cap', 'color:Raureif'], ...over,
});
const stats = (over: Partial<ProfileStats> = {}): ProfileStats => ({ ...newProfileStats(), gold: 500, goldEarned: 1000, ...over });
const save = (profiles: Profile[], st: Record<string, ProfileStats> = { me: stats() }, activeId: string | null = profiles[0]?.id ?? null): HeldSave =>
  ({ profiles, activeId, stats: st });
/** One window: the menu state before the edit, the player's edit on it, and the incoming save. */
function merge(edit: (mine: HeldSave) => void, theirs: HeldSave, start: HeldSave = save([profile()])) {
  const base = holdSave(start);
  edit(start);
  return { edits: carryEdits(base, start, theirs), theirs, me: theirs.profiles.find(p => p.id === 'me')! };
}

describe('carryEdits (#2660)', () => {
  it('2687 moves an outfit saved in the window into its slot and keeps the other slots of the incoming save', () => {
    const outfit = (color: Profile['color'], parts: string[] = []) => ({ skin: { id: 'bumps', parts }, color, ball: DEFAULT_BALL });
    const incoming = () => save([profile({ outfits: [outfit('Rot'), outfit('Gelb')] })]);
    const start = () => save([profile({ outfits: [outfit('Rot')] })]);
    // An older copy in the menu moves nothing.
    expect(merge(() => {}, incoming(), start()).me.outfits).toEqual([outfit('Rot'), outfit('Gelb')]);
    const { edits, me } = merge(mine => { mine.profiles[0]!.outfits = [outfit('Rot'), null, outfit('Blau', ['cap', 'sunglasses'])]; }, incoming(), start());
    // The incoming inventory has no sunglasses.
    expect(me.outfits).toEqual([outfit('Rot'), outfit('Gelb'), outfit('Blau', ['cap'])]);
    expect(edits.profiles).toBe(true);
    // The first outfit ever, saved in the window.
    expect(merge(mine => { mine.profiles[0]!.outfits = [outfit('Blau')]; }, save([profile()])).me.outfits).toEqual([outfit('Blau')]);
  });
  it('2687 keeps the set of the account in a slot the menu did not know is used; the new set takes the first free slot', () => {
    const outfit = (color: Profile['color']) => ({ skin: { id: 'bumps', parts: [] }, color, ball: DEFAULT_BALL });
    const [red, yellow, blue, green, orange] = (['Rot', 'Gelb', 'Blau', 'Grün', 'Orange'] as const).map(outfit) as [ReturnType<typeof outfit>, ReturnType<typeof outfit>, ReturnType<typeof outfit>, ReturnType<typeof outfit>, ReturnType<typeof outfit>];
    const window = (mine: Profile['outfits'], theirs: Profile['outfits'], start?: Profile['outfits']) =>
      merge(m => { m.profiles[0]!.outfits = mine; }, save([profile({ outfits: theirs })]), save([profile({ outfits: start })]));
    const moved = window([blue], [red, yellow]);
    expect(moved.me.outfits).toEqual([red, yellow, blue]);
    expect(moved.edits.profiles).toBe(true);
    // A set the player put into a free slot keeps its place.
    expect(window([blue, null, green], [red, yellow]).me.outfits).toEqual([red, yellow, green, blue]);
    // No free slot: the sets of the account stay. The same set in the same slot is no edit.
    const full = window([blue], [red, yellow, green, orange, red]);
    expect(full.me.outfits).toEqual([red, yellow, green, orange, red]);
    expect(full.edits.profiles).toBe(false);
    expect(window([red], [red, yellow]).me.outfits).toEqual([red, yellow]);
    // A slot the menu knew: the player replaced it on purpose.
    expect(window([blue], [red, yellow], [red]).me.outfits).toEqual([blue, yellow]);
  });
  it('changes nothing when the player made no edit, whatever the menu held before', () => {
    // The menu state is older than the incoming save in every field; none of it may reach the result.
    const incoming = profile({ name: 'Newer', color: 'Raureif', country: 'DE', ball: OTHER_BALL, skin: { id: 'bumps', parts: ['cap'] }, inventory: ['bumps', DEFAULT_BALL, 'cap', 'color:Raureif', OTHER_BALL, 'sunglasses'] });
    const theirs = save([incoming], { me: stats({ gold: 20, games: 9 }) });
    const expected = structuredClone(theirs);
    const { edits } = merge(() => {}, theirs);
    expect(theirs).toEqual(expected);
    expect(edits).toEqual({ activeId: 'me', profiles: false, stats: [] });
  });
  it('puts an equipped colour on the incoming save and keeps every other incoming field', () => {
    const { edits, me } = merge(mine => { mine.profiles[0]!.color = 'Raureif'; }, save([profile({ name: 'Newer', country: 'DE', skin: { id: 'bumps', parts: ['cap'] } })]));
    expect(me).toMatchObject({ color: 'Raureif', name: 'Newer', country: 'DE', skin: { id: 'bumps', parts: ['cap'] } });
    expect(edits).toEqual({ activeId: 'me', profiles: true, stats: [] });
  });
  it('carries each edited field alone: name, country, ball, skin and the random flags', () => {
    const { me } = merge(mine => {
      const p = mine.profiles[0]!;
      p.name = 'Mine'; p.country = 'IT'; p.skin = { id: 'bumps', parts: ['cap'] }; p.colorRandom = true;
    }, save([profile({ color: 'Raureif', ball: OTHER_BALL, inventory: ['bumps', DEFAULT_BALL, 'cap', 'color:Raureif', OTHER_BALL], ballRandom: true })]));
    expect(me).toMatchObject({ name: 'Mine', country: 'IT', skin: { id: 'bumps', parts: ['cap'] }, colorRandom: true, color: 'Raureif', ball: OTHER_BALL, ballRandom: true });
  });
  it('leaves the incoming look when the incoming save does not own the equipped item', () => {
    const lean = ['bumps', DEFAULT_BALL];
    const { edits, me } = merge(mine => { const p = mine.profiles[0]!; p.color = 'Raureif'; p.skin = { id: 'bumps', parts: ['cap'] }; }, save([profile({ inventory: lean })]));
    expect(me).toMatchObject({ color: 'Blau', skin: { id: 'bumps', parts: [] }, inventory: lean });
    expect(edits.profiles).toBe(false);
  });
  it('leaves out a purchase paid from local gold and never touches the incoming gold', () => {
    const { edits, theirs, me } = merge(mine => { mine.profiles[0]!.inventory.push('sunglasses'); mine.stats.me!.gold -= 150; }, save([profile()], { me: stats({ gold: 400, games: 3 }) }));
    expect(me.inventory).not.toContain('sunglasses');
    expect(theirs.stats.me).toEqual(stats({ gold: 400, games: 3 }));
    expect(edits).toEqual({ activeId: 'me', profiles: false, stats: [] });
  });
  it('leaves out two paid purchases when the incoming save already owns one of them', () => {
    // Paying the full window price from the incoming gold would pay the owned item twice; nothing is carried instead.
    const { edits, theirs, me } = merge(mine => { mine.profiles[0]!.inventory.push('sunglasses', 'lei'); mine.stats.me!.gold -= 150; },
      save([profile({ inventory: [...profile().inventory, 'sunglasses'] })], { me: stats({ gold: 400 }) }));
    expect(me.inventory).not.toContain('lei');
    expect(theirs.stats.me!.gold).toBe(400);
    expect(edits).toEqual({ activeId: 'me', profiles: false, stats: [] });
  });
  it('lets an item the server booked in the window be equipped in the same window', () => {
    const { me } = merge(mine => { const p = mine.profiles[0]!; p.inventory.push('sunglasses'); p.skin = { id: 'bumps', parts: ['sunglasses'] }; }, save([profile()]));
    expect(me.skin).toEqual({ id: 'bumps', parts: ['sunglasses'] });
  });
  it('leaves out a paid purchase the incoming gold cannot pay, and the look that wears it', () => {
    const { edits, theirs, me } = merge(mine => { const p = mine.profiles[0]!; p.inventory.push('sunglasses'); mine.stats.me!.gold -= 150; p.skin = { id: 'bumps', parts: ['sunglasses'] }; }, save([profile()], { me: stats({ gold: 100 }) }));
    expect(me.inventory).not.toContain('sunglasses');
    expect(me.skin).toEqual({ id: 'bumps', parts: [] });
    expect(theirs.stats.me!.gold).toBe(100);
    expect(edits).toEqual({ activeId: 'me', profiles: false, stats: [] });
  });
  it('does not pay twice for an item the incoming save already owns', () => {
    const { edits, theirs } = merge(mine => { mine.profiles[0]!.inventory.push('sunglasses'); mine.stats.me!.gold -= 150; }, save([profile({ inventory: [...profile().inventory, 'sunglasses'] })], { me: stats({ gold: 350 }) }));
    expect(theirs.stats.me!.gold).toBe(350);
    expect(edits.stats).toEqual([]);
  });
  it('keeps an item added without a local payment (booked by the server)', () => {
    const { edits, theirs, me } = merge(mine => { mine.profiles[0]!.inventory.push('sunglasses'); }, save([profile()], { me: stats({ gold: 40 }) }));
    expect(me.inventory).toContain('sunglasses');
    expect(theirs.stats.me!.gold).toBe(40);
    expect(edits).toEqual({ activeId: 'me', profiles: true, stats: [] });
  });
  it('leaves out added items when a gold gain and a spend in the window cancel out', () => {
    // A gain raises `goldEarned` with the gold, so equal gold is still a changed stats document.
    const { me, theirs } = merge(mine => { const st = mine.stats.me!; st.gold += 50; st.goldEarned = (st.goldEarned ?? 0) + 50; st.gold -= 50; mine.profiles[0]!.inventory.push('sunglasses'); }, save([profile()]));
    expect(me.inventory).not.toContain('sunglasses');
    expect(theirs.stats.me).toEqual(stats());
  });
  it('carries a profile switch and a profile created in the window, not a deletion', () => {
    const second = profile({ id: 'two', name: 'Two' });
    const start = save([profile(), second], { me: stats(), two: stats() });
    const created = profile({ id: 'new', name: 'New' });
    const { edits, theirs } = merge(mine => {
      mine.profiles = mine.profiles.filter(p => p.id !== 'two'); delete mine.stats.two;   // deleted in the window
      mine.profiles.push(created); mine.stats.new = stats({ gold: 0 }); mine.activeId = 'new';
    }, save([profile(), profile({ id: 'two', name: 'Two, newer' })], { me: stats(), two: stats({ games: 4 }) }), start);
    expect(theirs.profiles.map(p => p.name)).toEqual(['Me', 'Two, newer', 'New']);
    expect(theirs.stats.two!.games).toBe(4);
    expect(edits).toEqual({ activeId: 'new', profiles: true, stats: ['new'] });
  });
  it('does not bring back a profile the incoming save no longer has', () => {
    const { edits, theirs } = merge(mine => { mine.profiles[0]!.color = 'Raureif'; }, save([profile({ id: 'other' })], { other: stats() }));
    expect(theirs.profiles.map(p => p.id)).toEqual(['other']);
    expect(edits).toEqual({ activeId: 'other', profiles: false, stats: [] });
  });
});

describe('carryInputEdits (#2660)', () => {
  const prefs = (choices: InputPreferences['choices']): InputPreferences => ({ version: 2, choices, recovery: {}, deleted: [] });
  it('carries only the device choices changed in the window, for profiles of the merged save', () => {
    const base = prefs({ guest: ['mouse'], 'profile:me': ['wasd'], 'profile:two': ['wasd'], 'profile:gone': ['wasd'] });
    const mine = prefs({ guest: ['mouse'], 'profile:me': ['arrows'], 'profile:two': ['wasd'], 'profile:gone': ['arrows'] });
    const theirs = prefs({ guest: ['touch'], 'profile:me': ['mouse'], 'profile:two': ['mouse'] });
    expect(carryInputEdits(base, mine, theirs, ['me', 'two'])).toEqual(['me']);
    expect(theirs.choices).toEqual({ guest: ['touch'], 'profile:me': ['arrows'], 'profile:two': ['mouse'] });
  });
});
