import { describe, expect, it } from 'vitest';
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
  it('keeps the build override and the match fixture until they are reset', () => {
    const d = createDebugSession('?wbdebug=1');
    d.setBuild('other'); d.setFixture('flight');
    expect([d.build(), d.fixture()]).toEqual(['other', 'flight']);
    d.setBuild(null); d.setFixture(null);
    expect([d.build(), d.fixture()]).toEqual([BUILD_ID, null]);
  });
});
