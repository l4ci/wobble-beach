import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCREEN_IDS, historyBackSelector, isScreenId, screenMeta, screensWhere, type ScreenId } from '../../../src/config/screens';
import type { SettingsOriginScreen } from '../../../src/ui/settings-return';
import { backStep } from '../../../src/ui/menu-nav';

const root = fileURLToPath(new URL('../../../', import.meta.url));
/** Views without a fixed path: the path depends on mode/tab (`route()`), or the view has none. */
const ROUTELESS: readonly ScreenId[] = ['m-step2', 'm-profile', 'm-stats', 'm-pause', 'm-news', 'm-player', 'm-notfound', 'm-shop', 'gameover', 'online-end', 'online-pause', 'online-quick-bar', 'm-zoom'];

describe('screen registry', () => {
  it('gives every screen a unique static path or lists it as routeless', () => {
    const paths = SCREEN_IDS.map(id => screenMeta(id).path).filter((p): p is string => p !== undefined);
    expect(new Set(paths).size).toBe(paths.length);
    expect(SCREEN_IDS.filter(id => screenMeta(id).path === undefined).sort()).toEqual([...ROUTELESS].sort());
  });
  it('has exactly the screens that the UI registers with the router', () => {
    const dir = join(root, 'src/ui/screens');
    const defined = readdirSync(dir).flatMap(f => [...readFileSync(join(dir, f), 'utf8').matchAll(/\bid: '([\w-]+)'(?: as const)?, group:/g)].map(m => m[1])).sort();
    expect(defined).toEqual([...SCREEN_IDS].sort());
  });
  it('keeps the settings origin type in step with the toolbar flag', () => {
    const origins: SettingsOriginScreen[] = ['m-step1', 'm-sub', 'm-step2', 'm-tour', 'm-online', 'm-online-status'];
    expect(screensWhere('toolbar')).toEqual(origins);
  });
  it('derives the history-back click list: every back button except the shop and the 404 screen, which go straight home', () => {
    const selectors = historyBackSelector().split(', ').sort();
    expect(selectors).toEqual(['#admin-back', '#career-back', '#inv-back', '#lb-back', '#m-back', '#m-credits-back', '#m-news-back', '#m-replays-back', '#m-settings-back', '#m-sub-back', '#os-back', '#ol-back', '#pf-back', '#pl-back', '#quest-close', '#replay-close', '#st-back', '#t-back'].sort());
    expect(selectors).toContain('#quest-close');
    expect(selectors).not.toContain('#shop-back');
    expect(selectors).not.toContain('#m-notfound-back');
  });
  it('derives the screen lookup tables', () => {
    expect(screensWhere('zoom')).toEqual(['m-step1', 'm-settings', 'm-inventory', 'm-replays', 'm-profile', 'm-quests-screen', 'm-stats', 'm-news', 'm-shop']);
    expect(screensWhere('brand').sort()).toEqual(['m-credits', 'm-news', 'm-profile', 'm-quests-screen', 'm-replays', 'm-settings', 'm-stats']);
    const back = { 'm-quests-screen': 'quest-close', 'm-admin': 'admin-back', 'm-leaderboard': 'lb-back', 'm-player': 'pl-back', 'm-step2': 'm-back', 'm-sub': 'm-sub-back', 'm-online': 'ol-back', 'm-online-status': 'os-back', 'm-settings': 'm-settings-back', 'm-profile': 'pf-back', 'm-stats': 'st-back',
      'm-replay-viewer': 'replay-close', 'm-replays': 'm-replays-back', 'm-credits': 'm-credits-back', 'm-career': 'career-back', 'm-notfound': 'm-notfound-back', 'm-news': 'm-news-back', 'm-inventory': 'inv-back', 'm-shop': 'shop-back', 'm-tour': 't-back', 'm-pause': 'p-close', 'm-zoom': 'zoom-cancel' };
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
