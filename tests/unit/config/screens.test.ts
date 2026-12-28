import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCREEN_IDS, historyBackSelector, isScreenId, screenMeta, screensWhere, type ScreenId } from '../../../src/config/screens';
import type { SettingsOriginScreen } from '../../../src/ui/settings-return';
import { backStep } from '../../../src/ui/menu-nav';

const root = fileURLToPath(new URL('../../../', import.meta.url));
/** Views without a fixed path: the path depends on mode/tab (`route()`), or the view has none. */
const ROUTELESS: readonly ScreenId[] = ['m-step2', 'm-stats', 'm-pause', 'm-news', 'm-player', 'm-cup', 'm-notfound', 'gameover', 'online-end', 'online-pause', 'online-quick-bar', 'm-zoom'];

describe('screen registry', () => {
  it('declares route, Back and primary focus together, including screens whose primary differs from Back', () => {
    expect(screenMeta('m-replay-viewer')).toMatchObject({
      path: '/replays/view', backButton: 'replay-close', group: 'menu', primary: 'replay-toggle',
    });
    expect(screenMeta('m-me')).toMatchObject({
      path: '/me', backButton: 'me-back', group: 'menu', primary: 'me-edit',
    });
    expect(screenMeta('online-pause')).toMatchObject({ group: 'overlay', primary: null });
    expect(screenMeta('tour')).toMatchObject({ backButton: 't-abort', directBack: true, primary: 't-go' });
  });
  it('declares every dynamic route strategy on its screen', () => {
    const routes = Object.fromEntries(SCREEN_IDS.flatMap(id => {
      const meta = screenMeta(id);
      return 'route' in meta ? [[id, meta.route]] : [];
    }));
    expect(routes).toEqual({
      'm-step2': 'mode', 'm-stats': 'stats', 'm-pause': 'pause',
      'm-notfound': 'missing', 'm-news': 'news', 'm-player': 'player', 'm-cup': 'cup',
    });
  });
  it('gives every screen a unique static path or lists it as routeless', () => {
    const paths = SCREEN_IDS.map(id => screenMeta(id).path).filter((p): p is string => p !== undefined);
    expect(new Set(paths).size).toBe(paths.length);
    expect(SCREEN_IDS.filter(id => screenMeta(id).path === undefined).sort()).toEqual([...ROUTELESS].sort());
  });
  it('has exactly the screens that the UI registers with the router', () => {
    const dir = join(root, 'src/ui/screens');
    const sources = readdirSync(dir).map(f => readFileSync(join(dir, f), 'utf8'));
    // Missing, duplicate or unknown entries disagree with the complete registry. A raw definition
    // could override its canonical controls, so all production definitions use the adapter.
    const defined = sources.flatMap(source => [...source.matchAll(/\bscreenDef\('([\w-]+)'\)/g)].map(m => m[1])).sort();
    expect(defined).toEqual([...SCREEN_IDS].sort());
    expect(sources.flatMap(source => [...source.matchAll(/\bid: '([\w-]+)'(?: as const)?, group:/g)].map(m => m[1]))).toEqual([]);
  });
  it('keeps the settings origin type in step with the toolbar flag', () => {
    const origins: SettingsOriginScreen[] = ['m-step1', 'm-sub', 'm-step2', 'm-tour', 'm-online', 'm-online-status'];
    expect(screensWhere('toolbar')).toEqual(origins);
  });
  it('derives the history-back click list: every back button except direct-home screens', () => {
    const selectors = historyBackSelector().split(', ').sort();
    expect(selectors).toEqual(['#ac-back', '#admin-back', '#br-back', '#career-back', '#cup-back', '#fr-back', '#inv-back', '#lb-back', '#m-back', '#m-credits-back', '#m-news-back', '#m-replays-back', '#m-settings-back', '#m-sub-back', '#me-back', '#np-back', '#os-back', '#ol-back', '#pf-back', '#pl-back', '#pt-back', '#quest-close', '#replay-close', '#rk-back', '#st-back', '#t-back', '#tm-back', '#wl-back', '#wv-back'].sort());
    expect(selectors).toContain('#quest-close');
    expect(selectors).not.toContain('#shop-back');
    expect(selectors).not.toContain('#m-notfound-back');
  });
  it('derives the screen lookup tables', () => {
    expect(screensWhere('zoom')).toEqual(['m-step1', 'm-sub', 'm-step2', 'm-tour', 'm-settings', 'm-onboard', 'm-inventory', 'm-career', 'm-replays', 'm-watch', 'm-ranked', 'm-playtest', 'm-team', 'm-bonus-run', 'm-cup', 'm-me', 'm-newprofile', 'm-account', 'm-profile', 'm-quests-screen', 'm-stats', 'm-news']);
    expect(screensWhere('brand').sort()).toEqual(['m-account', 'm-credits', 'm-me', 'm-newprofile', 'm-news', 'm-profile', 'm-quests-screen', 'm-replays', 'm-settings', 'm-stats']);
    const back = { 'm-quests-screen': 'quest-close', 'm-admin': 'admin-back', 'm-leaderboard': 'lb-back', 'm-player': 'pl-back', 'm-ranked': 'rk-back', 'm-playtest': 'pt-back', 'm-team': 'tm-back', 'm-bonus-run': 'br-back', 'm-cup': 'cup-back', 'm-friends': 'fr-back', 'm-step2': 'm-back', 'm-sub': 'm-sub-back', 'm-online': 'ol-back', 'm-online-status': 'os-back', 'm-settings': 'm-settings-back', 'm-profile': 'pf-back', 'm-newprofile': 'np-back', 'm-account': 'ac-back', 'm-me': 'me-back', 'm-stats': 'st-back',
      'm-replay-viewer': 'replay-close', 'm-replays': 'm-replays-back', 'm-credits': 'm-credits-back', 'm-career': 'career-back', 'm-notfound': 'm-notfound-back', 'm-news': 'm-news-back', 'm-inventory': 'inv-back', 'm-tour': 't-back', 'm-pause': 'p-close', 'm-zoom': 'zoom-cancel', 'm-watch': 'wl-back', 'm-watch-view': 'wv-back' };
    for (const id of SCREEN_IDS) expect(backStep(id, false)).toEqual(id in back ? { click: back[id as keyof typeof back] } : null);
    // #1204: Escape and pad B click the pause board's X; it resumes without a history step (directBack).
    expect(backStep('m-pause', false)).toEqual({ click: 'p-close' });
    expect(backStep('m-step1', false)).toBeNull();
  });
  it('recognises only registered ids', () => {
    expect(isScreenId('m-inventory')).toBe(true);
    expect(isScreenId('toString')).toBe(false);
    expect(isScreenId(null)).toBe(false);
  });
});
