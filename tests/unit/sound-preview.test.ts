import { readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARENAS } from '../../src/config/arenas';
import credits from '../../tools/sound-preview/src/credits.json';
import layers from '../../tools/sound-preview/src/layers.json';
import measured from '../../tools/sound-preview/src/measured.json';

const folder = new URL('../../tools/sound-preview/sounds/', import.meta.url);
const files = readdirSync(folder).filter(f => f.endsWith('.mp3'));

describe('sound preview (#2875)', () => {
  const size = (name: string): number => statSync(new URL(`${name}.mp3`, folder)).size;
  it('keeps the effects, the crowd and the first three backgrounds together under 600 KB', () => {
    const later = ['bed-jungle', 'bed-snow', 'bed-canyon', 'bed-lake', 'bed-moon', 'bed-cove'];
    expect(files.map(f => f.slice(0, -4)).filter(f => !later.includes(f)).reduce((sum, f) => sum + size(f), 0)).toBeLessThan(600_000);
  });
  it.each(ARENAS)('has one background file for the arena %s, as loud as the others', arena => {
    expect(size(`bed-${arena}`)).toBeLessThan(['beach', 'city', 'stadium'].includes(arena) ? 90_000 : 64_000);
    const loudness = (measured.beds as Record<string, { loudness: number }>)[arena]!.loudness;
    expect(loudness).toBeGreaterThan(-47.5);
    expect(loudness).toBeLessThan(-43.5);
  });
  it('marks the background of the moon as made in code', () => {
    expect(layers['bed-moon' as keyof typeof layers]).toContain('synthetic');
  });
  it('names a source page and a licence without share-alike for every recording in every file', () => {
    expect(Object.keys(layers).sort()).toEqual(files.map(f => f.slice(0, -4)).sort());
    const packs = credits.packs as Record<string, { author: string; license: string; page: string }>;
    for (const part of new Set(Object.values(layers).flat())) {
      if (part === 'synthetic') continue;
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
