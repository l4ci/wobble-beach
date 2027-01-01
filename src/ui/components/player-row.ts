import { isPublicId } from '@wobble/shared/protocol';
import { esc } from '../dom';
import { flagOf } from './slot';

/**
 * One person in a list (#2326, #3253): leaderboard, friends, requests, found players and invited players share it. `lead` goes
 * before the flag (the leaderboard's rank, the figure), `tail` after the name (a rating, a state or the buttons). One small line
 * stands under the name: `note` as text or `detail` as markup. `you` highlights the own row; `cls` adds a class to the row.
 */
export interface PlayerRowModel {
  name: string;
  /** Without one the row has no flag cell. */
  country?: string;
  publicId?: string;
  lead?: string;
  tail?: string;
  note?: string;
  detail?: string;
  /** Extra class of the name. */
  nameCls?: string;
  you?: boolean;
  cls?: string;
}

/** The small figure of a person; without a look the circle stays empty. The screen draws into the canvas. */
export const rowFigure = (look: boolean): string => `<span class="fr-avatar" aria-hidden="true">${look ? '<canvas class="fr-look"></canvas>' : ''}</span>`;

const line = (d: string): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${d}</svg>`;
export const ROW_ICONS = {
  accept: line('<path d="M4 13l5 5L20 7"/>'),
  remove: line('<path d="M6 6l12 12M18 6L6 18"/>'),
  add: line('<circle cx="10" cy="8" r="4"/><path d="M3 20c1-4 4-6 7-6s6 2 7 6M19 6v6M16 9h6"/>'),
  sent: line('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
};

/** A row's round icon button: its words stay as its name and as the hint. `attrs` is markup; `icon` is decoration. */
export const rowButton = (icon: string, label: string, cls: string, attrs: string): string =>
  `<button class="btn${cls} row-btn" type="button" ${attrs} title="${esc(label)}">${icon}<span class="row-btn-name">${esc(label)}</span></button>`;

/**
 * The row: lead, flag, name (then ellipsis) with its line, tail. A row with a valid public id links its name to the public
 * profile (#2325); the link looks like the plain name.
 */
export function playerRow(m: PlayerRowModel): string {
  const extra = m.nameCls ? ` ${m.nameCls}` : '';
  const name = m.publicId !== undefined && isPublicId(m.publicId)
    ? `<a class="lb-name${extra}" href="#/p/${m.publicId}">${esc(m.name)}</a>` : `<span class="lb-name${extra}">${esc(m.name)}</span>`;
  const small = m.detail ?? (m.note === undefined ? undefined : esc(m.note));
  const who = small === undefined ? name : `<span class="lb-who">${name}<small>${small}</small></span>`;
  const flag = m.country === undefined ? '' : `<span class="lb-flag">${flagOf(m.country)}</span>`;
  return `<li class="lb-row${m.you ? ' you' : ''}${m.cls ? ` ${m.cls}` : ''}"${m.you ? ' aria-current="true"' : ''}>`
    + `${m.lead ?? ''}${flag}${who}${m.tail ?? ''}</li>`;
}
