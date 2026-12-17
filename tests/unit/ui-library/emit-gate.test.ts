import { describe, expect, it } from 'vitest';
import { gateEmit } from '../../../tools/ui-library/emit-gate';

describe('the catalogue action log ignores state acts', () => {
  it('drops events emitted while an act runs, also after an await, and keeps the others', async () => {
    const seen: string[] = [];
    const gate = gateEmit(event => seen.push(event.name));
    gate.emit({ name: 'before' });
    await gate.quietly(async () => { gate.emit({ name: 'act' }); await Promise.resolve(); gate.emit({ name: 'act-late' }); });
    gate.emit({ name: 'after' });
    expect(seen).toEqual(['before', 'after']);
  });
  it('listens again after an act throws', async () => {
    const seen: string[] = [];
    const gate = gateEmit(event => seen.push(event.name));
    await expect(gate.quietly(() => { throw new Error('act failed'); })).rejects.toThrow('act failed');
    gate.emit({ name: 'after' });
    expect(seen).toEqual(['after']);
  });
});
