import type { StateExpectation } from './types';

/**
 * White specimen sheet: the production body is kept so selectors such as `#menu input` still apply, but the
 * backdrop canvas, the dimmed menu layer, the card chrome and the card title are switched off.
 */
export function installSheet(): void {
  const style = document.createElement('style');
  style.id = 'ui-library-sheet';
  style.textContent = `
    html,body{background:#fff !important}
    #wrap{display:none !important}
    #menu,#menu:has(.cv:not([hidden])){position:static !important;inset:auto !important;display:block !important;background:none !important;backdrop-filter:none !important;-webkit-backdrop-filter:none !important;overflow:visible !important}
    #menu::before{display:none !important}
    .cardwrap{width:auto !important;max-height:none !important;overflow:visible !important;border:0 !important;border-radius:0 !important;box-shadow:none !important;padding:12px !important;background:none !important}
    .cardwrap > .ptitle{display:none !important}
    #version,#help{display:none !important}`;
  document.head.append(style);
}

/** Lowest painted edge of the content: absolutely positioned panels count, and the production body does not scroll. */
export function contentHeight(): number {
  let bottom = 0;
  for (const element of document.body.querySelectorAll('*')) {
    const rect = element.getBoundingClientRect();
    if (rect.width && rect.height) bottom = Math.max(bottom, rect.bottom + scrollY);
  }
  return Math.ceil(bottom);
}

/**
 * Keeps the elements that the state's expectations match, their ancestors and their descendants; every other
 * element along the way is hidden. Hidden nodes stay in the DOM, so the expectations still read the same facts.
 */
export function isolateState(doc: Document, expectations: readonly StateExpectation[]): void {
  const keep = new Set<Element>();
  for (const expectation of expectations) {
    for (const element of doc.querySelectorAll(expectation.selector)) keep.add(element);
    if (expectation.also) for (const element of doc.querySelectorAll(expectation.also)) keep.add(element);
  }
  if (!keep.size || [...keep].some(element => element === doc.documentElement || element === doc.body)) return;
  const path = new Set<Element>(keep);
  for (const element of keep) for (let node = element.parentElement; node; node = node.parentElement) path.add(node);
  for (const node of path) {
    if (keep.has(node)) continue;
    for (const child of node.children) if (!path.has(child)) (child as HTMLElement).style.display = 'none';
  }
}
