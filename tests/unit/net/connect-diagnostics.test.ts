import { describe, expect, it } from 'vitest';
import { candidateTypeOf, newDiagnostics, summarizeConnectFailure, summarizeConnectSuccess } from '../../../src/net/connect-diagnostics';

describe('candidateTypeOf', () => {
  it.each([
    ['candidate:1 1 udp 2113937151 192.168.1.5 54321 typ host generation 0', 'host'],
    ['candidate:1 1 udp 2113937151 3f2a-b1.local 54321 typ host generation 0', 'mdns'],
    ['candidate:2 1 udp 1677729535 203.0.113.9 40000 typ srflx raddr 0.0.0.0 rport 0', 'srflx'],
    ['candidate:3 1 udp 1 203.0.113.9 40000 typ prflx', 'prflx'],
    ['candidate:4 1 udp 41885439 198.51.100.1 3478 typ relay raddr 0.0.0.0 rport 0', 'relay'],
    ['', 'unknown'],
    ['nonsense', 'unknown'],
    [undefined, 'unknown'],
  ])('%s -> %s', (line, type) => { expect(candidateTypeOf(line)).toBe(type); });
});

describe('summarizeConnectFailure', () => {
  it('names reason, role, time, state steps and candidate type counts', () => {
    const d = newDiagnostics();
    d.ice.push({ state: 'checking', atMs: 120 }, { state: 'failed', atMs: 15_000 });
    d.gathering.push({ state: 'gathering', atMs: 5 }, { state: 'complete', atMs: 900 });
    d.local.push('mdns', 'srflx', 'srflx');
    const s = summarizeConnectFailure({ ...d, reason: 'ice-failed', role: 'quick', elapsedMs: 15_000.4 });
    expect(s.title).toBe('[net] connect failed: ice-failed (quick, 15000 ms)');
    expect(s.lines).toEqual([
      'ice connection: checking @120ms -> failed @15000ms',
      'ice gathering: gathering @5ms -> complete @900ms',
      'local candidates: mdns x1, srflx x2',
      'remote candidates: none',
      'ice servers: stun x0, turn unavailable (fallback); relay candidates: local 0, remote 0',
    ]);
  });

  it('shows none for an attempt that saw nothing', () => {
    const s = summarizeConnectFailure({ ...newDiagnostics(), reason: 'signaling-closed', role: 'guest', elapsedMs: 40 });
    expect(s.lines.slice(0, 4).every(l => l.endsWith('none'))).toBe(true);
  });
});

it('summarizeConnectSuccess is one short line', () => {
  expect(summarizeConnectSuccess('guest', 'srflx')).toBe('[net] connected (guest), candidate pair: srflx');
});

it.each(['api', 'signal', 'fallback'] as const)('reports offered servers and gathered relays separately (%s), without identifiers', source => {
  const d = newDiagnostics([{ urls: 'stun:example.test' }, { urls: ['turn:relay.example:3478?transport=udp', 'turn:relay.example:3478?transport=tcp'], username: 'ephemeral-user', credential: 'derived-password' }], source);
  const before = summarizeConnectFailure({ ...d, reason: 'timeout', role: 'quick', elapsedMs: 15000 });
  expect(before.lines).toHaveLength(5);
  expect(before.lines[4]).toBe(`ice servers: stun x1, turn x1 (${source}); relay candidates: local 0, remote 0`);
  d.local.push('relay'); d.remote.push('relay', 'relay');
  const after = summarizeConnectFailure({ ...d, reason: 'timeout', role: 'quick', elapsedMs: 15000 });
  expect(after.lines[4]).toContain('relay candidates: local 1, remote 2');
  expect(after.lines.join('\n')).not.toMatch(/turn:|credential|username|relay\.example/);
});

it('makes an unavailable relay explicit even when no candidates were gathered', () => {
  const d = newDiagnostics();
  const s = summarizeConnectFailure({ ...d, reason: 'timeout', role: 'quick', elapsedMs: 15000 });
  expect(s.lines[4]).toBe('ice servers: stun x0, turn unavailable (fallback); relay candidates: local 0, remote 0');
});
