import { describe, expect, it } from 'vitest';
import type { NetMsg } from '../../../src/net/protocol';
import { switchChannel } from '../../../src/net/switch-channel';
import { handChannel } from './fake-channel';

describe('switchChannel', () => {
  it('sends over the current line and moves its listeners to the new one on swap, unsubscribe still works', () => {
    const [one, two] = [handChannel(), handChannel()];
    const sw = switchChannel(one);
    const got: NetMsg[] = [];
    const off = sw.onMessage(m => got.push(m));
    sw.send({ t: 'settled', match: 1 });
    one.deliver({ t: 'ping', n: 1 });
    sw.swap(two);
    sw.send({ t: 'leave', match: 1 });
    one.deliver({ t: 'ping', n: 2 });
    two.deliver({ t: 'ping', n: 3 });
    expect(one.sent).toEqual([{ t: 'settled', match: 1 }]);
    expect(two.sent).toEqual([{ t: 'leave', match: 1 }]);
    expect(got).toEqual([{ t: 'ping', n: 1 }, { t: 'ping', n: 3 }]);
    off();
    two.deliver({ t: 'ping', n: 4 });
    expect(got).toHaveLength(2);
  });
});
