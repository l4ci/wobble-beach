/** What this browser can do with messages (#3210). Features decide; the user agent only tells iPhone, iPad and in-app browsers apart. */
export interface PlatformFacts {
  ua: string;
  maxTouchPoints: number;
  /** Opened from the home screen (`display-mode: standalone`, or `navigator.standalone` on iOS). */
  standalone: boolean;
  /** Service worker, `PushManager` and `Notification` are all there. */
  push: boolean;
  permission: 'default' | 'granted' | 'denied';
}

export type PlatformKind = 'ready' | 'blocked' | 'home-screen' | 'in-app' | 'unsupported';

/** Apps that open links in their own browser: social and chat apps by name, plus any Android WebView (`; wv`). */
const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|MicroMessenger|Twitter|LinkedInApp|Pinterest|GSA\/|; wv\)/;
/** A browser on iOS names Safari; the web view inside an app leaves it out. */
const IOS_BROWSER = /Safari\/|CriOS\/|FxiOS\/|EdgiOS\//;

/** iPadOS asks for desktop pages as "Macintosh"; a touch screen gives it away. */
export const isIos = (ua: string, maxTouchPoints: number): boolean => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);

export function platformKind(f: PlatformFacts): PlatformKind {
  if (f.push) return f.permission === 'denied' ? 'blocked' : 'ready';
  const ios = isIos(f.ua, f.maxTouchPoints);
  // A home screen app names no Safari either, so it is never taken for an app's web view.
  if (!f.standalone && (IN_APP.test(f.ua) || (ios && !IOS_BROWSER.test(f.ua)))) return 'in-app';
  return ios && !f.standalone ? 'home-screen' : 'unsupported';
}
