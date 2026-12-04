import { describe, expect, it } from 'vitest';
import { weeklyEventAt } from '../../../packages/shared/src/weekly-event';
import { parseClientMsg, parseServerMsg } from '../../../packages/shared/src/protocol/signal';

describe('parseClientMsg create', () => {
  it('keeps a bare create working for old clients', () => {
    expect(parseClientMsg('{"t":"create"}')).toEqual({ t: 'create' });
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

describe('member TURN signaling', () => {
  it('accepts bounded reuse hints and refresh requests', () => {
    for (const msg of [{ t: 'turn' }, { t: 'turn', turnUser: '3600:id', request: 5 }, { t: 'join', code: 'ABCD', turnUser: '3600:id' }, { t: 'quick', build: 'b', turnUser: '3600:id' }]) {
      expect(parseClientMsg(JSON.stringify(msg))).toEqual(msg);
    }
    expect(parseClientMsg(JSON.stringify({ t: 'turn', turnUser: 'x'.repeat(129) }))).toEqual({ t: 'turn' });
  });
});

describe('weekly event signaling admission', () => {
  it('ignores unrelated playlist fields on messages that do not select a playlist', () => {
    for (const msg of [
      { t: 'join', code: 'ABCD', seat: 'mine' }, { t: 'turn', request: 1 },
      { t: 'leave' }, { t: 'match', running: false }, { t: 'event-info' },
    ]) {
      for (const playlist of [null, {}, 'unknown']) {
        expect(parseClientMsg(JSON.stringify({ ...msg, playlist }))).toEqual(msg);
      }
    }
  });
  const playlist = { kind: 'event', catalogVersion: 1, weekId: '2026-11-09', eventId: 'mini' };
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
