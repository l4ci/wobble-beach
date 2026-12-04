import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The public relay must not reach internal or reserved IPv4 space (#1867). IPv6 entries are not checked here.
const compose = readFileSync('deploy/docker-compose.yml', 'utf8');
const toInt = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const denied = [...compose.matchAll(/--denied-peer-ip=(\d+\.\d+\.\d+\.\d+)-(\d+\.\d+\.\d+\.\d+)/g)]
  .map(([, from, to]) => [toInt(from!), toInt(to!)] as const);
const isDenied = (ip: string) => denied.some(([from, to]) => toInt(ip) >= from && toInt(ip) <= to);

describe('coturn denied peers', () => {
  // First and last address of each special-purpose range the relay must refuse.
  const ranges: Array<[string, string, string]> = [
    ['0.0.0.0/8', '0.0.0.0', '0.255.255.255'],
    ['10.0.0.0/8', '10.0.0.0', '10.255.255.255'],
    ['100.64.0.0/10', '100.64.0.0', '100.127.255.255'],
    ['127.0.0.0/8', '127.0.0.0', '127.255.255.255'],
    ['169.254.0.0/16', '169.254.0.0', '169.254.255.255'],
    ['172.16.0.0/12', '172.16.0.0', '172.31.255.255'],
    ['192.0.0.0/24', '192.0.0.0', '192.0.0.255'],
    ['192.168.0.0/16', '192.168.0.0', '192.168.255.255'],
    ['198.18.0.0/15', '198.18.0.0', '198.19.255.255'],
    ['240.0.0.0/4', '240.0.0.0', '255.255.255.255'],
  ];
  for (const [range, first, last] of ranges) {
    it(`denies ${range}`, () => {
      expect(isDenied(first)).toBe(true);
      expect(isDenied(last)).toBe(true);
    });
  }

  it('still allows public peers next to the reserved ranges', () => {
    for (const ip of ['192.0.1.1', '198.17.255.255', '198.20.0.0', '8.8.8.8']) expect(isDenied(ip)).toBe(false);
  });
});
