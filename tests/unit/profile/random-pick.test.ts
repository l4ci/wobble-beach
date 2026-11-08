import { describe, expect, it } from 'vitest';
import { ownedBalls, rerollPick } from '../../../src/profile/inventory';
import { DEFAULT_BALL } from '../../../src/data/balls';

const FREE = ['color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange'];
const prof = (inventory: string[], ball = DEFAULT_BALL, color: 'Orange' | 'Blau' = 'Orange') => ({ inventory: ['bumps', ...inventory], ball, color });
/** Deterministic source that walks 0, 0.2, 0.4 ... 0.8 so every pool index gets drawn. */
const walk = () => { let i = 0; return () => ((i++ * 0.2) % 1); };

describe('ownedBalls', () => {
  it('is the bought balls plus the free default, nothing locked', () => {
    expect(ownedBalls(prof([]))).toEqual([DEFAULT_BALL]);
    const list = ownedBalls(prof(['ball:white', 'ball:donut']));
    expect(list).toContain(DEFAULT_BALL); expect(list).toContain('ball:white'); expect(list).toContain('ball:donut');
    expect(list).not.toContain('ball:disco');
  });
});

describe('rerollPick', () => {
  it('draws colours from free and bought colours only', () => {
    const p = prof([...FREE, 'color:Pink']);
    const rand = walk(), seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(rerollPick({ ...p, color: 'Orange' }, 'color', rand));
    for (const c of seen) expect([...FREE.map(f => f.slice(6)), 'Pink']).toContain(c);
    expect(seen.has('Pink')).toBe(true);
  });
  it('draws balls from owned balls only', () => {
    const p = prof(['ball:white', 'ball:donut']);
    const rand = walk(), seen = new Set<string>();
    for (let i = 0; i < 40; i++) seen.add(rerollPick(p, 'ball', rand));
    expect([...seen].every(b => ownedBalls(p).includes(b as never))).toBe(true);
  });
  it('never returns the current pick when the pool has more than one entry', () => {
    const p = prof([...FREE], DEFAULT_BALL, 'Blau');
    const rand = walk();
    for (let i = 0; i < 40; i++) expect(rerollPick(p, 'color', rand)).not.toBe('Blau');
  });
  it('returns the only item of a single-item pool without looping', () => {
    expect(rerollPick(prof([]), 'ball', () => 0.5)).toBe(DEFAULT_BALL);
  });
});
