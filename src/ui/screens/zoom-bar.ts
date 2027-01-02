import { screenDef } from './defs';
import type { ViewZoomUi } from '../contracts/view-zoom';
import type { ScreenDef } from '../router';
import { $ } from '../dom';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { CONTROL_BAR_HOST, controlBarHtml } from '../components/control-bar';
import { insertScreen, type ScreenHandle } from './types';

export const ZOOM_BAR_DEF: ScreenDef = screenDef('m-zoom');
/** Slider step: whole percent. */
const STEP = 0.01;
const HTML = `<section id="m-zoom" class="${CONTROL_BAR_HOST}" hidden role="dialog" aria-labelledby="zoom-title">
  ${controlBarHtml({
    heading: '<strong id="zoom-title" data-i18n="screens.settings.zoom"></strong><output id="zoom-value" for="zoom-slider"></output>',
    // data-pad-adjust: pad left/right step this slider instead of moving the focus (ui/keyboard-nav).
    body: `<input id="zoom-slider" type="range" max="1" step="${STEP}" aria-labelledby="zoom-title" data-pad-adjust>`,
    buttons: `<button id="zoom-cancel" type="button" class="btn" data-i18n="screens.common.cancel"></button>
      <button id="zoom-save" type="button" class="btn primary" data-i18n="screens.zoom.save"></button>`,
  })}
</section>`;

/** Court size in percent of Default, in the language's percent format. */
export function zoomPercent(zoom: number): string {
  return t('screens.settings.zoomValue', { n: Math.round(zoom * 100) });
}

export interface ZoomBarPorts { viewZoom?: ViewZoomUi }

export interface ZoomBarHandle extends ScreenHandle {
  /** Shows the bar over the court; `done` runs after Save or Cancel (also Escape and pad Back) has closed it. */
  open(show: () => void, done: () => void): void;
  /** The bar was hidden some other way (another screen, the menu closed): drop the preview as Cancel, without returning to Settings. */
  cancel(): void;
  /** Closes as Cancel does, back to Settings (the system's Back). Nothing while the bar is closed. */
  close(): void;
}

/**
 * The zoom bar (#1559): the shared bottom control bar with a slider from the window's floor up to Default,
 * the value in percent, Cancel and Save. Moving the slider previews live; only Save stores.
 */
export function mountZoomBar(root: HTMLElement, ctx: ZoomBarPorts): ZoomBarHandle {
  const el = insertScreen(root, ZOOM_BAR_DEF.id, HTML);
  const slider = $<HTMLInputElement>('zoom-slider');
  let done: (() => void) | null = null;
  /** The slider moved since the bar opened: Save stores its value, otherwise the stored value stays (it may lie below this window's floor). */
  let moved = false;
  const value = (): number => Math.min(1, Math.max(Number(slider.min), Number(slider.value)));
  function render(): void {
    const zoom = ctx.viewZoom;
    if (!zoom) return;
    applyI18n(el);
    const floor = zoom.floor();
    slider.min = String(floor);
    if (!moved) slider.value = String(Math.max(floor, zoom.stored()));
    const span = 1 - floor, shown = value();
    slider.style.setProperty('--pct', `${span > 0 ? (shown - floor) / span * 100 : 100}%`);
    const label = zoomPercent(shown), out = $('zoom-value');
    if (out.textContent !== label) out.textContent = label;
    slider.setAttribute('aria-valuetext', label);
    zoom.preview(moved ? shown : zoom.stored());
  }
  function close(save: boolean): void {
    const zoom = ctx.viewZoom, after = done;
    if (!zoom || !after) return;
    // A resize can leave no range while the bar is open: the slider then sits at Default, and Save keeps the stored value.
    if (save && moved && zoom.floor() < 1) zoom.save(value());
    zoom.preview(null);
    done = null; moved = false;
    after();
  }
  slider.addEventListener('input', () => { moved = true; render(); });
  // Arrow keys move the native slider (the game's key handler leaves inputs alone, Escape included): Escape cancels here.
  slider.addEventListener('keydown', e => { if (e.code === 'Escape') { e.preventDefault(); close(false); } });
  $('zoom-save').addEventListener('click', () => close(true));
  $('zoom-cancel').addEventListener('click', () => close(false));
  // A resize or rotation moves the floor; the court follows by itself, and the app's resize handler re-renders this bar (screen-actions).
  return {
    el, def: ZOOM_BAR_DEF, render,
    open(show, after) {
      if (!ctx.viewZoom || ctx.viewZoom.floor() >= 1) return;
      done = after; moved = false;
      show(); render(); slider.focus();
    },
    close() { close(false); },
    cancel() {
      ctx.viewZoom?.preview(null);
      done = null; moved = false;
      el.hidden = true;
    },
  };
}
