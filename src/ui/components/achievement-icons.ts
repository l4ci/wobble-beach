import { icon } from './icon';
import { GLYPH_OF, registry } from '../../render/icons/achievement-registry';

/** Existing achievement names remain compatible; unknown names retain the star. */
export function achievementGlyph(id: string): string {
  return icon(`achievement:${Object.hasOwn(GLYPH_OF, id) ? GLYPH_OF[id] : 'star'}`, registry, { inheritStyle: true });
}

export const ACH_STAR = icon('achievement:star', registry, { inheritStyle: true });
export const ACH_QUESTION = icon('achievement:question', registry, { inheritStyle: true });
