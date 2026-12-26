import { countries, flagCode } from '../../data/countries';
import { flagIcon } from './participant-mark';

/** Native options (plain country names) plus a drawn preview of the selected flag; the select's own text says the country, so the preview is decoration. */
export function renderCountrySelect(sel: HTMLSelectElement, value: string, preview?: HTMLElement): void {
  sel.innerHTML = ''; for (const [c, l] of countries()) sel.add(new Option(l, c, false, c === value));
  if (preview) showFlagPreview(preview, value);
}

/** The drawn flag of the selected country next to the picker. */
export function showFlagPreview(preview: HTMLElement, code: string): void { preview.innerHTML = flagIcon(flagCode(code)); }
