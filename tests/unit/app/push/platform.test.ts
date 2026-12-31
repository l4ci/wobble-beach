import { describe, expect, it } from 'vitest';
import { platformKind, type PlatformFacts } from '../../../../src/app/push/platform';

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

const IOS_BROWSERS = {
  safari: `${IOS} Version/18.5 Mobile/15E148 Safari/604.1`,
  chrome: `${IOS} CriOS/140.0.7339.101 Mobile/15E148 Safari/604.1`,
  edge: `${IOS} Version/18.0 EdgiOS/139.3405.133 Mobile/15E148 Safari/604.1`,
  firefox: `${IOS} FxiOS/143.0 Mobile/15E148 Safari/605.1.15`,
};
const ANDROID_BROWSERS = {
  chrome: `${ANDROID} Chrome/140.0.0.0 Mobile Safari/537.36`,
  firefox: 'Mozilla/5.0 (Android 14; Mobile; rv:143.0) Gecko/143.0 Firefox/143.0',
  edge: `${ANDROID} Chrome/139.0.0.0 Mobile Safari/537.36 EdgA/139.0.0.0`,
  samsung: `${ANDROID} SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36`,
};
const DESKTOP = {
  chrome: `${MAC} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36`,
  safari: `${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15`,
  firefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:143.0) Gecko/20100101 Firefox/143.0',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
};
const IN_APP = {
  instagramIos: `${IOS} Mobile/15E148 Instagram 390.0.0.28.85 (iPhone15,3; iOS 18_5; de_DE; de; scale=3.00; 1290x2796; 765313520)`,
  facebookIos: `${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/520.0.0.38.101;FBDV/iPhone15,3]`,
  lineIos: `${IOS} Mobile/15E148 Safari/604.1 Line/15.11.0`,
  plainWebViewIos: `${IOS} Mobile/15E148`,
  whatsappAndroidView: 'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36',
  instagramAndroid: `${ANDROID} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36 Instagram 390.0.0.0.0 Android`,
};

const facts = (ua: string, over: Partial<PlatformFacts> = {}): PlatformFacts => ({ ua, maxTouchPoints: 5, standalone: false, push: false, permission: 'default', ...over });

describe('platformKind', () => {
  it.each(Object.entries(IOS_BROWSERS))('iPhone %s needs the home screen', (_name, ua) => {
    expect(platformKind(facts(ua))).toBe('home-screen');
  });
  it('knows an iPad that names itself a Mac, by its touch screen', () => {
    expect(platformKind(facts(DESKTOP.safari))).toBe('home-screen');
    expect(platformKind(facts(DESKTOP.safari, { maxTouchPoints: 0 }))).toBe('unsupported');
  });
  it('takes a home screen app with the features as ready, whatever its user agent names', () => {
    expect(platformKind(facts(`${IOS} Mobile/15E148`, { standalone: true, push: true }))).toBe('ready');
    expect(platformKind(facts(`${IOS} Mobile/15E148`, { standalone: true }))).toBe('unsupported');
  });
  it.each(Object.entries({ ...ANDROID_BROWSERS, ...DESKTOP }))('%s with the features is ready', (_name, ua) => {
    expect(platformKind(facts(ua, { push: true, maxTouchPoints: 0 }))).toBe('ready');
  });
  it.each(Object.entries(IN_APP))('%s is inside another app', (_name, ua) => {
    expect(platformKind(facts(ua))).toBe('in-app');
  });
  it('says blocked after a refusal, and unsupported without the features', () => {
    expect(platformKind(facts(ANDROID_BROWSERS.chrome, { push: true, permission: 'denied' }))).toBe('blocked');
    expect(platformKind(facts(DESKTOP.firefox, { maxTouchPoints: 0 }))).toBe('unsupported');
  });
});
