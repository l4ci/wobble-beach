import { describe, expect, it } from 'vitest';
import { POINT_SOUND_STYLES } from '../../../src/config/types';
import { INTERNAL, SEQUENCES, SOUNDS, liveSoundIds, soundCoverageGaps, soundGaps } from '../../../tools/ui-library/sound-catalog';

describe('sound library coverage', () => {
  it('lists every sound the audio modules export, and nothing that is gone', () => {
    expect(soundGaps(liveSoundIds(), SOUNDS, INTERNAL)).toEqual({ missing: [], stale: [], duplicateCodes: [] });
  });
  it('fails when an export is not listed', () => {
    const gaps = soundGaps([...liveSoundIds(), 'sfx.newSound'], SOUNDS, INTERNAL);
    expect(gaps.missing).toEqual(['sfx.newSound']);
  });
  it('fails when an entry names an export that no longer exists', () => {
    const gaps = soundGaps(liveSoundIds().filter(id => id !== 'sfx.gullCry'), SOUNDS, INTERNAL);
    expect(gaps.stale).toEqual(['sfx.gullCry']);
  });
  it('fails on a duplicate code', () => {
    expect(soundGaps([], [{ code: 'a', uses: [] }, { code: 'a', uses: [] }], {}).duplicateCodes).toEqual(['a']);
  });
  it('has a point and an end entry for every point-sound style', () => {
    const codes = SOUNDS.map(s => s.code);
    for (const style of POINT_SOUND_STYLES) expect(codes).toEqual(expect.arrayContaining([`point.${style}`, `end.${style}`]));
  });
  it('checks every point style and reports sequence mistakes against the catalog source', () => {
    expect(soundCoverageGaps()).toEqual([]);
    const broken = [{ id: 'hit.normal.s0', label: 'Duplicate', steps: [{ at: 0, code: 'retired' }] }];
    expect(soundCoverageGaps(SOUNDS, broken).map(gap => gap.detail)).toEqual([
      'Sound and sequence codes must be unique.', 'Unknown sound retired',
    ]);
    const missing = soundCoverageGaps(SOUNDS.filter(entry => entry.code !== 'end.bell'), SEQUENCES);
    expect(missing).toContainEqual({ kind: 'sound', key: 'tools/ui-library/sound-catalog.ts#seq.set-end', detail: 'Unknown sound end.bell' });
  });
  it('gives every sound a description and a unique code', () => {
    for (const s of SOUNDS) { expect(s.code).toMatch(/^[a-z][a-z0-9]*(\.[a-z0-9]+)*$/); expect(s.when.length).toBeGreaterThan(10); }
    expect(new Set(SOUNDS.map(s => s.code)).size).toBe(SOUNDS.length);
  });
});
