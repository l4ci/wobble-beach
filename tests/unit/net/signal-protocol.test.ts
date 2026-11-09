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
