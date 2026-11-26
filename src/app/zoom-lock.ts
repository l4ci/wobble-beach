// Safe-area opt-in must survive every menu/match transition (#1562).
const OPEN = 'width=device-width, initial-scale=1, viewport-fit=cover';
const LOCKED = `${OPEN}, maximum-scale=1, user-scalable=no`;

/**
 * Pinch zoom stays blocked while the match canvas is the active surface and is allowed on every menu and card screen (#831).
 * Android reads the viewport meta tag; iOS ignores it and relies on the gesturestart handler in input/pointer.ts.
 */
export function attachZoomLock(menu: HTMLElement, meta: HTMLMetaElement | null): () => void {
  if (!meta) return () => {};
  const sync = (): void => { meta.content = menu.classList.contains('hidden') ? LOCKED : OPEN; };
  const observer = new MutationObserver(sync);
  observer.observe(menu, { attributes: true, attributeFilter: ['class'] });
  sync();
  return () => observer.disconnect();
}
