import { describe, expect, it } from 'vitest';
import { weeklyEventAt } from '../../../packages/shared/src/weekly-event';
import { parseClientMsg, parseServerMsg } from '../../../packages/shared/src/protocol/signal';
import { parseWatchServerMsg } from '../../../packages/shared/src/protocol/watch';

describe('parseClientMsg create', () => {
  it('keeps a bare create working for old clients', () => {
    expect(parseClientMsg('{"t":"create"}')).toEqual({ t: 'create' });
    expect(parseClientMsg('{"t":"create","playtest":true}')).toEqual({ t: 'create', playtest: true });
    expect(parseClientMsg('{"t":"create","playtest":1}')).toBeNull();
  });
  it('carries the host name and language', () => {
    expect(parseClientMsg('{"t":"create","name":"Volker","lang":"de"}')).toEqual({ t: 'create', name: 'Volker', lang: 'de' });
  });
  it('carries a bounded TURN reuse hint while dropping invalid optional hints', () => {
    for (const turnUser of ['3600:id', 'x'.repeat(128)]) {
      const msg = { t: 'create', name: 'Volker', lang: 'de', turnUser };
      expect(parseClientMsg(JSON.stringify(msg))).toEqual(msg);
    }
    for (const turnUser of ['', 'x'.repeat(129), 7, null]) {
      expect(parseClientMsg(JSON.stringify({ t: 'create', turnUser }))).toEqual({ t: 'create' });
    }
  });
  it('trims the name and strips control characters', () => {
    expect(parseClientMsg('{"t":"create","name":"  Vol\\u0000ker\\n "}')).toEqual({ t: 'create', name: 'Volker' });
  });
  it('1864 removes every bidi embedding, override and isolate control while keeping ordinary Unicode', () => {
    for (const code of [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069]) {
      const control = String.fromCharCode(code);
      expect(parseClientMsg(JSON.stringify({ t: 'create', name: `É${control}لي` }))).toEqual({ t: 'create', name: 'Éلي' });
      expect(parseClientMsg(JSON.stringify({ t: 'create', name: control }))).toEqual({ t: 'create' });
    }
  });
  it('drops bad name and lang but still creates', () => {
    expect(parseClientMsg('{"t":"create","name":7,"lang":"fr"}')).toEqual({ t: 'create' });
    expect(parseClientMsg(`{"t":"create","name":"${'x'.repeat(19)}"}`)).toEqual({ t: 'create' });
    expect(parseClientMsg('{"t":"create","name":"  \\u0001 "}')).toEqual({ t: 'create' });
  });
});

describe('parseClientMsg join seat', () => {
  it('keeps a join without a seat working for old clients', () => {
    expect(parseClientMsg('{"t":"join","code":"ABCD"}')).toEqual({ t: 'join', code: 'ABCD' });
  });
  it('carries the seat token and drops one that is not a short string', () => {
    expect(parseClientMsg('{"t":"join","code":"ABCD","seat":"tok"}')).toEqual({ t: 'join', code: 'ABCD', seat: 'tok' });
    expect(parseClientMsg('{"t":"join","code":"ABCD","seat":7}')).toEqual({ t: 'join', code: 'ABCD' });
    expect(parseClientMsg(`{"t":"join","code":"ABCD","seat":"${'x'.repeat(65)}"}`)).toEqual({ t: 'join', code: 'ABCD' });
  });
});

describe('parseClientMsg match', () => {
  it('takes a boolean running and nothing else', () => {
    expect(parseClientMsg('{"t":"match","running":true}')).toEqual({ t: 'match', running: true });
    expect(parseClientMsg('{"t":"match","running":"yes"}')).toBeNull();
    expect(parseClientMsg('{"t":"match"}')).toBeNull();
  });
});

describe('live watching messages (#2895)', () => {
  const inputs = { t: 'watch-inputs', from: 60, n: 60, body: '=*60', sum: 5 }, check = { t: 'watch-check', from: 0, n: 120, digest: 'a'.repeat(64) };
  it('takes the inputs and the checksum of a player as sent', () => {
    for (const msg of [inputs, check]) expect(parseClientMsg(JSON.stringify(msg))).toEqual(msg);
  });
  it('refuses a part out of range, a bad digest and a field that is not listed', () => {
    for (const msg of [{ ...inputs, n: 601 }, { ...inputs, n: 0 }, { ...inputs, from: -1 }, { ...inputs, body: '' }, { ...check, digest: 'A'.repeat(64) }, { ...check, sum: -1 }, { ...inputs, code: 'ABCD' }]) {
      expect(parseClientMsg(JSON.stringify(msg))).toBeNull();
    }
  });
  it('reads what the server asks', () => {
    for (const msg of [{ t: 'watch', key: 'k', on: false }, { t: 'watch', key: 'k', on: true, as: 'inputs', from: 0 }, { t: 'watch', key: 'k', on: true, as: 'check', from: 60 }]) expect(parseServerMsg(JSON.stringify(msg))).toEqual(msg);
    expect(parseServerMsg('{"t":"watch","on":true}')).toBeNull();
    for (const as of [undefined, 'both']) expect(parseServerMsg(JSON.stringify({ t: 'watch', key: 'k', on: true, as, from: 0 }))).toBeNull();
  });
  it('reads the end of a match, with a rematch only after one that is over', () => {
    const end = (over: object) => parseWatchServerMsg(JSON.stringify({ t: 'end', ...over }));
    expect(end({ reason: 'over', rematch: true })).toEqual({ t: 'end', reason: 'over', rematch: true });
    expect(end({ reason: 'over', rematch: 'yes' })).toEqual({ t: 'end', reason: 'over' });
    expect(end({ reason: 'unavailable', rematch: true })).toEqual({ t: 'end', reason: 'unavailable' });
  });
});

describe('member TURN signaling', () => {
  it('accepts bounded reuse hints and refresh requests', () => {
    for (const msg of [{ t: 'turn' }, { t: 'turn', turnUser: '3600:id', request: 5 }, { t: 'join', code: 'ABCD', turnUser: '3600:id' }, { t: 'quick', build: 'b', turnUser: '3600:id' }]) {
      expect(parseClientMsg(JSON.stringify(msg))).toEqual(msg);
    }
    expect(parseClientMsg(JSON.stringify({ t: 'turn', turnUser: 'x'.repeat(129) }))).toEqual({ t: 'turn' });
  });
});

describe('weekly event signaling admission', () => {
  it('refuses a playlist key on messages that do not select a playlist (#2475)', () => {
    for (const msg of [
      { t: 'join', code: 'ABCD', seat: 'mine' }, { t: 'turn', request: 1 },
      { t: 'leave' }, { t: 'match', running: false }, { t: 'event-info' },
    ]) {
      for (const playlist of [null, {}, 'unknown']) {
        expect(parseClientMsg(JSON.stringify({ ...msg, playlist }))).toBeNull();
      }
    }
  });
  const playlist = { kind: 'event', catalogVersion: 2, weekId: '2026-11-09', eventId: 'mini' };
  it('does not silently downgrade an invalid event selector to Standard', () => {
    for (const t of ['create', 'quick', 'playlist']) {
      expect(parseClientMsg(JSON.stringify({ t, build: 'abcdef123456', playlist: null }))).toBeNull();
      expect(parseClientMsg(JSON.stringify({ t, build: 'abcdef123456', playlist: { ...playlist, catalogVersion: 99 } }))).toBeNull();
    }
  });
});


describe('weekly event wire contract', () => {
  const event = weeklyEventAt(Date.parse('2026-11-14T12:00:00Z'));
  const identity = { kind: event.kind, catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId };
  it('parses capability and host renewal requests', () => {
    expect(parseClientMsg('{"t":"event-info"}')).toEqual({ t: 'event-info' });
    expect(parseClientMsg(JSON.stringify({ t: 'playlist', playlist: event }))).toEqual({ t: 'playlist', playlist: identity });
    expect(parseClientMsg('{"t":"playlist"}')).toBeNull();
  });
  it('a playtest search names itself, never beside an event and only as true (#2982)', () => {
    const quick = (over: object) => parseClientMsg(JSON.stringify({ t: 'quick', build: 'a', ...over }));
    expect(quick({ playtest: true })).toEqual({ t: 'quick', build: 'a', playtest: true });
    expect(quick({})).toEqual({ t: 'quick', build: 'a' });
    for (const bad of [{ playtest: false }, { playtest: 1 }, { playtest: true, playlist: event }]) expect(quick(bad), JSON.stringify(bad)).toBeNull();
  });
  it('keeps only canonical selector fields on create and quick', () => {
    expect(parseClientMsg(JSON.stringify({ t: 'create', playlist: event }))).toEqual({ t: 'create', playlist: identity });
    expect(parseClientMsg(JSON.stringify({ t: 'quick', build: 'a', playlist: event }))).toEqual({ t: 'quick', build: 'a', playlist: identity });
    for (const playlist of [null, {}, { ...identity, kind: 'standard' }, { ...identity, eventId: 'unknown' }, { ...identity, weekId: '2026-11-10' }]) {
      expect(parseClientMsg(JSON.stringify({ t: 'quick', build: 'a', playlist }))).toBeNull();
    }
  });
  it('validates complete canonical descriptors and requires server time on event responses', () => {
    for (const t of ['room', 'joined', 'peer-joined', 'event-info', 'playlist']) {
      const msg = { t, code: 'ABCD', role: 'guest', playlist: event, serverTime: event.startsAt };
      expect(parseServerMsg(JSON.stringify(msg))).toEqual(msg);
      expect(parseServerMsg(JSON.stringify({ ...msg, serverTime: undefined }))).toBeNull();
      expect(parseServerMsg(JSON.stringify({ ...msg, playlist: identity }))).toBeNull();
      expect(parseServerMsg(JSON.stringify({ ...msg, playlist: { ...event, endsAt: event.endsAt + 1 } }))).toBeNull();
      expect(parseServerMsg(JSON.stringify({ ...msg, playlist: { ...event, rules: { ...event.rules, gravity: 99 } } }))).toBeNull();
    }
  });
});

describe('parseServerMsg ranked-other', () => {
  it('2926 takes yes or no and nothing else', () => {
    for (const waiting of [true, false]) expect(parseServerMsg(JSON.stringify({ t: 'ranked-other', waiting }))).toEqual({ t: 'ranked-other', waiting });
    for (const bad of [{}, { waiting: 1 }, { waiting: 'classic' }]) expect(parseServerMsg(JSON.stringify({ t: 'ranked-other', ...bad }))).toBeNull();
  });
});
