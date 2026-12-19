import type { Arena } from './arenas';
import type { GimmickType } from './gimmick-state';

/** Check the final appearance after the night and seasonal substitutions. Beach hosts every visitor. */
const visitors: Record<Exclude<Arena, 'beach'>, readonly GimmickType[]> = {
  city: ['swallows', 'plane', 'kite', 'satellite', 'meteor', 'bats', 'fireworks', 'heartBirds', 'pumpkins', 'santa'],
  stadium: ['fireworks', 'heartBirds', 'pumpkins'],
  jungle: ['swallows', 'heron', 'fish', 'turtle', 'worm', 'bats', 'fireflies', 'heartBirds'],
  snow: ['plane', 'satellite', 'meteor', 'santa', 'bunny', 'snowman'],
  canyon: ['swallows', 'plane', 'rocket', 'ufo', 'satellite', 'meteor', 'worm', 'bats', 'pumpkins'],
  lake: ['swallows', 'heron', 'row', 'fish', 'bats', 'fireworks', 'heartBirds', 'fireflies'],
  moon: ['ufo', 'rocket', 'satellite', 'meteor'],
  cove: [
    'gulls',
    'swallows',
    'heron',
    'plane',
    'kite',
    'sail',
    'row',
    'fish',
    'jellyfish',
    'octopus',
    'dolphin',
    'crab',
    'hermitCrab',
    'clam',
    'turtle',
    'starfish',
    'castle',
    'seal',
    'worm',
    'bats',
    'fireworks',
    'partyCrab',
    'heartBirds',
    'rainbow',
    'fireflies',
    'santa',
  ],
};
export function arenaAllows(arena: Arena | undefined, type: GimmickType): boolean {
  return !arena || arena === 'beach' || visitors[arena].includes(type);
}
export const hasSea = (arena: Arena | undefined): boolean =>
  !arena || arena === 'beach' || arena === 'cove' || arena === 'jungle' || arena === 'lake';
