/**
 * Exposes why a locked control is locked as its accessible description, before any activation (#833).
 * `reasonEl` is a visually hidden element in the screen template; `reason` null (unlocked) clears both.
 */
export function describeLock(control: HTMLElement, reasonEl: HTMLElement, reason: string | null): void {
  // Same text is not rewritten: a rerender between pointerdown and pointerup would drop the click on WebKit.
  const text = reason ?? '';
  if (reasonEl.textContent !== text) reasonEl.textContent = text;
  if (reason === null) control.removeAttribute('aria-describedby');
  else control.setAttribute('aria-describedby', reasonEl.id);
}
