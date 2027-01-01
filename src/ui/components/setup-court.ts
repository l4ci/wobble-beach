import '../../styles/components/setup-court.css';
import type { ResultFigure } from '../../render/skins/item-image';
import type { BeachSky } from '../../render/beach';
import { beachPart, beachPicture } from './beach-picture';

/** Where the court of a match setup goes (#3257). */
export const setupCourtHtml = (id: string): string => `<div id="${id}" aria-hidden="true"></div>`;

/** The court with both players as they start: the beach picture, the net and one wobble per side. Decoration; the names stand under it. */
export function mountSetupCourt(host: HTMLElement): { draw(sky: BeachSky, looks: readonly ResultFigure[]): void } {
  const write = beachPart(host);
  return {
    draw(sky, looks) { write(beachPicture({ frame: 'card', sky, figures: 2, className: 'setup-court', content: '<i class="setup-net"></i>' }), looks); },
  };
}
