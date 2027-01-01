import type { BeachMotif } from '../../render/beach-picture';
import type { ResultFigure } from '../../render/skins/item-image';
import type { Profile } from '../../config/types';
import { COLORS, DEFAULT_COLOR } from '../../data/colors';
import { DEFAULT_SKIN_REF } from '../../render/skins/registry';
import { beachPicture, paintBeachPictures, profileFigure } from './beach-picture';
import { esc } from '../dom';

/** The prop that stands beside the wobble and tells the case (drawn in `render/beach-picture.ts`). */
export type EmptyScene = Extract<BeachMotif, 'chest' | 'mailbox' | 'bottle' | 'podium' | 'search' | 'camera' | 'cup' | 'castle'>;

export interface EmptyStateOptions {
  scene: EmptyScene;
  /** Already translated, as `text`; both are escaped here. */
  title: string;
  /** One short sentence. */
  text: string;
  /** Class of the text line: the screen's own status class, so its selectors stay. */
  textClass: string;
  /** The text line is a status region (`role="status"`). */
  live?: boolean;
  /** Class of the wrapper, for a screen that names its empty state. */
  className?: string;
  /** Markup of the one next step (a `.btn.primary`); the caller owns its id and handler. */
  action?: string;
}

/**
 * An empty list or a "sign in to see this" panel (#3253): a beach picture with the player's wobble and a prop, a title, one sentence
 * and the next step as the main button. One look for every screen. The picture is decoration; `paintEmptyStates` draws it.
 */
export function emptyState({ scene, title, text, textClass, live, className, action }: EmptyStateOptions): string {
  const status = live ? ' role="status" aria-live="polite"' : '';
  return `<div class="empty-state${className ? ` ${className}` : ''}">${beachPicture({ frame: 'scene', sky: 'online', motif: scene, figures: 1, className: 'empty-scene' })}`
    + `<h3 class="empty-title">${esc(title)}</h3><p class="${textClass}"${status}>${esc(text)}</p>`
    + `${action ? `<div class="empty-action">${action}</div>` : ''}</div>`;
}

/** The wobble of an empty state: the player's own, or the default look where there is no profile yet. */
export const emptyFigure = (p: Pick<Profile, 'skin' | 'color'> | null | undefined, colorEffects: boolean): ResultFigure =>
  p ? profileFigure(p, 'neutral', colorEffects) : { skin: DEFAULT_SKIN_REF, fill: COLORS[DEFAULT_COLOR][0], face: 'neutral', side: 0, colorEffects };

/** What a screen compares before it writes again: markup with an empty state also changes with the figure (a new outfit). */
export const emptyKey = (html: string, p: Pick<Profile, 'skin' | 'color'> | null | undefined, colorEffects: boolean): string =>
  html.includes('empty-scene') ? html + JSON.stringify(emptyFigure(p, colorEffects)) : html;

/** Draws the pictures of the empty states written under `root`. Call it after every new markup; a picture is drawn once. */
export function paintEmptyStates(root: ParentNode, p: Pick<Profile, 'skin' | 'color'> | null | undefined, colorEffects: boolean): void {
  for (const scene of root.querySelectorAll<HTMLElement>('.empty-scene:not([data-painted])')) {
    scene.dataset.painted = '';
    paintBeachPictures(scene, [emptyFigure(p, colorEffects)]);
  }
}
