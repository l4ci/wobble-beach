import type { TextKey } from '../../i18n';

/**
 * The cream card with setting rows (#3074): the parts every menu screen builds its settings from. They return markup for a
 * screen's template; `applyI18n` fills the texts and the screen draws its controls into the hosts it names in `control`.
 */
export interface CardRow {
  /** Row name; without `text` the screen fills it through `nameId` (a player's name). */
  text?: TextKey;
  nameId?: string;
  /** Host of the help button, directly after the name (`mountHelpTip`). */
  helpId?: string;
  /** Small text below the name: markup. */
  note?: string;
  /** The control on the right: markup. */
  control?: string;
  id?: string;
  hidden?: boolean;
  /** `wraps`: a joined strip or another wide control goes below the name when both do not fit. `below`: the control always sits below the name. */
  layout?: 'wraps' | 'below';
}

const id = (value?: string): string => value ? ` id="${value}"` : '';

export function cardRow(row: CardRow): string {
  const cls = ['row', 'card-row', row.layout ?? '', row.helpId ? 'tipped' : ''].filter(Boolean).join(' ');
  const name = row.text || row.nameId ? `<span class="row-name"><span class="rl"${id(row.nameId)}${row.text ? ` data-i18n="${row.text}"` : ''}></span>${row.helpId ? `<span${id(row.helpId)}></span>` : ''}</span>` : '';
  return `<div class="${cls}"${id(row.id)}${row.hidden ? ' hidden' : ''}><div class="row-text">${name}${row.note ?? ''}</div>${row.control ?? ''}</div>`;
}

export const settingCard = (...rows: string[]): string => `<div class="menu-card">${rows.join('')}</div>`;

/** Plain dark heading above a card. */
export const sectionHeading = (text: TextKey): string => `<h2 class="section-head" data-i18n="${text}"></h2>`;

/**
 * The place of a panel's tab bar: it stays at the top while the rows scroll under it. A direct child of the panel, before the
 * tab panels; the owner fills the host with `tabRow`. scroll-fade.ts measures it, so the fade and a focused row stay below it.
 */
export function tabHead(id: string): string {
  return `<div class="tab-head"><div id="${id}"></div></div>`;
}
