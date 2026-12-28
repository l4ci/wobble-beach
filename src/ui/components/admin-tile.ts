import { t } from '../../i18n';
import { esc } from '../dom';

/** One tile renderer for every admin panel, also exercised by the catalog cases. `marker`: attributes of the value; `data-word` sets a word in the text font. */
export function adminTile(label: string, value: string, marker = '', subline = ''): string {
  return `<div class="admin-tile"><dt>${esc(label)}</dt><dd ${marker}${value === t('admin.unavailable') ? ' data-unavailable' : ''}>${esc(value)}</dd>${subline ? `<small>${esc(subline)}</small>` : ''}</div>`;
}
