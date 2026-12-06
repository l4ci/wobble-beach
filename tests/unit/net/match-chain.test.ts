import { describe, expect, it } from 'vitest';
import { matchChain } from '../../../packages/server/src/match-digest';
import { MATCH_CHECKPOINT_STRIDE as CHAIN_STRIDE } from '@wobble/shared/protocol';
import { createMatchChain } from '../../../src/net/match-chain';
import type { InputFrame } from '../../../src/sim/types';

const f = (o: Partial<InputFrame> = {}): InputFrame => ({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null, ...o });

/** 95 ticks: three whole strides and a tail, with every field moving and the signed zeros a client can hold. */
function frames(): [InputFrame, InputFrame][] {
  const out: [InputFrame, InputFrame][] = [];
  for (let t = 0; t < 95; t++) {
    const a = f({ left: t % 7 === 0, right: t % 5 === 0, jump: t % 11 < 3, jumpPressed: t % 11 === 0, axis: t % 3 === 0 ? -0 : (t % 9) / 8 - 0.5 });
    const b = f({ dragX: t % 4 === 0 ? -0 : t % 4 === 1 ? null : 400 - t * 3.4, axis: t % 2 ? -0.0001 : 0.25 });
    out.push([a, b]);
  }
  return out;
}

/** The server's links of the same frames, as the checkpoint route expects them: 32 lowercase hex characters each. */
async function serverLinks(id: string, log: [InputFrame, InputFrame][]): Promise<string[]> {
  const buf = await matchChain(id, log.length, log, CHAIN_STRIDE);
  return Array.from({ length: buf.length / 16 }, (_, k) => buf.subarray(k * 16, k * 16 + 16).toString('hex'));
}

describe('match chain (design note 9.3)', () => {
  it('fed one frame pair at a time, gives the server links of each whole stride, -0 included', async () => {
    const log = frames(), chain = createMatchChain('tkt_A-1');
    for (const pair of log) chain.push(pair);
    const expected = await serverLinks('tkt_A-1', log);
    expect(expected).toHaveLength(3);
    expect(chain.strides).toBe(3);
    expect(await Promise.all([1, 2, 3].map(k => chain.link(k)))).toEqual(expected);
  });

  it('binds the ticket: another ticket id gives other links', async () => {
    const log = frames().slice(0, CHAIN_STRIDE), a = createMatchChain('one'), b = createMatchChain('two');
    for (const pair of log) { a.push(pair); b.push(pair); }
    expect(await a.link(1)).not.toBe(await b.link(1));
    expect(await b.link(1)).toBe((await serverLinks('two', log))[0]);
  });

  it('has no link for a stride that is not whole yet', async () => {
    const chain = createMatchChain('t');
    for (const pair of frames().slice(0, CHAIN_STRIDE - 1)) chain.push(pair);
    expect(chain.strides).toBe(0);
    expect(() => chain.link(1)).toThrow(RangeError);
  });
});
