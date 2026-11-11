import { describe, expect, it } from 'vitest';
import { parseClientMsg } from '../../../packages/shared/src/protocol/signal';

describe('parseClientMsg create', () => {
  it('keeps a bare create working for old clients', () => {
    expect(parseClientMsg('{"t":"create"}')).toEqual({ t: 'create' });
  });
  it('carries the host name and language', () => {
    expect(parseClientMsg('{"t":"create","name":"Volker","lang":"de"}')).toEqual({ t: 'create', name: 'Volker', lang: 'de' });
  });
  it('trims the name and strips control characters', () => {
    expect(parseClientMsg('{"t":"create","name":"  Vol\\u0000ker\\n "}')).toEqual({ t: 'create', name: 'Volker' });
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
