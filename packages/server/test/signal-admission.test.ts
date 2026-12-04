import { describe, expect, it } from 'vitest';
import { SIGNAL_SOCKET_PRESSURE_PER_IP } from '../src/config';
import { createSignalAdmission, type SignalAdmission } from '../src/signal-admission';

/** Admits one socket for `owner` the way the route does: check, reserve, upgrade. Returns its close. */
function open(admission: SignalAdmission, owner: string): () => void {
  if (!admission.allows(owner)) throw new Error(`refused ${owner}`);
  const release = admission.reserve(owner);
  const close = admission.upgraded();
  return () => { close(); release(); };
}

describe('signal socket admission', () => {
  it('refuses an owner at its cap and admits it again after one of its sockets closed', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 100, signalSocketsPerIp: 2 });
    const first = open(a, 'a');
    open(a, 'a');
    expect(a.allows('a')).toBe(false);
    expect(a.allows('b')).toBe(true);
    first();
    expect(a.allows('a')).toBe(true);
  });

  it('counts a pending reservation towards the owner cap before the upgrade', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 100, signalSocketsPerIp: 2 });
    a.reserve('a');
    const release = a.reserve('a');
    expect(a.allows('a')).toBe(false);
    release();
    expect(a.allows('a')).toBe(true);
  });

  it('releases a reservation once only', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 100, signalSocketsPerIp: 2 });
    a.reserve('a');
    const release = a.reserve('a');
    release();
    release();
    expect(a.allows('a')).toBe(true);
    a.reserve('a');
    expect(a.allows('a')).toBe(false);
  });

  it('refuses every owner at the total cap and admits again after a close', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 2, signalSocketsPerIp: 50 });
    const first = open(a, 'a');
    open(a, 'b');
    expect(a.allows('c')).toBe(false);
    first();
    expect(a.allows('c')).toBe(true);
  });

  it('counts only upgraded sockets towards the total, and each close once only', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 2, signalSocketsPerIp: 50 });
    for (let i = 0; i < 5; i++) a.reserve(`p${i}`);
    expect(a.allows('c')).toBe(true);
    const close = a.upgraded();
    a.upgraded();
    expect(a.allows('c')).toBe(false);
    close();
    close();
    expect(a.allows('c')).toBe(true);
    a.upgraded();
    expect(a.allows('c')).toBe(false);
  });

  it('drops the owner cap to the pressure cap at the high-water mark and restores it below', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 10, signalSocketsPerIp: 50 });
    const closes = Array.from({ length: 7 }, () => open(a, 'big'));
    for (let i = 0; i < SIGNAL_SOCKET_PRESSURE_PER_IP; i++) open(a, 'small');
    // 9 of 10 open: above 80%, so 'big' and 'small' are at or over the pressure cap, a newcomer is not.
    expect(a.allows('big')).toBe(false);
    expect(a.allows('small')).toBe(false);
    expect(a.allows('new')).toBe(true);
    closes[0]!(); closes[1]!();
    // 7 of 10: below the mark, the ordinary cap applies again.
    expect(a.allows('big')).toBe(true);
    expect(a.allows('small')).toBe(true);
  });

  it('keeps a lower ordinary owner cap under pressure', () => {
    const a = createSignalAdmission({ signalSocketsTotal: 10, signalSocketsPerIp: 1 });
    for (let i = 1; i <= 8; i++) open(a, `o${i}`);
    expect(a.allows('o1')).toBe(false);
    expect(a.allows('o9')).toBe(true);
  });
});
