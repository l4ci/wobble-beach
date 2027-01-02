import type { BeachFrame, BeachMotif } from '../../render/beach-picture';
import { createCodeLoader } from '../late-code';
import type { BeachSky } from '../../render/beach';
import type { ResultFigure } from '../../render/skins/item-image';
import type { Profile } from '../../config/types';
import type { ProfileLook } from '@wobble/shared/protocol';
import { COLOR_NAMES, COLORS, DEFAULT_COLOR } from '../../data/colors';
import { normSkinRef } from '../../data/items';
import { drawFigures } from './figure-canvases';

export interface BeachPicture {
  /** The shape of the backdrop: `wide` for a hero with figures, `tile` for a small picture with a motif, `stage` for the podium, `card` for a replay. */
  frame: BeachFrame;
  /** The kind of match, as in the Play menu. */
  sky: BeachSky;
  /** A drawn prop in the middle, for a picture without a player. */
  motif?: BeachMotif;
  /** How many wobbles stand on the sand; `paintBeachPictures` gets their looks in the same order. */
  figures?: number;
  /** Class of the owner, which sets the size of the picture and, per figure, `--fig` (height), `left` and `bottom`. */
  className?: string;
  /** Markup on top of the picture. */
  content?: string;
}

/** The place of one wobble, for an owner that puts it into its own markup; `paintBeachPictures` finds it there too. */
export const beachFigure = (): string => '<span class="beach-figure"><canvas aria-hidden="true"></canvas></span>';

/**
 * The beach of the play tiles as a framed picture (#2881): statistics, leaderboard and replays put a wobble, a prop or text on it.
 * The canvases are decoration and stay empty until `paintBeachPictures` runs; place and size are CSS (components/beach-picture.css).
 */
export function beachPicture({ frame, sky, motif, figures = 0, className, content = '' }: BeachPicture): string {
  return `<div class="beach${className ? ` ${className}` : ''}"><canvas class="beach-back" data-frame="${frame}" data-sky="${sky}"${motif ? ` data-motif="${motif}"` : ''} aria-hidden="true"></canvas>`
    + beachFigure().repeat(figures) + `${content}</div>`;
}

const painter = createCodeLoader(() => import('../../render/beach-picture'));

/**
 * Paints every beach under `root`; `looks` dress its figures in document order. Call it once per new markup. A canvas has
 * `data-ready` once it shows its picture. The painter loads with the first call. Disconnect the result before the next markup.
 */
export function paintBeachPictures(root: ParentNode, looks: readonly ResultFigure[]): ResizeObserver | null {
  const backs = [...root.querySelectorAll<HTMLCanvasElement>('.beach-back')];
  if (backs.length) void painter.use(({ drawBeachPicture }) => {
    for (const canvas of backs) {
      const { frame, sky, motif } = canvas.dataset;
      drawBeachPicture(canvas, frame as BeachFrame, sky as BeachSky, motif as BeachMotif | undefined);
      canvas.dataset.ready = '';
    }
  });   // after a failed load the plain sky colour of the frame stays
  const figures = [...root.querySelectorAll<HTMLCanvasElement>('.beach-figure > canvas')];
  return figures.length ? drawFigures(figures, looks) : null;
}

/** A profile's wobble for `paintBeachPictures`; `colorEffects` is the skins feature (off in Purist mode). */
export const profileFigure = (p: Pick<Profile, 'skin' | 'color'>, face: ResultFigure['face'], colorEffects: boolean): ResultFigure =>
  ({ skin: p.skin, fill: COLORS[p.color][0], face, side: 0, colorEffects });

/** The wobble of another player in the look of the public profile. An item or a colour this version does not know falls back as the save codecs do. */
export const lookFigure = (look: Omit<ProfileLook, 'ball'>, face: ResultFigure['face'], colorEffects: boolean): ResultFigure =>
  ({ skin: normSkinRef({ id: look.skin, parts: [...look.parts] }), fill: COLORS[COLOR_NAMES.find(name => name === look.color) ?? DEFAULT_COLOR][0], face, side: 0, colorEffects });

/**
 * Writes markup with beach pictures into `host` and paints it. Identical markup and looks keep the nodes and the drawn pictures: a
 * background read renders the screen again, and WebKit drops a click whose pressed node was replaced. True when it wrote.
 */
export function beachPart(host: HTMLElement): (html: string, looks: readonly ResultFigure[]) => boolean {
  let shown: string | null = null, figures: ResizeObserver | null = null;
  return (html, looks) => {
    const next = JSON.stringify([html, looks]);
    if (shown === next) return false;
    shown = next; figures?.disconnect();
    host.innerHTML = html;
    figures = paintBeachPictures(host, looks);
    return true;
  };
}
