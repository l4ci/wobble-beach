import { describe, expect, it } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { createScreenRoutes } from '../../../src/app/screen-routes';

describe('match route prerequisites', () => {
  function setup() {
    const app = createAppState({ rng: seededRng(1), ballStyleCount: 4 });
    app.session.mode = 'bot'; app.session.match.phase = 'play'; app.session.matchIdentity = 8;
    let identity: number | undefined = 8;
    const deps = { session: app.session, entryIdentity: () => identity, settings: { target: () => null } } as unknown as Parameters<typeof createScreenRoutes>[0];
    return { app, routes: createScreenRoutes(deps), oldSession: () => { identity = 7; } };
  }
  it('requires Leave/Stay for an older match entry even when its mode and hash match the current game', () => {
    const f = setup(), url = new URL('https://game.test/de/#/match/bot');
    expect(f.routes.requiresLeave(url)).toBe(false);
    f.oldSession();
    expect(f.routes.requiresLeave(url)).toBe(true);
  });
  it('keeps settings safe over a live match and permits leaving a finished result', () => {
    const f = setup();
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/settings'))).toBe(false);
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(true);
    f.app.session.match.phase = 'over';
    expect(f.routes.requiresLeave(new URL('https://game.test/de/#/credits'))).toBe(false);
  });
});
