import { describe, expect, it } from 'vitest';
import { assign, controlsFor, join, lineUpOf, ownerOf, startLineUp, ON_SCREEN, type LineUp, type TeamControl } from '../../../src/ui/screens/team-setup-model';

const DESK = controlsFor({ phone: false, tilt: false, pads: 2 }), PHONE = controlsFor({ phone: true, tilt: true, pads: 1 });
/** Who plays from left to right on the screen, as `person:control`. */
const seen = (l: LineUp): string => ON_SCREEN.map(p => { const s = l[p]; return s ? `${s.person}:${s.control}` : '-'; }).join(' ');

describe('the line-up of a team match (#3000)', () => {
  it('offers what the device has', () => {
    expect(DESK).toEqual(['arrows', 'wasd', 'pad1', 'pad2']);
    expect(PHONE).toEqual(['touch', 'tilt', 'pad1']);
    expect(controlsFor({ phone: false, tilt: false, pads: 9 })).toEqual(['arrows', 'wasd', 'pad1', 'pad2', 'pad3', 'pad4']);
  });
  it('shows both places of a side on its half of the court', () => { expect(ON_SCREEN.map(p => p & 1)).toEqual([0, 0, 1, 1]); });
  it('starts with one person and three bots', () => {
    expect(seen(startLineUp('arrows'))).toBe('- 0:arrows - -');
    expect(lineUpOf(startLineUp('arrows'))).toEqual([true, true, false, true]);
  });
  it('gives a free control to a new person', () => {
    const l = assign(startLineUp('arrows'), ON_SCREEN[3]!, 'wasd');
    expect(seen(l)).toBe('- 0:arrows - 1:wasd');
  });
  it('moves a person whose control is picked for a bot, and leaves a bot behind', () => { expect(seen(assign(startLineUp('arrows'), ON_SCREEN[2]!, 'arrows'))).toBe('- - 0:arrows -'); });
  it('swaps two people when one picks the other place', () => {
    const l = assign(startLineUp('arrows'), ON_SCREEN[3]!, 'wasd');
    expect(seen(assign(l, ON_SCREEN[3]!, 'arrows'))).toBe('- 1:wasd - 0:arrows');
  });
  it('changes the control of who sits there', () => { expect(seen(assign(startLineUp('arrows'), ON_SCREEN[1]!, 'pad1'))).toBe('- 0:pad1 - -'); });
  it('keeps touch and tilt with one person', () => {
    const l = startLineUp('touch');
    expect(ownerOf(l, 'tilt')?.person).toBe(0);
    expect(seen(assign(l, ON_SCREEN[2]!, 'tilt'))).toBe('- - 0:tilt -');
  });
  it('gives a place back to a bot, but keeps the last person', () => {
    const l = assign(startLineUp('arrows'), ON_SCREEN[0]!, 'wasd');
    expect(seen(assign(l, ON_SCREEN[1]!, 'bot'))).toBe('1:wasd - - -');
    expect(seen(assign(startLineUp('arrows'), ON_SCREEN[1]!, 'bot'))).toBe('- 0:arrows - -');
  });
  it('lets a person join by the jump button of a free control: first beside, then against', () => {
    let l = startLineUp('arrows');
    for (const c of ['wasd', 'pad1', 'pad2'] as TeamControl[]) l = join(l, c);
    expect(seen(l)).toBe('1:wasd 0:arrows 2:pad1 3:pad2');
    expect(lineUpOf(l)).toEqual([false, false, false, false]);
    expect(join(l, 'pad3')).toBe(l);
  });
  it('ignores the jump button of a control that somebody has', () => { const l = startLineUp('touch'); expect(join(l, 'touch')).toBe(l); expect(join(l, 'tilt')).toBe(l); });
  it('never changes the line-up it was given', () => { const l = startLineUp('arrows'), before = seen(l); assign(l, 0, 'arrows'); join(l, 'wasd'); expect(seen(l)).toBe(before); });
});
