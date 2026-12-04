import { caseDeclaration, kase } from '../case-declaration.ts';
import { PATTERN_IDS } from '../obligations.ts';

/** Stable group position in the catalog; new groups can append without editing a registry. */
export const order = 19;
export const caseDecls = [
  kase('canvas-interpolation', 'previous', 'half-tick', 'current'),
  kase('canvas-hud', 'settled-score', 'completed-and-unplayed-sets', 'accessibility-description'),
  kase('canvas-hud-live', 'zoom-announcement', 'set-announcement', 'message', 'reason', 'streak-line', 'score-pulse', 'ball-above', 'ball-above-rotated', 'ball-above-score', 'ball-safe-area', 'ball-in-view', 'ball-left-edge', 'ball-right-edge', 'time-left', 'time-next-point', 'catch-up', 'speed-up', 'dark-player'),
  kase('canvas-daytimes', 'dawn', 'noon', 'afternoon', 'dusk', 'night', 'deepnight'),
  kase('canvas-beach', 'urchin', 'sand-dollar', 'hermit-walking', 'hermit-retracting', 'hermit-hidden', 'hermit-peeking', 'hermit-resumed', 'shells', 'clam-closed', 'clam-opening', 'clam-open', 'clam-pearl', 'clam-closing', 'starfish-resting', 'starfish-turning', 'starfish-settled', 'gimmicks-off'),
  kase('canvas-octopus', 'rising', 'waving', 'sinking', 'tapped'),
  kase('canvas-jellyfish', 'day', 'night'),
  kase('canvas-crabs', 'red', 'blue', 'purple', 'olive', 'gold', 'scared', 'party'),
  kase('canvas-seasons', 'newYear', 'valentine', 'stPatrick', 'easter', 'midsummer', 'halloween', 'christmas', 'winter'),
  kase('canvas-monocle', ...['default', 'roundeyes', 'cateyes', 'buttoneyes', 'sleepyeyes', 'cyclops'].flatMap(eyes => [0, 1].map(idx => `${eyes}-${idx}`))),
  kase('canvas-beards', 'beard-thumbnail', 'beard-court', 'beard-large'),
  kase('canvas-santa-beard', 'beard-thumbnail', 'beard-court', 'beard-large'),
  kase('canvas-winter', 'santa', 'elf', 'antlers', 'beard-hair', 'snowman', 'snowman-purist', 'white', 'gingerbread', 'gingerbread-orange'),
  kase('canvas-patterns', 'reference', ...PATTERN_IDS),
  kase('canvas-gold', ...['Gold', 'Gelb', 'Gold-purist', 'Gelb-purist', ...['tongue', 'fangs', 'whistle', 'sunglasses', 'buttoneyes', 'sleepyeyes'].flatMap(face => [`Gold-face-${face}`, `Gelb-face-${face}`]), ...['headband', 'cap', 'wizard', 'crown'].flatMap(p => [`${p}:gold`, p === 'crown' ? p : `${p}:gelb`])].flatMap(state => [state, `${state}-small`])),
  kase('canvas-faces', 'neutral', 'jump', 'smash', 'lost', 'cheer'),
  kase('canvas-present-ball', ...['mini', 'normal', 'huge'].flatMap(size => [0, 1, 2, 3].map(turn => `${size}-${turn}`)))
];
export const decl = caseDeclaration(caseDecls);
