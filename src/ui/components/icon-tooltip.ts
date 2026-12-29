import { readSafeAreaInsets } from '../dom';
import { menuZoom } from '../zoom';
import { dismissStack } from '../dismiss-stack';

/** A label tooltip: it never consumes activation or makes touch focus sticky. */
let sequence = 0;

/**
 * `placement` answers `'beside'` to put the label left (else right) of the trigger, for triggers stacked in a
 * vertical rail: above or below, the hoverable label would cover the neighbouring control (#1322). It is read each time the label is placed.
 */
export function mountIconTooltip(trigger: HTMLElement, options: { text(): string; enabled?(): boolean; placement?(): 'beside' | undefined }) {
  let panel: HTMLDivElement | undefined;
  let hovered = false, focused = false, pointerFocus = false;
  let observer: MutationObserver | undefined;
  let leaveStack: (() => void) | null = null;
  const enabled = () => options.enabled?.() ?? true;

  function place(): void {
    if (!panel || panel.hidden) return;
    const margin = 8, gap = 12, z = menuZoom(panel);
    const viewport = window.visualViewport, safe = readSafeAreaInsets();
    const left = (viewport?.offsetLeft ?? 0) + safe.left, top = (viewport?.offsetTop ?? 0) + safe.top;
    const width = (viewport?.width ?? window.innerWidth) - safe.left - safe.right, height = (viewport?.height ?? window.innerHeight) - safe.top - safe.bottom;
    panel.style.maxWidth = `${Math.min(280, (width - margin * 2) / z)}px`;
    const button = trigger.getBoundingClientRect(), tip = panel.getBoundingClientRect();
    delete panel.dataset.placement;
    if (options.placement?.() === 'beside' && tip.height <= height - margin * 2) {
      const side = [button.left - gap - tip.width, button.right + gap].find(x => x >= left + margin && x + tip.width <= left + width - margin);
      if (side !== undefined) {
        panel.dataset.placement = 'beside';
        panel.style.left = `${side / z}px`;
        panel.style.top = `${Math.max(top + margin, Math.min(top + height - margin - tip.height, button.top + (button.height - tip.height) / 2)) / z}px`;
        return;
      }
    }
    const above = button.top - gap - tip.height;
    const y = above >= top + margin ? above : button.bottom + gap;
    const x = Math.max(left + margin, Math.min(left + width - margin - tip.width, button.left + (button.width - tip.width) / 2));
    panel.style.left = `${x / z}px`;
    panel.style.top = `${y / z}px`;
    // Extremely short viewports may have no room above or below; try the free side.
    if (y + tip.height > top + height - margin) {
      const side = button.left - gap - tip.width >= left + margin ? button.left - gap - tip.width : button.right + gap;
      if (side + tip.width <= left + width - margin) {
        panel.style.left = `${side / z}px`;
        panel.style.top = `${Math.max(top + margin, Math.min(top + height - margin - tip.height, button.top)) / z}px`;
      } else hide(); // No non-overlapping position exists at this viewport size.
    }
  }
  function hide(): void {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    const ids = (trigger.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== panel!.id);
    if (ids.length) trigger.setAttribute('aria-describedby', ids.join(' '));
    else trigger.removeAttribute('aria-describedby');
    observer?.disconnect();
    window.removeEventListener('resize', place);
    document.removeEventListener('scroll', hide, true);
    window.visualViewport?.removeEventListener('resize', place);
    window.visualViewport?.removeEventListener('scroll', hide);
    leaveStack?.(); leaveStack = null;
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
    if (panel.textContent !== text) { panel.textContent = text; place(); }
    describe();
  }
  function show(): void {
    if (!enabled() || !trigger.getClientRects().length) return;
    // One label at a time: the push hides another open label. The label never uses up a Back: Back hides it and goes on.
    leaveStack ??= dismissStack.push({ kind: 'icon-tooltip', seen: () => false, close: () => { hide(); return false; } });
    if (!panel) {
      panel = document.createElement('div');
      panel.id = `icon-tooltip-${++sequence}`;
      panel.className = 'icon-tooltip'; panel.setAttribute('role', 'tooltip');
      panel.hidden = true;
      // Hovering the panel itself preserves it, including across the transparent gap.
      panel.addEventListener('pointerenter', () => { hovered = true; });
      panel.addEventListener('pointerleave', () => { hovered = false; if (!focused) hide(); });
      document.body.append(panel);
    }
    const wasHidden = panel.hidden;
    panel.textContent = options.text(); panel.hidden = false;
    describe();
    place();
    if (wasHidden && !panel.hidden) {
      observer ??= new MutationObserver(refresh);
      observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'aria-label', 'aria-disabled'] });
      window.addEventListener('resize', place);
      document.addEventListener('scroll', hide, true);
      window.visualViewport?.addEventListener('resize', place);
      window.visualViewport?.addEventListener('scroll', hide);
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
