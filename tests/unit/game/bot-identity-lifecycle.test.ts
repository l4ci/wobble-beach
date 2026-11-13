import { createFxState } from '../../../src/fx/state';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppState } from '../../../src/game/state';
import { gameOver, nameOf, newGame, prepareBotIdentities, onMatchRestarted, pauseGame, startMatch, toMainMenu, matchConfig } from '../../../src/game/session';
import { pointReasonText } from '../../../src/game/hud-text';
import { matchStatusView } from '../../../src/app/match-status';
import { assignSkins } from '../../../src/game/skins';
import { stepMatch } from '../../../src/sim/match';
import { seededRng } from '../../../src/sim/rng';
import { setLang } from '../../../src/i18n';
import type { InputFrame } from '../../../src/sim/types';
import type { Profile } from '../../../src/config/types';

const idle: InputFrame = { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null };

function fixture(mode: 'bot' | 'bots' = 'bot', cosmeticSeed = 279) {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  app.session.mode = mode;
  app.session.streaks[app.session.level] = { cur: 0, best: 0 };
  const cosmetic = seededRng(cosmeticSeed);
  let serial = 0;
  const generateBot = vi.fn(() => ({ name: `Raw Bot ${++serial}-${Math.floor(cosmetic.next() * 1000)}`, skin: { id: 'plain', parts: ['cap:rot', 'roundeyes'] } }));
  const deps = { rng: seededRng(9), profileOf: () => null as Profile | null, generateBot,
    closeMenu: vi.fn(), openMenu: vi.fn(), flashControlHint: vi.fn() };
  return { app, deps, generateBot };
}
afterEach(() => setLang('de'));

describe('bot identity lifecycle', () => {
  it('adopts setup identity on first start and keeps failed starts without rerolling', () => {
    const { app, deps, generateBot } = fixture();
    prepareBotIdentities(app, generateBot); assignSkins(app, deps.profileOf);
    const name = nameOf(app, 1), skin = structuredClone(app.session.skins[1]);
    newGame(app, deps);
    expect(nameOf(app, 1)).toBe(name); expect(app.session.skins[1]).toEqual(skin);
    expect(generateBot).toHaveBeenCalledTimes(1);
    app.session.mode = '2p'; app.session.devs = ['wasd', 'wasd'];
    expect(newGame(app, deps)).toBe(false);
    expect(generateBot).toHaveBeenCalledTimes(1);
    app.session.mode = 'bot'; newGame(app, deps);
    expect(generateBot).toHaveBeenCalledTimes(2);
    expect(nameOf(app, 1)).not.toBe(name);
    toMainMenu(app, deps);
    expect(app.session.botIdentities).toEqual([null, null]);
  });
  it('creates only actual bot sides once at match start and preserves raw names', () => {
    const { app, deps, generateBot } = fixture();
    newGame(app, deps);
    expect(generateBot).toHaveBeenCalledTimes(1);
    expect(nameOf(app, 1)).toMatch(/^Raw Bot 1-/);
    expect(app.session.skins[1]).toEqual({ id: 'plain', parts: ['cap:rot', 'roundeyes'] });
    expect(nameOf(app, 0)).not.toContain('Raw Bot');
  });
  it('uses the same raw identity in announcements and accessible match status', () => {
    const { app, deps } = fixture(); newGame(app, deps);
    const name = nameOf(app, 1);
    expect(pointReasonText('ground', 1, 'bot', i => nameOf(app, i))).toContain(name);
    const status = matchStatusView(app);
    expect(status.names[1]).toBe(`Bot, ${name}, Mittel`);
    gameOver(app, 1, app.session.match.stats, { burstConfetti() {}, buzz() {}, tourRecord() {}, recordProfileGame() {}, saveStreak() {} });
    expect(app.session.hud.zoomFx!.text).toContain(name.toUpperCase());
  });
  it('keeps names/outfits through pause, sets, language and idempotent skin assignment', () => {
    const { app, deps, generateBot } = fixture('bots');
    newGame(app, deps);
    const names = [nameOf(app, 0), nameOf(app, 1)], skins = structuredClone(app.session.skins);
    app.session.match.phase = 'setend';
    pauseGame(app, deps); setLang('en'); assignSkins(app, deps.profileOf); startMatch(app, deps);
    expect(app.session.match.phase).toBe('setend');
    expect([nameOf(app, 0), nameOf(app, 1)]).toEqual(names);
    expect(app.session.skins).toEqual(skins);
    expect(generateBot).toHaveBeenCalledTimes(2);
  });
  it('rerolls once for each new match and for bots auto-restart, reapplying outfits', () => {
    const { app, deps, generateBot } = fixture('bots');
    newGame(app, deps); const first = nameOf(app, 0);
    newGame(app, deps);
    expect(generateBot).toHaveBeenCalledTimes(4);
    expect(nameOf(app, 0)).not.toBe(first);
    app.session.skins[0].parts = [];
    onMatchRestarted(app, deps);
    expect(generateBot).toHaveBeenCalledTimes(6);
    expect(app.session.skins[0].parts).toEqual(['cap:rot', 'roundeyes']);
  });
  it('Purist hides and restores the exact outfit without mutating identity or profile', () => {
    const { app, deps, generateBot } = fixture();
    const profile = { id: 'p', skin: { id: 'bumps', parts: ['lei'] }, inventory: ['bumps', 'lei'] } as Profile;
    app.session.profile = profile;
    const before = structuredClone(profile);
    newGame(app, deps); const skin = structuredClone(app.session.skins[1]);
    app.session.purist = true; assignSkins(app, deps.profileOf);
    expect(app.session.skins[1]).toEqual({ id: 'bumps', parts: [] });
    app.session.purist = false; assignSkins(app, deps.profileOf);
    expect(app.session.skins[1]).toEqual(skin);
    app.session.skins[1].parts.length = 0; assignSkins(app, deps.profileOf);
    expect(app.session.skins[1]).toEqual(skin);
    expect(profile).toEqual(before); expect(generateBot).toHaveBeenCalledTimes(1);
  });
  it('restores handshake skins when Purist is disabled online', () => {
    const { app, deps } = fixture(); app.session.mode = 'online';
    app.session.online.cosmetics[1].skin = { id: 'spiky', parts: ['crown'] };
    app.session.purist = true; assignSkins(app, deps.profileOf);
    expect(app.session.skins[1]).toEqual({ id: 'bumps', parts: [] });
    app.session.purist = false; assignSkins(app, deps.profileOf);
    expect(app.session.skins[1]).toEqual({ id: 'spiky', parts: ['crown'] });
  });
  it('human and online mode changes never inherit bots', () => {
    const { app, deps, generateBot } = fixture('bots');
    newGame(app, deps);
    app.session.mode = '2p'; app.session.devs = ['wasd', 'arrows']; newGame(app, deps);
    expect(generateBot).toHaveBeenCalledTimes(2);
    expect(nameOf(app, 0)).toBe(app.session.playerNames[0]);
    expect(app.session.skins).toEqual([{ id: 'bumps', parts: [] }, { id: 'bumps', parts: [] }]);
    app.session.mode = 'online';
    expect(nameOf(app, 1)).toBe(app.session.online.cosmetics[1].name);
    toMainMenu(app, deps);
  });
  it('cosmetic draws do not change physics, sim RNG consumption or difficulty', () => {
    const a = fixture('bots', 1), b = fixture('bots', 900);
    newGame(a.app, a.deps); newGame(b.app, b.deps);
    for (let i = 0; i < 200; i++) {
      const events = [a, b].map(f => stepMatch(f.app.session.match, matchConfig(f.app), [idle, idle], f.deps.rng));
      expect(events[0]).toEqual(events[1]);
    }
    expect(a.app.session.match).toEqual(b.app.session.match);
    expect(a.deps.rng.next()).toBe(b.deps.rng.next());
    expect(matchConfig(a.app).difficulty).toEqual(matchConfig(b.app).difficulty);
  });
});
