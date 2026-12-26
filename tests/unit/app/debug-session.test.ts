import { describe, expect, it, vi } from 'vitest';
import type { DebugApi } from '../../../src/app/debug-hook';
import { BUILD_ID } from '../../../src/config/build';
import { createDebugSession } from '../../../src/app/debug-session';

describe('debug session', () => {
  it('is inert without ?wbdebug=1, even when the other parameters are present', () => {
    const d = createDebugSession('?wbsignal=ws://x');
    expect([d.on, d.botSeed, d.profileChannel, d.stunOnlyIce, d.signalUrl, d.fixture()]).toEqual([false, undefined, undefined, false, null, null]);
    expect(d.build()).toBe(BUILD_ID);
  });
  it('reads the harness overrides in debug mode', () => {
    const d = createDebugSession('?wbdebug=1&wbsignal=ws://localhost:9');
    expect([d.on, d.botSeed, d.stunOnlyIce, d.signalUrl]).toEqual([true, 279, true, 'ws://localhost:9']);
    expect(d.profileChannel).toBeTypeOf('function');
    expect(createDebugSession('?wbdebug=1').stunOnlyIce).toBe(false);
  });
  it('forces the live stream on or off only in debug mode of a build with the hook (#2895)', () => {
    expect(['?wbdebug=1&wbwatch=on', '?wbdebug=1&wbwatch=off', '?wbdebug=1', '?wbwatch=on'].map(q => createDebugSession(q, false, true).watch)).toEqual([true, false, null, null]);
    expect(createDebugSession('?wbdebug=1&wbwatch=on', false, false).watch).toBeNull();
  });
  it('ignores a remote wbsignal in a release build', () => {
    const d = createDebugSession('?wbdebug=1&wbsignal=wss://evil.example', false, true);
    expect([d.on, d.stunOnlyIce, d.signalUrl]).toEqual([true, false, null]);
  });
  it('keeps loopback wbsignal targets in a release build', () => {
    for (const url of ['ws://localhost:9', 'ws://127.0.0.1:9']) {
      const d = createDebugSession(`?wbdebug=1&wbsignal=${url}`, false, true);
      expect([d.stunOnlyIce, d.signalUrl]).toEqual([true, url]);
    }
  });
  it('accepts any wbsignal in a dev build', () => {
    const d = createDebugSession('?wbdebug=1&wbsignal=wss://dev.example', true);
    expect([d.stunOnlyIce, d.signalUrl]).toEqual([true, 'wss://dev.example']);
  });
  it('attaches late members only to an installed api', () => {
    const entry = vi.fn(), on = createDebugSession('?wbdebug=1'), off = createDebugSession('');
    const target = {} as Window;
    on.attach({ addNews: entry }); expect(target.__wbDebug).toBeUndefined();
    const api = {} as DebugApi;
    on.install(api, target); on.attach({ addNews: entry });
    expect(target.__wbDebug).toBe(api); expect(api.addNews).toBe(entry);
    const inert = {} as DebugApi, other = {} as Window;
    off.install(inert, other); off.attach({ addNews: entry });
    expect(other.__wbDebug).toBeUndefined(); expect(inert.addNews).toBeUndefined();
  });
  it('keeps the build override and the match fixture until they are reset', () => {
    const d = createDebugSession('?wbdebug=1');
    d.setBuild('other'); d.setFixture('flight');
    expect([d.build(), d.fixture()]).toEqual(['other', 'flight']);
    d.setBuild(null); d.setFixture(null);
    expect([d.build(), d.fixture()]).toEqual([BUILD_ID, null]);
  });
});

describe('debug session in a build without the test hook', () => {
  it('ignores ?wbdebug=1 and installs nothing', () => {
    const d = createDebugSession('?wbdebug=1&wbsignal=ws://localhost:9', false, false);
    const target = {} as Window;
    d.install({} as DebugApi, target);
    expect([d.on, d.botSeed, d.profileChannel, d.stunOnlyIce, d.signalUrl, target.__wbDebug]).toEqual([false, undefined, undefined, false, null, undefined]);
  });
  it('installs the hook in a build with the flag', () => {
    const d = createDebugSession('?wbdebug=1', false, true);
    const target = {} as Window, api = {} as DebugApi;
    d.install(api, target);
    expect(target.__wbDebug).toBe(api);
  });
});


it('pins cosmetic scenery only in a debug build session', () => {
  expect(createDebugSession('?wbdebug=1')).toHaveProperty('scenerySeed', 279);
  expect(createDebugSession('')).toHaveProperty('scenerySeed', undefined);
  expect(createDebugSession('?wbdebug=1', false, false)).toHaveProperty('scenerySeed', undefined);
});
