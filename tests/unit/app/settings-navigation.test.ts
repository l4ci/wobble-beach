import { describe, expect, it, vi } from 'vitest';
import { createSettingsNavigation, type SettingsNavigationState } from '../../../src/app/navigation/settings-navigation';
import { matchLiveness } from '../../../src/game/match-liveness';
import type { OnlinePhase } from '../../../src/config/online-view';
import type { SettingsReturnTarget, SettingsOriginScreen } from '../../../src/ui/settings-return';

/** The session fields settings-ui reads, flat; `deps.state()` derives the snapshot the way settings-ui does. */
type RawState = Omit<SettingsNavigationState, 'match' | 'online'> & { phase: string; online: SettingsNavigationState['online'] & { paused: boolean } };
const snapshot = (s: RawState): SettingsNavigationState => ({
  ...s, online: { runner: s.online.runner, roomCode: s.online.roomCode, phase: s.online.phase, controlLocked: s.online.controlLocked },
  match: matchLiveness({ mode: s.mode, pausedFrom: null, match: { phase: s.phase }, online: { phase: s.online.phase as OnlinePhase, pauseLocal: s.online.paused ? 'menu' : null } }),
});

function fixture() {
  const state: RawState = { menuVisible: true, visibleScreen: 'm-step1', tournamentVisible: false, mode: 'bot', phase: 'idle', matchIdentity: 1, profileIdentity: {}, online: {runner: null, roomCode: '', phase: 'idle', paused: false, controlLocked: false} };
  let token: SettingsReturnTarget | null = null;
  const show = vi.fn((target: SettingsReturnTarget) => { token = target; state.menuVisible = true; state.visibleScreen = 'm-settings'; });
  const retarget = vi.fn((target: SettingsReturnTarget) => { token = target; });
  const clear = vi.fn(() => { token = null; });
  const pauseGame = vi.fn(() => { if (state.mode === 'online') state.online.paused = true; else state.phase = 'paused'; });
  const deps = {state: () => snapshot(state), settings: {target: () => token, show, retarget, clear}, pauseGame, releaseInputs: vi.fn(), suspendTournament: vi.fn(), restore: vi.fn(), yieldToCurrent: vi.fn()};
  return {state, deps, nav: createSettingsNavigation(deps), token: () => token};
}

describe('settings navigation', () => {
  it.each<SettingsOriginScreen>(['m-step1','m-sub','m-step2','m-tour','m-online','m-online-status'])('restores %s without rebuilding source', screen => {
    const f = fixture(); f.state.visibleScreen = screen; f.state.online.roomCode = 'ROOM';
    expect(f.nav.showSettings()).toBe(true);
    const target = f.token()!; expect(target).toMatchObject({kind: 'screen', screen});
    f.nav.returnFromSettings(target);
    expect(f.deps.restore).toHaveBeenCalledExactlyOnceWith(target);
    expect(f.deps.pauseGame).not.toHaveBeenCalled();
    expect(f.state.online.roomCode).toBe('ROOM'); expect(f.token()).toBeNull();
  });
  it('captures once through the nested profile Konto tab and ignores repeated open', () => {
    const f = fixture(); f.nav.showSettings(); const target = f.token(); f.state.visibleScreen = 'm-profile';
    expect(f.nav.showSettings()).toBe(false); f.nav.syncLifecycle(); expect(f.token()).toBe(target);
    expect(f.deps.settings.show).toHaveBeenCalledTimes(1); expect(f.deps.pauseGame).not.toHaveBeenCalled();
  });
  it('keeps the Settings target while the zoom bar replaces the card, so Back works after Cancel or Save (#1559)', () => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, visibleScreen:'m-step2', phase:'play'});
    f.nav.showSettings(); const target = f.token()!;
    f.state.visibleScreen = 'm-zoom'; f.nav.syncLifecycle();
    expect(f.token()).toBe(target);
    f.state.visibleScreen = 'm-settings'; f.nav.syncLifecycle();
    f.nav.returnFromSettings(target);
    expect(f.deps.restore).toHaveBeenCalledExactlyOnceWith(target); expect(f.deps.yieldToCurrent).not.toHaveBeenCalled();
  });
  it('keeps the profile as the editor over a paused match and restores Settings on leaving it', () => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, visibleScreen:'m-step2', phase:'play'});
    f.nav.showSettings(); const target = f.token()!;
    f.state.visibleScreen = 'm-profile'; f.nav.syncLifecycle();
    expect(f.token()).toBe(target);
    f.state.visibleScreen = 'm-settings'; f.nav.syncLifecycle();
    expect(f.token()).toBe(target);
    f.nav.returnFromSettings(target);
    expect(f.deps.restore).toHaveBeenCalledExactlyOnceWith(target); expect(f.deps.yieldToCurrent).not.toHaveBeenCalled();
  });
  it('uses actual menu visibility rather than a hidden setup panel', () => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, visibleScreen:'m-step2', phase:'play'});
    expect(f.nav.showSettings()).toBe(true); expect(f.token()).toMatchObject({kind:'pause'});
    expect(f.deps.pauseGame).toHaveBeenCalledExactlyOnceWith('menu');
    f.nav.returnFromSettings(f.token()!); expect(f.state.phase).toBe('paused');
  });
  it('does not pause an already paused match twice', () => {
    const f = fixture(); Object.assign(f.state, {phase:'paused', visibleScreen:'m-pause'});
    f.nav.showSettings(); f.nav.showSettings(); expect(f.deps.pauseGame).not.toHaveBeenCalled();
  });
  it('requires actual pause success', () => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, phase:'play'}); f.deps.pauseGame.mockImplementation(() => {});
    expect(f.nav.showSettings()).toBe(false); expect(f.deps.settings.show).not.toHaveBeenCalled();
  });
  it('claims a normal local intent while only the opponent is paused, without changing sim phase', () => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, mode:'online', phase:'play'});
    Object.assign(f.state.online, {runner:{}, phase:'paused-remote', roomCode:'ABCD'});
    expect(f.nav.showSettings()).toBe(true); expect(f.deps.pauseGame).toHaveBeenCalledExactlyOnceWith('menu');
    expect(f.state.phase).toBe('play'); expect(f.token()).toMatchObject({kind:'pause', mode:'online'});
    f.nav.showSettings(); expect(f.deps.pauseGame).toHaveBeenCalledTimes(1);
  });
  it.each(['reconnecting','locked','rejected'])('rejects online %s without opening an unpaused editor', kind => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, mode:'online', phase:'play'});
    Object.assign(f.state.online, {runner:{}, phase:kind === 'reconnecting' ? kind : 'playing', controlLocked:kind === 'locked'});
    f.deps.pauseGame.mockImplementation(() => {});
    expect(f.nav.showSettings()).toBe(false); expect(f.deps.settings.show).not.toHaveBeenCalled();
    expect(f.deps.pauseGame).toHaveBeenCalledTimes(kind === 'rejected' ? 1 : 0);
  });
  it.each(['reconnecting','locked','ended'])('checks online %s again after the pause callback', transition => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false,mode:'online',phase:'play'});
    Object.assign(f.state.online,{runner:{},phase:'playing'});
    f.deps.pauseGame.mockImplementation(() => {
      f.state.menuVisible = true; f.state.visibleScreen = 'm-pause'; f.state.online.paused = true;
      if (transition === 'locked') f.state.online.controlLocked = true; else f.state.online.phase = transition;
    });
    expect(f.nav.showSettings()).toBe(false); expect(f.deps.settings.show).not.toHaveBeenCalled();
  });
  it('suspends only tournament presentation and restores its exact identity', () => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false, tournamentVisible:true, mode:'tournament'});
    expect(f.nav.showSettings()).toBe(true); expect(f.deps.suspendTournament).toHaveBeenCalledTimes(1);
    expect(f.token()).toMatchObject({kind:'tournament', matchIdentity:1});
    f.nav.returnFromSettings(f.token()!); expect(f.deps.restore).toHaveBeenCalledTimes(1); expect(f.deps.pauseGame).not.toHaveBeenCalled();
  });
  it.each(['bot','tournament','online'])('opens %s results presentation without pause', mode => {
    const f = fixture(); Object.assign(f.state, {mode, phase:'over',menuVisible:false}); f.state.online.phase = mode === 'online' ? 'ended' : 'idle';
    f.nav.showSettings(); expect(f.token()).toMatchObject({kind:'result'}); expect(f.deps.pauseGame).not.toHaveBeenCalled();
    f.nav.syncLifecycle(); expect(f.token()).not.toBeNull(); f.nav.returnFromSettings(f.token()!); expect(f.deps.restore).toHaveBeenCalledTimes(1);
  });
  it.each(['match','profile','runner','room'])('rejects stale %s identity', identity => {
    const f = fixture(); Object.assign(f.state, {menuVisible:false,mode:'online',phase:'play'}); Object.assign(f.state.online, {runner:{},phase:'playing',roomCode:'A'});
    f.nav.showSettings(); const target = f.token()!;
    if(identity === 'match') f.state.matchIdentity++; if(identity === 'profile') f.state.profileIdentity = {};
    if(identity === 'runner') f.state.online.runner = {}; if(identity === 'room') f.state.online.roomCode = 'B';
    f.nav.returnFromSettings(target); expect(f.deps.restore).not.toHaveBeenCalled(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1); expect(f.token()).toBeNull();
  });
  it('ignores an old token after a second settings visit', () => {
    const f = fixture(); f.nav.showSettings(); const old = f.token()!; f.nav.returnFromSettings(old); f.state.visibleScreen = 'm-sub'; f.nav.showSettings();
    f.nav.returnFromSettings(old); expect(f.deps.restore).toHaveBeenCalledTimes(1); expect(f.token()).not.toBeNull();
  });
  it.each(['m-settings','m-profile'] as const)('terminal lifecycle closes %s and invalidates Back', screen => {
    const f = fixture(); Object.assign(f.state, {mode:'online',phase:'play',menuVisible:false}); Object.assign(f.state.online,{runner:{},phase:'playing'});
    f.nav.showSettings(); const target = f.token()!; f.state.visibleScreen = screen; f.state.online.phase = 'ended';
    f.nav.syncLifecycle(); f.nav.returnFromSettings(target); expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1); expect(f.deps.restore).not.toHaveBeenCalled();
  });
  it.each(['m-settings','m-profile'] as const)('retargets asynchronous room start while %s retains its presentation', screen => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.state.online.roomCode = 'A'; f.nav.showSettings(); f.state.visibleScreen = screen;
    Object.assign(f.state,{mode:'online',phase:'play',matchIdentity:2}); Object.assign(f.state.online,{runner:{},phase:'playing'});
    expect(f.nav.matchStarted()).toBe(true); expect(f.token()).toMatchObject({kind:'pause',matchIdentity:2});
    expect(f.state.visibleScreen).toBe(screen); expect(f.deps.settings.show).toHaveBeenCalledTimes(1); expect(f.deps.settings.retarget).toHaveBeenCalledTimes(1);
    expect(f.deps.pauseGame).toHaveBeenCalledTimes(1); f.nav.syncLifecycle(); expect(f.token()).not.toBeNull();
  });
  it('yields to recovery if room-start pause is rejected', () => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.nav.showSettings();
    Object.assign(f.state,{mode:'online',phase:'play'}); Object.assign(f.state.online,{runner:{},phase:'reconnecting'});
    expect(f.nav.matchStarted()).toBe(false); expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1);
  });
  it('keeps an existing online pause intent without spending another epoch', () => {
    const f = fixture(); Object.assign(f.state, {mode:'online',phase:'play',visibleScreen:'m-pause'});
    Object.assign(f.state.online,{runner:{},phase:'paused-local',paused:true});
    expect(f.nav.showSettings()).toBe(true); expect(f.deps.pauseGame).not.toHaveBeenCalled();
    expect(f.state.online.paused).toBe(true);
  });
  it('yields when an opponent ends the local pause while Settings is visible', () => {
    const f = fixture(); Object.assign(f.state, {mode:'online',phase:'play',menuVisible:false});
    Object.assign(f.state.online,{runner:{},phase:'playing'}); f.nav.showSettings();
    f.state.online.paused = false; f.nav.syncLifecycle();
    expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1);
  });
  it('invalidates an old room screen after terminal recovery', () => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.state.online.roomCode = 'A';
    f.nav.showSettings(); f.state.online.phase = 'ended'; f.nav.syncLifecycle();
    expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1);
  });
  it.each(['m-settings','m-profile'] as const)('binds a pending room code while preserving the %s editor', screen => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.nav.showSettings();
    f.state.visibleScreen = screen; const origin = f.token()!;
    f.nav.syncLifecycle(); expect(f.token()).toBe(origin); expect(f.deps.settings.retarget).not.toHaveBeenCalled();
    f.state.online.roomCode = 'ABCD'; f.nav.syncLifecycle();
    expect(f.token()).toMatchObject({kind:'screen',screen:'m-online-status',roomCode:'ABCD',profileIdentity:f.state.profileIdentity});
    expect(f.deps.settings.retarget).toHaveBeenCalledTimes(1); expect(f.state.visibleScreen).toBe(screen);
    expect(f.deps.settings.show).toHaveBeenCalledTimes(1); expect(f.deps.releaseInputs).toHaveBeenCalledTimes(1);
    f.nav.syncLifecycle(); expect(f.deps.settings.retarget).toHaveBeenCalledTimes(1);
    const bound = f.token()!; f.nav.returnFromSettings(bound);
    expect(f.deps.restore).toHaveBeenCalledExactlyOnceWith(bound); expect(f.deps.pauseGame).not.toHaveBeenCalled();
    expect(f.deps.yieldToCurrent).not.toHaveBeenCalled();
  });
  it('binds an assigned room when Back runs before the next lifecycle sync', () => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.nav.showSettings(); const pending = f.token()!;
    f.state.online.roomCode = 'ABCD'; f.nav.returnFromSettings(pending);
    expect(f.deps.restore).toHaveBeenCalledExactlyOnceWith({...pending,roomCode:'ABCD'});
    expect(f.deps.settings.retarget).toHaveBeenCalledTimes(1); expect(f.token()).toBeNull();
    expect(f.deps.pauseGame).not.toHaveBeenCalled(); expect(f.deps.yieldToCurrent).not.toHaveBeenCalled();
  });
  it.each(['sync','back'])('rejects a different room after binding via %s', action => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.nav.showSettings();
    f.state.online.roomCode = 'ABCD'; f.nav.syncLifecycle(); const bound = f.token()!; expect(bound).not.toBeNull();
    f.state.online.roomCode = 'EFGH';
    if (action === 'sync') f.nav.syncLifecycle(); else f.nav.returnFromSettings(bound);
    expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1); expect(f.deps.restore).not.toHaveBeenCalled();
  });
  it.each([['sync',''],['sync','ABCD'],['back',''],['back','ABCD']])('terminal wins on %s with pending room code %s', (action, code) => {
    const f = fixture(); f.state.visibleScreen = 'm-online-status'; f.nav.showSettings(); const pending = f.token()!;
    f.state.online.phase = 'ended'; f.state.online.roomCode = code;
    if (action === 'sync') f.nav.syncLifecycle(); else f.nav.returnFromSettings(pending);
    expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).toHaveBeenCalledTimes(1);
    expect(f.deps.restore).not.toHaveBeenCalled(); expect(f.deps.settings.retarget).not.toHaveBeenCalled();
  });
  it('clears the chain when ordinary navigation leaves the editor', () => {
    const f = fixture(); f.nav.showSettings(); f.state.visibleScreen = 'm-step1'; f.nav.syncLifecycle();
    expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).not.toHaveBeenCalled();
  });
  it('does not transfer the editor to another profile when a match starts', () => {
    const f = fixture(); f.nav.showSettings(); f.state.profileIdentity = {};
    expect(f.nav.matchStarted()).toBe(false); expect(f.token()).toBeNull(); expect(f.deps.pauseGame).not.toHaveBeenCalled();
  });
  it('clears a hidden editor chain after ordinary presentation closes its menu', () => {
    const f = fixture(); f.nav.showSettings(); f.state.menuVisible = false; f.nav.syncLifecycle();
    expect(f.token()).toBeNull(); expect(f.deps.yieldToCurrent).not.toHaveBeenCalled();
  });
});
