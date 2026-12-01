/** A label tooltip: it never consumes activation or makes touch focus sticky. */
let sequence = 0;
let closeActive: (() => void) | undefined;

/**
 * `placement: 'beside'` puts the label left (else right) of the trigger, for triggers stacked in a
 * vertical rail: above or below, the hoverable label would cover the neighbouring control (#1322).
 */
export function mountIconTooltip(trigger: HTMLElement, options: { text(): string; enabled?(): boolean; placement?: 'beside' }) {
  let panel: HTMLDivElement | undefined;
  let hovered = false, focused = false, pointerFocus = false;
  let observer: MutationObserver | undefined;
  const enabled = () => options.enabled?.() ?? true;

  function hide(): void {
    if (!panel || panel.hidden) return;
    panel.hidePopover(); panel.hidden = true;
    const ids = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== panel!.id);
    if (ids.length) trigger.setAttribute('aria-describedby', ids.join(' '));
    else trigger.removeAttribute('aria-describedby');
    observer?.disconnect();
    if (closeActive === hide) closeActive = undefined;
  }
  function describe(): void {
    if (!panel || panel.hidden) return;
    const ids = new Set((trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
    ids.add(panel.id);
    const description = [...ids].join(' ');
    if (trigger.getAttribute('aria-describedby') !== description) trigger.setAttribute('aria-describedby', description);
  }
  function refresh(): void {
    if (!panel || panel.hidden) return;
    if (!enabled() || !trigger.isConnected || !trigger.getClientRects().length) { hide(); return; }
    const text = options.text();
    if (panel.textContent !== text) panel.textContent = text;
    describe();
  }
  function show(): void {
    if (!enabled() || !trigger.getClientRects().length) return;
    if (closeActive !== hide) closeActive?.();
    if (!panel) {
      panel = document.createElement('div');
      panel.id = `icon-tooltip-${++sequence}`;
      panel.className = 'icon-tooltip'; panel.setAttribute('role', 'tooltip');
      // Spike #1795: the top layer and CSS anchor positioning replace the JS placement.
      panel.popover = 'manual';
      const anchor = `--${panel.id}`;
      trigger.style.setProperty('anchor-name', anchor);
      panel.style.setProperty('position-anchor', anchor);
      if (options.placement === 'beside') panel.dataset.placement = 'beside';
      panel.hidden = true;
      // Hovering the panel itself preserves it, including across the transparent gap.
      panel.addEventListener('pointerenter', () => { hovered = true; });
      panel.addEventListener('pointerleave', () => { hovered = false; if (!focused) hide(); });
      document.body.append(panel);
    }
    const wasHidden = panel.hidden;
    panel.textContent = options.text(); panel.hidden = false;
    if (wasHidden) panel.showPopover();
    describe();
    closeActive = hide;
    if (wasHidden && !panel.hidden) {
      observer ??= new MutationObserver(refresh);
      observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'aria-label', 'aria-disabled'] });
    }
  }
  trigger.addEventListener('pointerenter', event => {
    if (event.pointerType === 'touch') return;
    pointerFocus = false; hovered = true; show();
  });
  trigger.addEventListener('pointerleave', event => {
    if (event.pointerType === 'touch') return;
    hovered = false;
    // The panel's transparent padding bridges the gap without a dismissal timer.
    if (panel && event.relatedTarget instanceof Node && panel.contains(event.relatedTarget)) return;
    if (!focused) hide();
  });
  trigger.addEventListener('pointerdown', () => { pointerFocus = true; focused = false; hide(); });
  trigger.addEventListener('focus', () => { focused = !pointerFocus; if (focused) show(); });
  trigger.addEventListener('blur', () => { focused = false; if (!hovered) hide(); });
  trigger.addEventListener('click', () => { hovered = false; hide(); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') pointerFocus = false;
    if (event.key === 'Escape' && panel && !panel.hidden) {
      event.stopPropagation(); hovered = false; hide();
    }
  }, true);
  return { refresh };
}
