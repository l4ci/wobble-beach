import { describe, expect, it } from 'vitest';
import { ownPlaceOf, assign, controlsFor, dropLostPads, join, lineUpOf, ownerOf, startLineUp, type LineUp, type TeamControl } from '../../../src/ui/screens/team-setup-model';
import { ON_SCREEN } from '../../../src/config/team';

const DESK = controlsFor({ phone: false, tilt: false, pads: [0, 1] }), PHONE = controlsFor({ phone: true, tilt: true, pads: [0] });
/** Who plays from left to right on the screen, as `person:control`. */
const seen = (l: LineUp): string => ON_SCREEN.map(p => { const s = l[p]; return s ? `${s.person}:${s.control}` : '-'; }).join(' ');

describe('the line-up of a team match (#3000)', () => {
  it('offers what the device has', () => {
    expect(DESK).toEqual(['arrows', 'wasd', 'pad1', 'pad2']);
    expect(PHONE).toEqual(['touch', 'tilt', 'pad1']);
    expect(controlsFor({ phone: false, tilt: false, pads: [0, 1, 2, 3, 4] })).toEqual(['arrows', 'wasd', 'pad1', 'pad2', 'pad3', 'pad4']);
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

describe('a gamepad that goes away on the set-up screen', () => {
  const at = (l: LineUp) => ON_SCREEN.map(p => l[p] && `${l[p]!.person} ${l[p]!.control}`);
  it('keeps the slot number of the ones that stay', () => {
    expect(controlsFor({ phone: false, tilt: false, pads: [1] })).toEqual(['arrows', 'wasd', 'pad2']);
  });
  it('frees its place and leaves the others alone', () => {
    const l = join(join(startLineUp('arrows'), 'pad1'), 'pad2');
    expect(at(l)).toEqual(['1 pad1', '0 arrows', '2 pad2', null]);
    expect(at(dropLostPads(l, controlsFor({ phone: false, tilt: false, pads: [1] })))).toEqual([null, '0 arrows', '2 pad2', null]);
  });
  it('changes nothing while all are there', () => { const l = join(startLineUp('arrows'), 'pad1'); expect(dropLostPads(l, DESK)).toBe(l); });
  it('gives the last person another control, the player of this device first', () => {
    const none = controlsFor({ phone: false, tilt: false, pads: [] });
    expect(at(dropLostPads(startLineUp('pad1'), none))).toEqual([null, '0 arrows', null, null]);
    expect(at(dropLostPads(join(startLineUp('pad1'), 'pad2'), none))).toEqual([null, '0 arrows', null, null]);
  });
});

it('knows the place of the player of this device, and that guests may play without them (#3327)', () => {
  const alone = startLineUp('arrows');
  expect(ownPlaceOf(alone)).toBe(2);
  const two = assign(alone, 1, 'wasd');
  expect(ownPlaceOf(assign(two, 3, 'arrows'))).toBe(3);   // moved to the other side
  expect(ownPlaceOf(assign(two, 2, 'bot'))).toBeNull();
});
