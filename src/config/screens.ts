/** Screen-Registry: eine Zeile pro Ansicht, alle Nachschlage-Tabellen (Route, Esc, Marke, Zoom, ...) leiten sich daraus ab. */
export interface ScreenMeta {
  /** Statische Hash-Route (`''` = Start). Fehlt sie, berechnet `route()` die Adresse (Modus, Tab, Match) oder die Ansicht ist adresslos. */
  readonly path?: string;
  /** Button, den Esc in dieser Ansicht klickt. */
  readonly backButton?: string;
  /** Der Zurück-Button nutzt sein eigenes Rückkehrziel, ohne History-Eintrag: die URL-Navigation fängt seinen Klick nicht ab (Shop: `route()` kennt keine Adresse). */
  readonly directBack?: true;
  /** Karte über dem Start: das Logo bleibt hinter dem Scrim sichtbar (#454). */
  readonly brand?: true;
  /** Behält den Kamera-Zoom (Hauptmenü, seine Überlagerungen, Umkleide). */
  readonly zoom?: true;
  /** Einstellungs-Zahnrad sichtbar, und Ursprung, zu dem Einstellungen zurückkehren. */
  readonly toolbar?: true;
  /** Menü-Ball: `home` liegt am Hauptmenü-Platz, `wardrobe` ruht neben der Umkleide und zeigt die Vorschau. */
  readonly ball?: 'home' | 'wardrobe';
  /** Zeichnet sich bei Geräte-Änderungen (Gamepad, Zeiger, Neigung verweigert) neu. */
  readonly deviceBound?: true;
  /** Zeichnet sich bei Sprach- und Kontowechsel neu, wenn sichtbar. */
  readonly rerender?: true;
}

const SCREEN_META = {
  'm-step1': { path: '', zoom: true, toolbar: true, ball: 'home' },
  'm-sub': { path: '/play', backButton: 'm-sub-back', toolbar: true },
  'm-step2': { backButton: 'm-back', toolbar: true, deviceBound: true },
  'm-tour': { path: '/play/tournament', backButton: 't-back', toolbar: true, deviceBound: true },
  'm-online': { path: '/play/online', backButton: 'ol-back', toolbar: true },
  'm-online-status': { path: '/play/online/status', backButton: 'os-back', toolbar: true },
  'm-settings': { path: '/settings', backButton: 'm-settings-back', brand: true, zoom: true, deviceBound: true, rerender: true },
  'm-admin': { path: '/admin', backButton: 'admin-back', rerender: true },
  'm-leaderboard': { path: '/leaderboard', backButton: 'lb-back', rerender: true },
  'm-onboard': { path: '/onboarding', deviceBound: true, rerender: true },
  'm-inventory': { path: '/inventory', backButton: 'inv-back', zoom: true, ball: 'wardrobe', rerender: true },
  'm-credits': { path: '/credits', backButton: 'm-credits-back', brand: true, rerender: true },
  // Opened from the play screen (#1725), like the leaderboard: no logo behind it.
  'm-career': { path: '/career', backButton: 'career-back', rerender: true },
  'm-replays': { path: '/replays', backButton: 'm-replays-back', brand: true, zoom: true, rerender: true },
  'm-replay-viewer': { path: '/replays/view', backButton: 'replay-close', rerender: true },
  // Zoom bar over the court (#1559): Escape and pad B cancel; it returns to Settings, no history step.
  'm-zoom': { backButton: 'zoom-cancel', directBack: true, rerender: true },
  'm-profile': { backButton: 'pf-back', brand: true, rerender: true },
  'm-quests-screen': { backButton: 'quest-close', directBack: true, brand: true, zoom: true, rerender: true },
  'm-stats': { backButton: 'st-back', brand: true, zoom: true, rerender: true },
  // The pause board's X resumes (#1204); Escape and pad B click it. Resuming is no history step.
  'm-pause': { backButton: 'p-close', directBack: true },
  'm-news': { backButton: 'm-news-back', brand: true, zoom: true, rerender: true },
  'm-notfound': { backButton: 'm-notfound-back', directBack: true, rerender: true },
  'm-shop': { backButton: 'shop-back', directBack: true, zoom: true, rerender: true },
  'gameover': {},
  'online-end': {},
  'online-pause': {},
  'online-quick-bar': {},
  'tour': { path: '/tournament', deviceBound: true, rerender: true },
} as const satisfies Record<string, ScreenMeta>;

export type ScreenId = keyof typeof SCREEN_META;
/** Ansichten mit Zahnrad: zugleich die Ursprünge, zu denen Einstellungen zurückkehren. */
export type ToolbarScreenId = { [K in ScreenId]: (typeof SCREEN_META)[K] extends { toolbar: true } ? K : never }[ScreenId];
export const SCREEN_IDS = Object.keys(SCREEN_META) as readonly ScreenId[];

/** Nachschlag mit dem weiten Typ: `SCREEN_META[id]` kennt je Eintrag nur dessen Felder. */
export const screenMeta = (id: ScreenId): ScreenMeta => SCREEN_META[id];
export const isScreenId = (id: string | null | undefined): id is ScreenId => !!id && Object.hasOwn(SCREEN_META, id);
/** Alle Ansichten (Registrierungsreihenfolge), die ein Flag tragen. */
export const screensWhere = (flag: 'brand' | 'zoom' | 'toolbar' | 'deviceBound' | 'rerender'): ScreenId[] => SCREEN_IDS.filter(id => screenMeta(id)[flag]);

/** CSS-Selektor der Zurück-Buttons, deren Klick über die History läuft (`navigation.back`): alle mit `backButton`, außer `directBack`. */
export const historyBackSelector = (): string => SCREEN_IDS.flatMap(id => { const m = screenMeta(id); return m.backButton && !m.directBack ? [`#${m.backButton}`] : []; }).join(', ');
