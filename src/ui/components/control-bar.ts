/** Parts of the bottom control bar; each is trusted template markup from a screen module. */
export interface ControlBarParts {
  /** Title and live value, one line. A one-row bar (the replay viewer, #2819) has none. */
  heading?: string;
  /** The track, for example the zoom slider. A one-row bar puts its track between the buttons. */
  body?: string;
  /** One row of buttons. */
  buttons: string;
  /** Optional status line under the buttons. */
  footer?: string;
  /** Optional close X (`closeButton()`) as the screen's Back: it sits on the bar's top-right corner and hides with the bar (#2309). */
  close?: string;
}

/** Class of the screen section that docks a control bar to the bottom edge over the court. */
export const CONTROL_BAR_HOST = 'control-bar-host';

/**
 * The bottom bar over the court, shared by the replay viewer and the zoom bar (#1559):
 * one markup and one stylesheet (`styles/components/control-bar.css`), no copy per screen.
 */
export function controlBarHtml(parts: ControlBarParts): string {
  return `<div class="control-bar${parts.close === undefined ? '' : ' xhost'}">${parts.close === undefined ? '' : `
    ${parts.close}`}
${parts.heading === undefined ? '' : `    <div class="control-bar-heading">${parts.heading}</div>
`}${parts.body === undefined ? '' : `    ${parts.body}
`}    <div class="control-bar-buttons">
      ${parts.buttons}
    </div>${parts.footer === undefined ? '' : `
    ${parts.footer}`}
  </div>`;
}
