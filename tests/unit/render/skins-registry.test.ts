import { describe, expect, it } from 'vitest';
import { HEAD_SHAPES } from '../../../src/render/skins/head-shapes';
import { DEFAULT_SKIN_REF, resolveSkin } from '../../../src/render/skins/registry';

describe('HEAD_SHAPES', () => {
  it('kennt plain und bumps', () => {
    expect(HEAD_SHAPES.plain.id).toBe('plain');
    expect(HEAD_SHAPES.bumps.id).toBe('bumps');
  });
});

describe('resolveSkin', () => {
  it('löst den Standard-Skin zu Noppen ohne Teile auf', () => {
    const skin = resolveSkin(DEFAULT_SKIN_REF);
    expect(skin.headShape.id).toBe('bumps');
    expect(skin.parts).toEqual([]);
  });

  it('fällt bei unbekannter Kopfform auf bumps zurück und verwirft unbekannte Teile', () => {
    const skin = resolveSkin({ id: 'nope', parts: ['x'] });
    expect(skin.headShape.id).toBe('bumps');
    expect(skin.parts.length).toBe(0);
  });

  it('übernimmt eine bekannte Kopfform', () => {
    expect(resolveSkin({ id: 'plain', parts: [] }).headShape.id).toBe('plain');
  });
});
