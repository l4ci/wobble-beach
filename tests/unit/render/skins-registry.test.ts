import { describe, expect, it } from 'vitest';
import { DEFAULT_SKIN_REF, PARTS, resolveSkin } from '../../../src/render/skins/registry';
import type { PartFrame } from '../../../src/render/skins/types';

describe('resolveSkin', () => {
  it('löst den Standard-Skin zu Noppen ohne Teile auf', () => {
    const skin = resolveSkin(DEFAULT_SKIN_REF);
    expect(skin.headShape.id).toBe('bumps');
    expect(skin.parts).toEqual([]);
  });

  it('übernimmt eine bekannte Kopfform', () => {
    expect(resolveSkin({ id: 'plain', parts: [] }).headShape.id).toBe('plain');
  });
});

describe('PARTS', () => {
  const frame = {
    x: 10, y: -20, scale: 1, rot: 0.1, gaze: 0,
    palette: { line: '#222222', base: '#ff8a3d', shade: '#cc5f1f', patch: '#ffffff' },
  } as unknown as PartFrame;

  it('enthält alle Accessoires mit gültigem Anker', () => {
    expect(Object.keys(PARTS).sort()).toEqual(['bikehelmet', 'bun', 'cap', 'chevron', 'crown', 'curls', 'fumanchu', 'goldchain', 'handlebar', 'headband', 'leatherbelt', 'lei', 'longhair', 'mohawk', 'monocle', 'napoleon', 'nerdglasses', 'overalls', 'pencil', 'pirate', 'piratebelt', 'shorthair', 'sidepart', 'soldierhelmet', 'sunglasses', 'tutu', 'vampirecape', 'walrus', 'wizard', 'pompadour', 'scarf', 'bandana', 'jumpsuit', 'spacesuit', 'biggrin', 'lipstick', 'tongue', 'lollipop', 'fangs', 'whistle', 'bowtie', 'goldmedal', 'swimring', 'stripedswimsuit', 'hawaiishirt', 'lifevest', 'herocape', 'divingmask', 'heartglasses', 'starglasses', 'glasses3d', 'skigoggles'].sort());
    for (const [id, part] of Object.entries(PARTS)) {
      expect(part.id).toBe(id);
      expect(['hair', 'head-top', 'eye-line', 'mouth', 'neck', 'body']).toContain(part.anchor);
    }
    expect(PARTS.sunglasses.anchor).toBe('eye-line');
    expect(PARTS.cap.anchor).toBe('head-top');
    expect(PARTS.headband.anchor).toBe('head-top');
    expect(PARTS.lei.anchor).toBe('neck');
  });

  for (const id of Object.keys(PARTS)) {
    it(`${id} zeichnet balanciert und ohne Transparenz`, () => {
      const names: string[] = [];
      const colors: string[] = [];
      const ctx = new Proxy({}, {
        get: (_t, op: string) => (...args: unknown[]) => { names.push(op); void args; },
        set: (_t, prop: string, v: unknown) => {
          if (prop === 'globalAlpha') throw new Error('globalAlpha gesetzt');
          if (prop === 'fillStyle' || prop === 'strokeStyle') colors.push(String(v));
          return true;
        },
      }) as unknown as CanvasRenderingContext2D;
      PARTS[id].draw(ctx, frame);
      expect(names.filter((n) => n === 'save').length).toBe(names.filter((n) => n === 'restore').length);
      expect(names.filter((n) => n === 'save').length).toBeGreaterThan(0);
      expect(names.some((n) => n === 'fill' || n === 'stroke')).toBe(true);
      expect(colors.length).toBeGreaterThan(0);
      expect(colors.some((c) => c.includes('rgba('))).toBe(false);
    });
  }
});

describe('resolveSkin mit Item-IDs', () => {
  it('löst cap:rot zu Teil cap mit Variantenfarbe auf', () => {
    const skin = resolveSkin({ id: 'bumps', parts: ['cap:rot'] });
    expect(skin.parts).toHaveLength(1);
    expect(skin.parts[0].id).toBe('cap');
    expect(skin.parts[0].tint).toEqual({ fill: '#e63946', edge: '#ac0d19' });
  });
  it('Standardteil bleibt ohne Farbe', () => {
    expect(resolveSkin({ id: 'bumps', parts: ['cap'] }).parts[0].tint).toBeUndefined();
  });
});
