import { ARENA_ACTORS } from '../../../src/config/arena-actors';
import type { ArenaExtra } from '../../../src/config/arena-extras';
import { REACTION_IDS } from '../../../src/config/reactions';
import type { ThemeWeekId } from '../../../src/config/sky';
import { ARENAS } from '../../../src/config/arenas';
import { arenaAllows, hasSea } from '../../../src/config/arena-visitors';
import { GIMMICKS } from '../../../src/fx/gimmicks/table';
import { caseDeclaration, kase } from '../case-declaration.ts';
import { DAYTIMES as DAYS, HOLIDAY_IDS as HOLIDAYS } from '../../../src/config/sky';
import { PATTERN_IDS, C, at, members } from '../obligations.ts';
import type { Obligation } from '../types.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 19;
export const VISITORS = ['gulls', 'swallows', 'heron', 'plane', 'ufo', 'rocket', 'satellite', 'meteor', 'sail', 'row', 'cruise', 'fish', 'jellyfish', 'octopus', 'worm', 'crab', 'clam', 'starfish', 'hermitCrab', 'turtle', 'kite', 'dolphin', 'whale', 'castle', 'seal', 'bats', 'hedgehog', 'pumpkins', 'fireworks', 'heartBirds', 'rainbow', 'fireflies', 'santa', 'partyCrab', 'bunny', 'snowman'] as const;
/** The weeks with a decoration (`WEEK_DECOR`), also those that are not open yet. */
export const DECORATED_WEEKS = ['weekFairy', 'weekSpace', 'weekOcean', 'weekChampions', 'weekHeroes', 'weekTime'] as const satisfies readonly ThemeWeekId[];
/** The weeks whose figures follow the screen and keep clear of the poles, shown on `WEEK_SCREENS`. Moon Base has no room for its telescope at 1180 x 820. */
export const SCREEN_WEEKS = DECORATED_WEEKS.filter(week => week !== 'weekFairy');
export const WEEK_SCREENS = [[390, 844], [768, 1024], [844, 390], [1180, 820], [1280, 800], [1920, 1080]] as const;
/** Arena and sea gimmick pairs, one state each: the kind at its three distances in the water of the arena. */
export const SEA_DISTANCE_STATES = ARENAS.filter(arena => hasSea(arena)).flatMap(arena => VISITORS.filter(id => GIMMICKS[id].layer === 'sea' && arenaAllows(arena, id)).map(id => `${arena}-${id}`));
/** Arena and actor pairs, one state each. */
export const ACTOR_STATES = ARENAS.flatMap(arena => (ARENA_ACTORS[arena] ?? []).map(a => `${arena}-${a.id}`));
/** The poses of each arena's small extra, by day and by night. `at` is the middle of the picture in art units. */
export const EXTRA_POSES: { arena: 'city' | 'moon' | 'canyon' | 'snow' | 'jungle' | 'lake' | 'cove' | 'stadium'; id: ArenaExtra['id']; at: [number, number]; pose: string; state: Partial<ArenaExtra> }[] = [
  ...([['sleep', {}], ['yawn', { turn: 170 }], ['walk', { turn: 370 }], ['watch', { turn: 600, ballX: 760 }], ['tap', { tap: 62 }]] as const).map(([pose, state]) => ({ arena: 'city' as const, id: 'cat' as const, at: [46, 118] as [number, number], pose, state })),
  ...([['seed', {}], ['sprout', { step: 1 }], ['leaves', { step: 2 }], ['bud', { step: 3 }], ['open', { step: 4, opened: 40 }], ['tap', { step: 3, tap: 40 }]] as const).map(([pose, state]) => ({ arena: 'moon' as const, id: 'flower' as const, at: [59, 410] as [number, number], pose, state })),
  ...([['up', { turn: 300, end: 738, ballX: 760 }], ['tap', { turn: 300, end: 738, ducks: [-1, 40, -1] }], ['smash', { turn: 300, end: 738, smash: 70 }]] as const).map(([pose, state]) => ({ arena: 'canyon' as const, id: 'dogs' as const, at: [60, 480] as [number, number], pose, state })),
  ...([['shut', {}], ['call', { call: 70, calls: 2 }], ['tap', { tap: 60 }]] as const).map(([pose, state]) => ({ arena: 'snow' as const, id: 'cuckoo' as const, at: [833, 372] as [number, number], pose, state })),
  ...([['rest', {}], ['blend', { to: '#ff7a1a', tint: 39 }], ['colour', { to: '#ff7a1a' }], ['tap', { tap: 88 }]] as const).map(([pose, state]) => ({ arena: 'jungle' as const, id: 'chameleon' as const, at: [125, 225] as [number, number], pose, state })),
  ...([['lily', { turn: 180, end: 690 }], ['up', { turn: 440, end: 690 }], ['wink', { turn: 530, end: 690 }], ['tap', { turn: 400, stop: 120, end: 690 }]] as const).map(([pose, state]) => ({ arena: 'lake' as const, id: 'dragon' as const, at: [pose === 'tap' ? 870 : 915, 400] as [number, number], pose, state })),
  ...([['fish', {}], ['boot', { tap: 120 }], ['duck', { tap: 120, turns: 1 }], ['catch', { tap: 120, turns: 2 }], ['sock', { tap: 120, turns: 3 }]] as const).map(([pose, state]) => ({ arena: 'cove' as const, id: 'keeper' as const, at: [150, 395] as [number, number], pose, state })),
  ...([['bird', { turn: 230, end: 690 }], ['tap', { turn: 230, end: 690, tap: 20 }], ['prints', { turn: 560, end: 690 }], ['sweep', { call: 150 }], ['look', { call: 285 }], ['cap', { call: 285, tap: 42 }]] as const).map(([pose, state]) => ({ arena: 'stadium' as const, id: 'sweeper' as const, at: [pose === 'bird' || pose === 'tap' || pose === 'prints' ? 85 : 110, 470] as [number, number], pose, state })),
];
export const EXTRA_STATES = EXTRA_POSES.flatMap(p => ['day', 'night'].map(light => `${p.id}-${p.pose}-${light}`));
/** Every reaction as the device's emoji and as the text sign of a device without colour emojis. */
export const REACTION_STATES = ['emoji', 'sign'].flatMap(kind => REACTION_IDS.map(id => `${kind}-${id}`));
/** The screens on which each arena shows whole (#2942): width and height in CSS pixels. */
export const ARENA_SCREENS = { wide: [844, 390], upright: [768, 1024], tall: [390, 844] } as const;
export const ARENA_SCREEN_STATES = ARENAS.flatMap(arena => Object.keys(ARENA_SCREENS).map(screen => `${arena}-${screen}`));
/** The balls of a theme week at three sizes and four spin angles. */
const ballStates = (ids: readonly string[]) => ids.flatMap(id => ['small', 'match', 'large'].flatMap(size => [0, 1, 2, 3].map(turn => `${id}-${size}-${turn}`)));

export const caseDecls = [
  kase('canvas-smash-shake', 'normal', 'smash', 'reduced-motion', 'recovered'),
  kase('canvas-ball-impact', 'round', 'player', 'ground', 'wall', 'net', 'recovered'),
  kase('canvas-reaction-bubbles', ...REACTION_STATES),
  kase('canvas-loose-parts', 'rest', 'run-forward', 'run-back', 'rise', 'fall', 'hit', 'settled', 'animals-rest', 'animals-run-forward', 'animals-run-back', 'animals-fall', 'animals-hit'),
  kase('canvas-interpolation', 'previous', 'half-tick', 'current'),
  kase('canvas-hud', 'settled-score', 'completed-and-unplayed-sets', 'accessibility-description'),
  kase('canvas-hud-match-point', 'desktop', 'phone'),
  kase('canvas-hud-resume', 'desktop', 'phone', 'phone-landscape', 'reduced-motion'),
  kase('canvas-hud-live', 'zoom-announcement', 'set-announcement', 'message', 'reason', 'streak-line', 'score-pulse', 'ball-above', 'ball-above-rotated', 'ball-above-score', 'ball-safe-area', 'ball-in-view', 'ball-left-edge', 'ball-right-edge', 'time-left', 'time-next-point', 'catch-up', 'speed-up', 'dark-player'),
  kase('canvas-arena-weeks', ...DECORATED_WEEKS.flatMap(week => ['noon', 'dusk', 'night'].map(day => `${week}-${day}`)), ...SCREEN_WEEKS.flatMap(week => WEEK_SCREENS.map(([w, h]) => `${week}-${w}x${h}`))),
  kase('canvas-arenas', ...ARENAS.flatMap(arena=>DAYS.map(day=>`${arena}-${day}`))),
  kase('canvas-arena-actors', ...ACTOR_STATES),
  kase('canvas-arena-extras', ...EXTRA_STATES),
  kase('canvas-arena-edges', ...ARENAS, 'beach-wide'),
  kase('canvas-arena-screens', ...ARENA_SCREEN_STATES),
  kase('canvas-visitors', ...VISITORS),
  kase('canvas-sea-distances', ...SEA_DISTANCE_STATES),
  kase('canvas-daytimes', 'dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'),
  kase('canvas-beach', 'urchin', 'sand-dollar', 'hermit-walking', 'hermit-retracting', 'hermit-hidden', 'hermit-peeking', 'hermit-resumed', 'shells', 'clam-closed', 'clam-opening', 'clam-open', 'clam-pearl', 'clam-closing', 'starfish-resting', 'starfish-turning', 'starfish-settled', 'gimmicks-off'),
  kase('canvas-octopus', 'rising', 'waving', 'sinking', 'tapped'),
  kase('canvas-jellyfish', 'day', 'night'),
  kase('canvas-crabs', 'red', 'blue', 'purple', 'olive', 'gold', 'scared', 'party'),
  kase('canvas-seasons', ...HOLIDAYS),
  kase('canvas-monocle', ...['default', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops'].flatMap(eyes => [0, 1].map(idx => `${eyes}-${idx}`))),
  kase('canvas-beards', 'beard-thumbnail', 'beard-court', 'beard-large'),
  kase('canvas-santa-beard', 'beard-thumbnail', 'beard-court', 'beard-large'),
  kase('canvas-winter', 'santa', 'elf', 'antlers', 'beard-hair', 'snowman', 'snowman-purist', 'white', 'gingerbread', 'gingerbread-orange'),
  kase('canvas-patterns', 'reference', ...PATTERN_IDS),
  kase('canvas-set-thumbnails', 'leprechaun', 'easterbunny', 'gingerbread', 'frog', 'giraffe'),
  kase('canvas-gold', ...['Gold', 'Gelb', 'Gold-purist', 'Gelb-purist', ...['tongue', 'fangs', 'whistle', 'sunglasses', 'buttoneyes', 'sleepyeyes'].flatMap(face => [`Gold-face-${face}`, `Gelb-face-${face}`]), ...['headband', 'cap', 'wizard', 'crown'].flatMap(p => [`${p}:gold`, p === 'crown' ? p : `${p}:gelb`])].flatMap(state => [state, `${state}-small`])),
  kase('canvas-faces', 'neutral', 'jump', 'smash', 'lost', 'cheer'),
  kase('canvas-comet-balls', ...ballStates(['comet', 'icecomet'])),
  kase('canvas-ocean-balls', ...ballStates(['porthole', 'pearl'])),
  kase('canvas-champions-balls', ...ballStates(['rosette'])),
  kase('canvas-superhero-balls', ...ballStates(['maskedball'])),
  kase('canvas-time-balls', ...ballStates(['pocketwatch'])),
  kase('canvas-season-balls', ...ballStates(['blossom', 'palm', 'leaf'])),
  kase('canvas-season-outfits', ...['tuliphat', 'butterflywings', 'dandelion', 'butterfly'].flatMap(id => [`${id}-small`, `${id}-large`])),
  kase('canvas-season-outfits', ...['tuliphat', 'butterflywings', 'dandelion', 'butterfly', 'parasolhat', 'mirrorshades', 'melontrunks', 'beachholiday'].flatMap(id => [`${id}-small`, `${id}-large`])),
  kase('canvas-season-outfits', ...['tuliphat', 'butterflywings', 'dandelion', 'butterfly', 'parasolhat', 'mirrorshades', 'melontrunks', 'beachholiday', 'acornhat', 'cheekleaf', 'windponcho', 'autumnwind'].flatMap(id => [`${id}-small`, `${id}-large`])),
  kase('canvas-present-ball', ...['mini', 'normal', 'huge'].flatMap(size => [0, 1, 2, 3].map(turn => `${size}-${turn}`)))
];
export const decl = caseDeclaration(caseDecls);

const SKY = 'src/config/sky.ts';
const FACES = ['neutral', 'jump', 'smash', 'lost', 'cheer'];
/** Source occurrence -> family -> required states -> cases of this group (#1985: one home per group). */
export const obligations: readonly Obligation[] = [
  at(`${C}match-status.ts`, 'ui-module', 'component module', ['accessibility-description'], ['canvas-hud']),
  at('src/data/colors.ts', 'state:Palette.material.gold', 'body material', ['Gold', 'Gold-purist'], ['canvas-gold']),
  at('src/data/colors.ts', 'state:Palette.material.snow', 'body material', ['snowman', 'snowman-purist'], ['canvas-winter']),
  ...members('src/data/colors.ts', ['registry:PATTERN_IDS.*'], PATTERN_IDS, 'body pattern', 'canvas-patterns'),
  ...DAYS.flatMap(d => [at(SKY, `state:Daytime.${d}`, 'daytime backdrop', [d], ['canvas-daytimes']), at(SKY, `registry:DAYTIMES.${d}`, 'daytime backdrop', [d], ['canvas-daytimes'])]),
  ...HOLIDAYS.flatMap(id => [at(SKY, `state:HolidayId.${id}`, 'season decoration', [id], ['canvas-seasons']), at(SKY, `registry:HOLIDAY_IDS.${id}`, 'season decoration', [id], ['canvas-seasons'])]),
  ...FACES.map(kind => at('src/storage/replay-codec.ts', `state:ReplayFace.kind.${kind}`, 'face expression', [kind], ['canvas-faces'])),
];
