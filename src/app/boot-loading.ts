/** Takes the boot loading screen (inline in index.html) off the page: fades out, then leaves the DOM. Safe to call twice or without the element. */
export function hideBootLoading(doc: Pick<Document, 'getElementById'> | undefined = globalThis.document): void {
  const el = doc?.getElementById('boot-loading');
  if (!el || el.classList.contains('done')) return;
  el.classList.add('done');
  // The fade is 200 ms (spinner.css); a timer instead of `transitionend` also works when motion is reduced or the tab is hidden.
  setTimeout(() => el.remove(), 250);
}
