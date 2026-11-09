import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { guestHandshake } from '../../../src/net/handshake';
import { bufferHello } from '../../../src/net/hello-inbox';
import type { Cosmetics, NetMsg } from '../../../src/net/protocol';
import { fakeLink } from './fake-channel';

const COS: Cosmetics = { name: 'Gasti', color: 'Blau', skin: { id: 'stripes', parts: [] }, ball: 'ball:logo', country: 'XX', level: null };
const RULES: RuleInputs = { mode: 'online', custom: { ...CUSTOM_DEFAULT }, turbo: false, setsMode: 3 };
const hello = (seed: number): NetMsg => ({ t: 'hello', build: 'aaa', rules: RULES, seed, daytime: 'noon', seasons: [], cosmetics: { ...COS, name: 'Hosti' } });

describe('bufferHello', () => {
  it('hands a hello that arrived before anyone listened to the next listener', async () => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 });
    const inbox = bufferHello(link.ends[1]);
    link.ends[0].send(hello(5));
    link.advance(); link.advance();
    const guest = guestHandshake({ channel: inbox.channel, build: 'aaa', cosmetics: COS });
    const preview = await guest.preview;
    expect(preview.seed).toBe(5);
    inbox.dispose();
  });
  it('keeps only the latest hello and hands each out once', () => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 });
    const inbox = bufferHello(link.ends[1]);
    for (const s of [1, 2]) link.ends[0].send(hello(s));
    link.advance(); link.advance();
    const seen: NetMsg[] = [];
    inbox.channel.onMessage(m => seen.push(m));
    inbox.channel.onMessage(m => seen.push(m));
    expect(seen.map(m => m.t === 'hello' && m.seed)).toEqual([2]);
  });
  it('ignores everything but hello and can be cleared', () => {
    const link = fakeLink({ seed: 1, minLatency: 1, maxLatency: 1, jitter: 0 });
    const inbox = bufferHello(link.ends[1]);
    link.ends[0].send({ t: 'ping', n: 0 }); link.ends[0].send(hello(7));
    link.advance(); link.advance();
    inbox.clear();
    const seen: NetMsg[] = [];
    inbox.channel.onMessage(m => seen.push(m));
    expect(seen).toEqual([]);
  });
});
