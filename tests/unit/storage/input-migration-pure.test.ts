import { describe, expect, it } from 'vitest';
import { migrateInputs } from '../../../src/storage/input-migration';

const desktop = { hasFine: true, hasCoarse: false, hasTilt: false };
const mobile = { hasFine: false, hasCoarse: true, hasTilt: true };
const identity = (id: string, device: unknown = 'auto') => ({ id, name: id, device, color: 'Orange' });
const raw = (v: unknown) => JSON.stringify(v);

describe('migrateInputs', () => {
  it('expands old auto, keeps concrete choices, journals before cleanup and strips only device', () => {
    const m = migrateInputs(raw({ devs: ['wasd', 'arrows'], tiltSensitivity: 8 }), raw([identity('a'), identity('b', 'arrows'), identity('c', 'tilt')]), desktop)!;
    expect(m.upToDate).toBe(false);
    expect(m.journal!.inputPreferences.version).toBe(0);
    expect(m.journal!.inputPreferences.recovery['profile:a']).toEqual(['mouse', 'wasd', 'arrows', 'gamepad']);
    expect(m.settings.inputPreferences.version).toBe(2);
    expect(m.settings.inputPreferences.choices).toEqual({ 'profile:a': ['mouse'], 'profile:b': ['arrows'], 'profile:c': ['tilt'], guest: ['wasd'] });
    expect(m.settings.tiltSensitivity).toBe(8);
    expect(m.identities).toEqual([{ id: 'a', name: 'a', color: 'Orange' }, { id: 'b', name: 'b', color: 'Orange' }, { id: 'c', name: 'c', color: 'Orange' }]);
  });

  it('keeps valid existing choices ahead of raw legacy fields', () => {
    const settings = {
      devs: ['invalid', 'arrows'],
      inputPreferences: { version: 0, choices: { 'profile:a': ['gamepad'], 'profile:b': ['auto'], 'profile:c': [] }, recovery: { 'profile:a': ['mouse'] }, deleted: [] },
    };
    const m = migrateInputs(raw(settings), raw([identity('a', 'wasd'), identity('b', 'future-input'), identity('c')]), mobile)!;
    expect(m.settings.inputPreferences.choices).toEqual({ 'profile:a': ['gamepad'], 'profile:c': ['touch'] });
  });

  it.each([{}, { devs: null }, { devs: ['invalid', 'arrows'] }])('invents no guest preference from %j', settings => {
    const m = migrateInputs(raw(settings), raw([]), desktop)!;
    expect(m.settings.inputPreferences.choices).toEqual({});
    expect(m.settings.inputPreferences.recovery).toEqual({});
  });

  it('never treats decoder defaults as a legacy profile preference', () => {
    const m = migrateInputs(raw({ devs: ['invalid', 'arrows'] }), raw([{ id: 'a', name: 'A' }, identity('b', null)]), desktop)!;
    expect(m.settings.inputPreferences.choices).toEqual({});
    expect(m.settings.inputPreferences.recovery).toEqual({});
  });

  it('writes no identities when none are stored', () => {
    expect(migrateInputs(raw({}), null, desktop)!.identities).toBeNull();
  });

  it('reduces version 1 without a journal or identity rewrite', () => {
    const settings = { inputPreferences: { version: 1, choices: { guest: ['wasd', 'arrows'] }, recovery: {}, deleted: [] } };
    const m = migrateInputs(raw(settings), raw([identity('a')]), desktop)!;
    expect(m.journal).toBeNull();
    expect(m.identities).toBeNull();
    expect(m.settings.inputPreferences.choices.guest).toEqual(['wasd']);
    expect(m.settings.inputPreferences.recovery.guest).toEqual(['wasd', 'arrows']);
  });

  it('reports version 2 as up to date', () => {
    const settings = { inputPreferences: { version: 2, choices: {}, recovery: {}, deleted: [] } };
    expect(migrateInputs(raw(settings), raw([identity('a')]), desktop)!.upToDate).toBe(true);
  });

  it.each(['{', '{}', '"x"'])('refuses an unreadable identity list %j', identities => {
    expect(migrateInputs(raw({}), identities, desktop)).toBeNull();
  });
});
