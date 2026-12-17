import { esc } from '../dom';
import { t } from '../../i18n';

/**
 * The pad side claim (#2571), shared by the local two-player setup and the settings. `capture`: the claim waits for the
 * left player's press. `idle`: the model name per side (null: none) and the control that starts a claim. `disabled`: as
 * idle, but fewer than two pads are connected, so the control is off and a hint says why.
 */
export interface PadClaimView { phase: 'capture' | 'idle' | 'disabled'; sides: readonly [string | null, string | null] }

/** Draws the claim into `host` (class `pad-claim`); the start control calls `start`. */
export function padClaimRow(host: HTMLElement, view: PadClaimView, start: () => void): void {
  host.classList.add('pad-claim');
  host.dataset.phase = view.phase;
  const named = view.sides.some(s => s !== null);
  const side = (key: 'screens.padClaim.left' | 'screens.padClaim.right', name: string | null): string =>
    `<li><span class="pad-claim-side">${esc(t(key))}</span><span class="pad-claim-name"${name ? ` title="${esc(name)}"` : ''}>${esc(name ?? '–')}</span></li>`;
  const body = view.phase === 'capture'
    ? `<p class="pad-claim-prompt" role="status">${esc(t('screens.padClaim.prompt'))}</p><p class="hint">${esc(t('screens.padClaim.cancelHint'))}</p>`
    : (named ? `<ul class="pad-claim-sides">${side('screens.padClaim.left', view.sides[0])}${side('screens.padClaim.right', view.sides[1])}</ul>` : `<p class="hint">${esc(t('screens.padClaim.none'))}</p>`)
      + `<button class="chip pad-claim-start${view.phase === 'disabled' ? ' off" disabled' : '"'} type="button">${esc(t('screens.padClaim.start'))}</button>`
      + (view.phase === 'disabled' ? `<p class="hint">${esc(t('screens.padClaim.disabledHint'))}</p>` : '');
  host.innerHTML = `<span class="rl">${esc(t('screens.padClaim.title'))}</span><div class="pad-claim-body">${body}</div>`;
  host.querySelector<HTMLButtonElement>('.pad-claim-start')?.addEventListener('click', start);
}
