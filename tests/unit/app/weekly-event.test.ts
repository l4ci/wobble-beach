import { describe, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createWeeklyEventPorts } from '../../../src/app/weekly-event';
import { createFxState } from '../../../src/fx/state';
import { createAppState } from '../../../src/game/state';
import { matchConfig } from '../../../src/game/session';
import { botEvent } from '../../../src/game/weekly-event';
import { seededRng } from '../../../src/sim/rng';

function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) }), session = app.session;
  let now = 1794787200000;
  const event = weeklyEventAt(now);
  const online = { currentEvent: vi.fn(async () => event), quick: vi.fn(), host: vi.fn() };
  const startMatch = vi.fn(), openEvent = vi.fn(), openOnline = vi.fn();
  const service = createWeeklyEventPorts({ session, now: () => now, online, startMatch, openEvent, openOnline });
  return { ...service, app, session, event, online, startMatch, openEvent, openOnline, time: (value: number) => { now = value; } };
}

describe('weekly event app admission', () => {
  it.each([0, 1, 2])('starts a bot at level %i without overwriting saved settings', level => {
    const f = setup(), saved = structuredClone(f.session.custom);
    f.session.level = (level + 1) % 3;
    const ordinaryLevel = f.session.level;
    f.ports.startBot(f.event, level);
    expect(botEvent(f.session)).toEqual(f.event);
    expect(matchConfig(f.app).level).toBe(level);
    expect(f.session.level).toBe(ordinaryLevel);
    expect(f.session.custom).toEqual(saved);
    expect(f.startMatch).toHaveBeenCalledOnce();
    expect(f.online.currentEvent).not.toHaveBeenCalled();
    expect(f.admitNewMatch()).toBe(true);
  });
  it('rejects a stale bot click and a new round, while leaving captured rules intact', () => {
    const f = setup();
    f.ports.startBot(f.event, 1);
    f.time(f.event.endsAt);
    expect(f.admitNewMatch()).toBe(false);
    f.ports.startBot(f.event, 2);
    expect(f.startMatch).toHaveBeenCalledOnce();
    expect(botEvent(f.session)).toEqual(f.event);
    expect(f.openEvent).toHaveBeenCalledTimes(2);
    const next = weeklyEventAt(f.event.endsAt);
    f.ports.startBot(next, 2);
    expect(botEvent(f.session)).toEqual(next);
    expect(f.startMatch).toHaveBeenCalledTimes(2);
  });
  it('does not block an ordinary match because of an unrelated captured bot event', () => {
    const f = setup();
    f.ports.startBot(f.event, 0); f.time(f.event.endsAt);
    f.session.mode = 'online';
    expect(f.admitNewMatch()).toBe(true);
  });
  it('offers event quick and code rooms only after a matching capability response', async () => {
    const f = setup();
    f.ports.quick(f.event); f.ports.host(f.event);
    expect(f.online.quick).not.toHaveBeenCalled(); expect(f.online.host).not.toHaveBeenCalled();
    expect(await f.ports.checkOnline()).toEqual(f.event);
    f.ports.quick(f.event); f.ports.host(f.event);
    expect(f.online.quick).toHaveBeenCalledExactlyOnceWith(f.event);
    expect(f.online.host).toHaveBeenCalledExactlyOnceWith({ mode: 'online', turbo: false, setsMode: 1, custom: f.event.rules }, f.event);
    // The event card sits on the play screen: both searches return there (#1666).
    expect(f.openOnline.mock.calls).toEqual([['play'], ['play']]);
  });
  it('invalidates prior capability after a failed probe and does not fall back to Standard', async () => {
    const f = setup();
    await f.ports.checkOnline();
    f.online.currentEvent.mockRejectedValue(new Error('Old server'));
    await expect(f.ports.checkOnline()).rejects.toThrow('Old server');
    f.ports.quick(f.event); f.ports.host(f.event);
    expect(f.online.quick).not.toHaveBeenCalled(); expect(f.online.host).not.toHaveBeenCalled();
  });
  it('requires a fresh capability and explicit new descriptor after the weekly boundary', async () => {
    const f = setup();
    await f.ports.checkOnline();
    f.time(f.event.endsAt);
    const next = weeklyEventAt(f.event.endsAt);
    f.ports.quick(f.event); f.ports.quick(next);
    expect(f.online.quick).not.toHaveBeenCalled();
    f.online.currentEvent.mockResolvedValue(next);
    await f.ports.checkOnline();
    f.ports.quick(next);
    expect(f.online.quick).toHaveBeenCalledExactlyOnceWith(next);
  });
});
