import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { CUSTOM_DEFAULT, type RuleInputs } from '../../../src/config/rules';
import { onlineMatch } from '../../../src/game/online-match';
import { reactionsAvailable, sendLocalReaction } from '../../../src/game/reaction-actions';
import { createAppState } from '../../../src/game/state';
import type { HandshakeResult } from '../../../src/net/handshake';
import type { Cosmetics } from '../../../src/net/protocol';
import { checksumMatch } from '../../../src/sim/checksum';
import { seededRng } from '../../../src/sim/rng';
import { handChannel } from '../net/fake-channel';

const RULES: RuleInputs = { mode: 'online', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT } };
const cos = (name: string, color: string): Cosmetics => ({ name, color, skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null });
const HS: HandshakeResult = { rules: RULES, seed: 4242, daytime: 'noon', seasons: [], maxPredictionTicks: 8, delay: 3, cosmetics: [cos('Hanna', 'Orange'), cos('Gus', 'Blau')] };

function rig(side: 0 | 1 = 0) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const channel = handChannel(), clock = { ms: 0 };
  onlineMatch(app).start({ result: HS, side, channel, build: 'b', now: () => clock.ms });
  return { app, channel, clock, shown: (s: 0 | 1) => app.session.reactions.bubble(s, clock.ms)?.id ?? null };
}
const react = (id: string, match = HS.seed) => ({ t: 'react', match, id }) as never;

describe('online reactions', () => {
  it('a reaction from the peer shows above the peer\'s side, for either local side', () => {
    const host = rig(0); host.channel.deliver(react('wave'));
    expect(host.shown(1)).toBe('wave'); expect(host.shown(0)).toBeNull();
    const guest = rig(1); guest.channel.deliver(react('laugh'));
    expect(guest.shown(0)).toBe('laugh'); expect(guest.shown(1)).toBeNull();
  });

  it('a flood of 10 messages in one second shows only what the gate allows (2 free, then a lockout)', () => {
    const t = rig();
    const seen: string[] = [];
    const ids = ['wave', 'laugh', 'sad', 'thumbs', 'target', 'handshake', 'wave', 'laugh', 'sad', 'thumbs'];
    ids.forEach((id, i) => { t.clock.ms = i * 100; t.channel.deliver(react(id)); seen.push(t.shown(1)!); });
    // sends 1 to 3 pass (the third starts the 2 s lockout); the other seven are refused and the third bubble stays
    expect(seen).toEqual(['wave', 'laugh', 'sad', 'sad', 'sad', 'sad', 'sad', 'sad', 'sad', 'sad']);
  });

  it('drops a message of another match, an unknown id never reaches the handler', () => {
    const t = rig();
    t.channel.deliver(react('wave', 1));
    expect(t.shown(1)).toBeNull();
  });

  it('purist mode ignores incoming reactions', () => {
    const t = rig();
    t.app.session.purist = true;
    t.channel.deliver(react('wave'));
    expect(t.shown(1)).toBeNull();
  });

  it('a local send passes the gate, shows on the own side and goes out as a react message only', () => {
    const t = rig(1);
    t.app.session.match.phase = 'play';
    const before = t.channel.sent.length;
    expect(sendLocalReaction(t.app, 0, 'thumbs', 0)).toBe(true);
    expect(t.shown(1)).toBe('thumbs');   // the local player is side 1
    expect(t.channel.sent.slice(before)).toEqual([{ t: 'react', match: HS.seed, id: 'thumbs' }]);
  });

  it('purist mode sends nothing', () => {
    const t = rig();
    t.app.session.match.phase = 'play';
    t.app.session.purist = true;
    const before = t.channel.sent.length;
    expect(reactionsAvailable(t.app)).toBe(false);
    expect(sendLocalReaction(t.app, 0, 'thumbs', 0)).toBe(false);
    expect(t.channel.sent.length).toBe(before);
  });

  it('reactions never touch the simulation state or its checksum', () => {
    const t = rig();
    t.app.session.match.phase = 'play';
    const sum = checksumMatch(t.app.session.match), snapshot = JSON.stringify(t.app.session.match);
    t.channel.deliver(react('wave'));
    sendLocalReaction(t.app, 0, 'sad', 0);
    expect(checksumMatch(t.app.session.match)).toBe(sum);
    expect(JSON.stringify(t.app.session.match)).toBe(snapshot);
  });
});
