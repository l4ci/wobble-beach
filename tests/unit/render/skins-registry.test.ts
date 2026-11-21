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
    expect(Object.keys(PARTS).sort()).toEqual([
      'santahat',
      'santabeard',
      'santaoutfit',
      'elfhat',
      'elfoutfit',
      'antlers',
      'carrotnose',
      'bikehelmet',
      'bun',
      'cap',
      'chevron',
      'crown',
      'curls',
      'fumanchu',
      'goldchain',
      'handlebar',
      'headband',
      'leatherbelt',
      'lei',
      'longhair',
      'mohawk',
      'monocle',
      'napoleon',
      'nerdglasses',
      'overalls',
      'pencil',
      'pirate',
      'piratebelt',
      'shorthair',
      'sidepart',
      'soldierhelmet',
      'sunglasses',
      'tutu',
      'vampirecape',
      'walrus',
      'wizard',
      'pompadour',
      'scarf',
      'bandana',
      'jumpsuit',
      'spacesuit',
      'biggrin',
      'lipstick',
      'tongue',
      'lollipop',
      'fangs',
      'whistle',
      'bowtie',
      'goldmedal',
      'swimring',
      'stripedswimsuit',
      'hawaiishirt',
      'lifevest',
      'herocape',
      'divingmask',
      'heartglasses',
      'starglasses',
      'glasses3d',
      'skigoggles',
      'tophat',
      'blacksuit',
      'pipe',
      'knighthelmet',
      'knightarmor',
      'robinhoodhat',
      'robinhoodtunic',
      'cowboyhat',
      'cowboyvest',
      'vikinghelmet',
      'furvest',
      'divinghelmet',
      'divingsuit',
      'chefhat',
      'apron',
      'lifeguardswimsuit',
      'ninjasuit',
      'deerstalker',
      'checkedcoat',
      'nemes',
      'goldcollar',
      'firehelmet',
      'firejacket',
      'headmirror',
      'whitecoat',
      'stethoscope',
      'kabuto',
      'samuraiarmor',
      'mummywrap',
      'mummybody',
      'aviatorcap',
      'whitescarf',
      'laurelwreath',
      'toga',
      'beeantennae',
      'beebody',
      'sombrero',
      'bobblebeanie',
      'partyhat',
      'propellercap',
      'pineapplehat',
      'beret',
      'gradcap',
      'visor',
      'halo',
      'devilhorns',
      'flowercrown',
      'froghood',
      'catears',
      'pandahood',
      'chickencomb',
      'octopushat',
      'crabclawhat',
      'giraffehorns',
      'showercap',
      'plungerhat',
      'afro',
      'pigtails',
      'mullet',
      'dreadlocks',
      'ponytail',
      'combover',
      'lionmane',
      'spikyhair',
      'eyepatch',
      'noseglasses',
      'clownnose',
      'plaster',
      'freckles',
      'snorkel',
      'camera',
      'necktie',
      'superherosuit',
      'tracksuit',
      'wetsuit',
      'tailcoat',
      'volleyballjersey',
      'glittertophat',
      'heartantennae',
      'leprechaunhat',
      'leprechaunsuit',
      'shamrockheadband',
      'bunnyears',
      'eastereggcostume',
      'chickeggshellhat',
      'bunnynose',
      'strawsunhat',
      'sunflowerhat',
      'pumpkinhead',
      'witchhat',
      'ghostsheet',
      'neckbolts',
      'batwings',
      'treestar',
      'christmassweater',
      'earmuffs',
      'skisuit',
      'penguincostume',
    ].sort());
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

describe('resolveSkin Zwischenspeicher', () => {
  it('liefert für denselben Verweis dasselbe Skin-Objekt', () => {
    const ref = { id: 'bumps', parts: ['cap:rot'] };
    expect(resolveSkin(ref)).toBe(resolveSkin(ref));
  });
  it('ein neu zugewiesener Verweis zeigt den neuen Skin', () => {
    const a = resolveSkin({ id: 'bumps', parts: ['cap:rot'] });
    const b = resolveSkin({ id: 'plain', parts: [] });
    expect(a.headShape.id).toBe('bumps');
    expect(b.headShape.id).toBe('plain');
  });
  it('rechnet neu, wenn ein Verweis an Ort und Stelle geändert wird', () => {
    const ref = { id: 'bumps', parts: ['cap'] };
    const before = resolveSkin(ref);
    ref.parts.push('cap:rot');
    const after = resolveSkin(ref);
    expect(after).not.toBe(before);
    ref.id = 'plain';
    expect(resolveSkin(ref).headShape.id).toBe('plain');
  });
  it('verändert den Verweis nicht', () => {
    const ref = Object.freeze({ id: 'bumps', parts: Object.freeze(['cap:rot']) as unknown as string[] });
    expect(() => resolveSkin(ref)).not.toThrow();
    expect(ref.parts).toEqual(['cap:rot']);
  });
});
