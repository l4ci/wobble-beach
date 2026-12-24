import { readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import credits from '../../tools/sound-preview/src/credits.json';
import layers from '../../tools/sound-preview/src/layers.json';
import measured from '../../tools/sound-preview/src/measured.json';

const folder = new URL('../../tools/sound-preview/sounds/', import.meta.url);
const files = readdirSync(folder).filter(f => f.endsWith('.mp3'));

describe('sound preview (#2875)', () => {
  it('keeps all new sounds together under 600 KB', () => {
    expect(files.reduce((sum, f) => sum + statSync(new URL(f, folder)).size, 0)).toBeLessThan(600_000);
  });
  it('names a source page and a licence without share-alike for every recording in every file', () => {
    expect(Object.keys(layers).sort()).toEqual(files.map(f => f.slice(0, -4)).sort());
    const packs = credits.packs as Record<string, { author: string; license: string; page: string }>;
    for (const part of new Set(Object.values(layers).flat())) {
      const pack = packs[part.split('/')[0]!];
      expect(pack, part).toBeDefined();
      expect(pack!.author, part).not.toBe('');
      expect(pack!.page, part).toMatch(/^https:\/\//);
      expect(['CC0 1.0', 'Public domain', 'CC BY 4.0'], part).toContain(pack!.license);
    }
  });
  it.each(['hit', 'smash', 'net', 'wall', 'sand', 'jump', 'land'])('has at least three variations of %s', name => {
    expect(files.filter(f => new RegExp(`^${name}-\\d+\\.mp3$`).test(f)).length).toBeGreaterThanOrEqual(3);
  });
  it.each(['hitSoft', 'hitNormal', 'hitHard', 'smash', 'net', 'wall', 'sand', 'jump', 'land'] as const)('starts %s within 10 ms and stays below full scale', id => {
    expect(measured.moments[id].new.delay).toBeLessThan(10);
    expect(measured.moments[id].new.peak).toBeLessThan(-1);
  });
});
