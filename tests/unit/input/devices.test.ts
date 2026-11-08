import { describe, expect, it } from 'vitest';
import type { Device } from '../../../src/config/types';
import { devOf, mousePlayer, pointerControlled, usesKeys, tiltTapSide, usesTilt, usesTouch, type DeviceEnv } from '../../../src/input/devices';

function env(devs: [Device, Device], bots: [boolean, boolean], two: boolean): DeviceEnv {
  return { devs, isBot: i => bots[i], twoHumans: () => two };
}

describe('devices', () => {
  it('devOf returns the configured device', () => {
    expect(devOf(env(['auto', 'arrows'], [false, true], false), 1)).toBe('arrows');
  });
  it('usesKeys: auto shares keys for both sets with one human', () => {
    const e = env(['auto', 'arrows'], [false, true], false);
    expect(usesKeys(e, 0, 'wasd')).toBe(true);
    expect(usesKeys(e, 0, 'arrows')).toBe(true);
    expect(usesKeys(e, 1, 'arrows')).toBe(false); // bot
  });
  it('usesKeys: auto only claims keys for player 0 with two humans', () => {
    const e = env(['auto', 'auto'], [false, false], true);
    expect(usesKeys(e, 0, 'wasd')).toBe(true);
    expect(usesKeys(e, 1, 'wasd')).toBe(false);
  });
  it('usesKeys: explicit set matches only that set', () => {
    const e = env(['wasd', 'arrows'], [false, false], true);
    expect(usesKeys(e, 0, 'wasd')).toBe(true);
    expect(usesKeys(e, 0, 'arrows')).toBe(false);
    expect(usesKeys(e, 1, 'arrows')).toBe(true);
  });
  it('usesTouch: true for touch or auto, false for bots', () => {
    expect(usesTouch(env(['touch', 'auto'], [false, false], true), 0)).toBe(true);
    expect(usesTouch(env(['wasd', 'auto'], [false, false], true), 0)).toBe(false);
    expect(usesTouch(env(['auto', 'auto'], [false, true], false), 1)).toBe(false);
  });
  it('mousePlayer: -1 when none, index otherwise', () => {
    expect(mousePlayer(env(['wasd', 'arrows'], [false, false], true))).toBe(-1);
    expect(mousePlayer(env(['auto', 'arrows'], [false, true], false))).toBe(0);
    expect(mousePlayer(env(['auto', 'auto'], [false, false], true))).toBe(-1);
    expect(mousePlayer(env(['wasd', 'mouse'], [false, false], true))).toBe(1);
    expect(mousePlayer(env(['mouse', 'mouse'], [true, false], true))).toBe(1);
  });
});

describe('devices: gamepad overlay', () => {
  it('pad side resolves to gamepad and claims no keys, touch or mouse', () => {
    const e: DeviceEnv = { ...env(['auto', 'auto'], [false, false], true), pad: i => i === 0 };
    expect(devOf(e, 0)).toBe('gamepad');
    expect(devOf(e, 1)).toBe('auto');
    expect(usesKeys(e, 0, 'wasd')).toBe(false);
    expect(usesTouch(e, 0)).toBe(false);
    expect(mousePlayer(e)).toBe(-1);
  });
  it('bots ignore the pad overlay', () => {
    const e: DeviceEnv = { ...env(['auto', 'auto'], [true, false], false), pad: () => true };
    expect(devOf(e, 0)).toBe('auto');
  });
  describe('pointerControlled', () => {
    it('false for keys and gamepad humans, bots', () => {
      expect(pointerControlled(env(['wasd', 'arrows'], [false, false], true))).toBe(false);
      expect(pointerControlled(env(['wasd', 'auto'], [false, true], false))).toBe(false);
      expect(pointerControlled({ ...env(['auto', 'auto'], [false, false], true), pad: () => true })).toBe(false);
    });
    it('true for mouse, touch or auto on any human side', () => {
      expect(pointerControlled(env(['mouse', 'arrows'], [false, true], false))).toBe(true);
      expect(pointerControlled(env(['wasd', 'touch'], [false, false], true))).toBe(true);
      expect(pointerControlled(env(['auto', 'auto'], [false, true], false))).toBe(true);
    });
    it('a bot on a pointer device does not count', () => {
      expect(pointerControlled(env(['wasd', 'mouse'], [false, true], false))).toBe(false);
    });
  });
});

describe('devices: tilt (#132)', () => {
  it('usesTilt wahr, usesTouch falsch für eine Tilt-Seite', () => {
    const e = env(['tilt', 'auto'], [false, true], false);
    expect(usesTilt(e, 0)).toBe(true);
    expect(usesTouch(e, 0)).toBe(false);
    expect(pointerControlled(e)).toBe(true);
  });
  it('Bots nutzen nie Tilt', () => {
    expect(usesTilt(env(['tilt', 'tilt'], [false, true], false), 1)).toBe(false);
  });
  it('lokaler 2-Spieler-Modus: tilt verhält sich wie touch', () => {
    const e = { ...env(['tilt', 'touch'], [false, false], true), localCoop: () => true };
    expect(devOf(e, 0)).toBe('touch');
    expect(usesTilt(e, 0)).toBe(false);
    expect(usesTouch(e, 0)).toBe(true);
  });
  it('verweigerte Berechtigung: tilt fällt auf touch zurück', () => {
    const e = { ...env(['tilt', 'auto'], [false, true], false), tiltDenied: () => true };
    expect(devOf(e, 0)).toBe('touch');
    expect(usesTouch(e, 0)).toBe(true);
  });
  it('Turnier (zwei Menschen, aber nicht lokal-coop): tilt steuert die gewählte Seite', () => {
    const e = { ...env(['touch', 'tilt'], [false, false], true), localCoop: () => false };
    expect(devOf(e, 1)).toBe('tilt');
    expect(usesTilt(e, 1)).toBe(true);
    expect(usesTilt(e, 0)).toBe(false);
  });
  it('Turnier: beide Seiten tilt teilen den Sensor nicht, Seite 2 fällt auf touch', () => {
    const e = { ...env(['tilt', 'tilt'], [false, false], true), localCoop: () => false };
    expect(usesTilt(e, 0)).toBe(true);
    expect(devOf(e, 1)).toBe('touch');
  });
  it('Turnier-Tipp: nur die Hälfte der Tilt-Seite springt, Sensor steuert nur diese Seite', () => {
    const e = { ...env(['touch', 'tilt'], [false, false], true), localCoop: () => false };
    expect(tiltTapSide(e, true)).toBe(-1);
    expect(tiltTapSide(e, false)).toBe(1);
    expect(tiltTapSide(env(['tilt', 'auto'], [false, true], false), false)).toBe(0);
  });
});


describe('independent input selection', () => {
  it('keeps selected keyboard available while an idle connected gamepad owns the side', () => {
    const e = {
      ...env(['wasd', 'arrows'], [false, true], false),
      selection: () => ['wasd', 'gamepad'] as const,
      pad: () => true,
    };
    expect(usesKeys(e, 0, 'wasd')).toBe(true);
  });
  it('keeps explicit two-human assignments and does not silently convert tilt conflicts', () => {
    const e: DeviceEnv = {
      ...env(['tilt', 'tilt'], [false, false], true),
      localCoop: () => true,
      selection: () => ['wasd', 'arrows'],
    };
    expect(usesKeys(e, 0, 'wasd')).toBe(false);
    expect(devOf(e, 0)).toBe('tilt');
    expect(devOf(e, 1)).toBe('tilt');
    expect(usesTouch(e, 1)).toBe(false);
    expect(devOf({ ...e, tiltDenied: () => true }, 1)).toBe('touch');
  });

  it('counts only the active device as the solo player input, so a key set outside it is ignored', () => {
    const wasd = { ...env(['wasd', 'wasd'], [false, true], false), selection: () => ['wasd'] as const };
    expect(usesKeys(wasd, 0, 'wasd')).toBe(true);
    expect(usesKeys(wasd, 0, 'arrows')).toBe(false);
    const arrows = { ...wasd, selection: () => ['arrows'] as const };
    expect(usesKeys(arrows, 0, 'arrows')).toBe(true);
    expect(usesKeys(arrows, 0, 'wasd')).toBe(false);
  });

});
