import { isPublicId } from '@wobble/shared/protocol';
import { esc } from '../dom';
import { flagOf } from './slot';

/**
 * One player in a list (#2326): the leaderboard and the friends list share it. `lead` goes before the flag (the leaderboard's
 * rank, the friend's small wobble), `tail` after the name (rating, level and action); both are markup the caller built. `note` is a
 * small text under the name; `you` highlights the own row; `cls` adds a class to the row.
 */
export interface PlayerRowModel {
  name: string;
  country: string;
  publicId?: string;
  lead?: string;
  tail?: string;
  note?: string;
  you?: boolean;
  cls?: string;
}

/**
 * The row: lead, flag, name (two lines, then ellipsis), tail. A row with a valid public id links its name to the public profile
 * (#2325); the link looks like the plain name.
 */
export function playerRow(m: PlayerRowModel): string {
  const name = m.publicId !== undefined && isPublicId(m.publicId)
    ? `<a class="lb-name" href="#/p/${m.publicId}">${esc(m.name)}</a>` : `<span class="lb-name">${esc(m.name)}</span>`;
  const who = m.note === undefined ? name : `<span class="lb-who">${name}<small>${esc(m.note)}</small></span>`;
  return `<li class="lb-row${m.you ? ' you' : ''}${m.cls ? ` ${m.cls}` : ''}"${m.you ? ' aria-current="true"' : ''}>`
    + `${m.lead ?? ''}<span class="lb-flag">${flagOf(m.country)}</span>${who}${m.tail ?? ''}</li>`;
}
