import { decl } from './beach-picture.decl';
export { order } from './beach-picture.decl';
import { COLORS } from '../../../src/data/colors';
import type { ResultFigure } from '../../../src/render/skins/item-image';
import type { BeachPicture } from '../../../src/ui/components/beach-picture';
import type { LibraryCase } from '../types';

const ADA: ResultFigure = { skin: { id: 'bumps', parts: ['cowboyhat', 'cowboyvest'] }, fill: COLORS.Orange[0], face: 'cheer', side: 0, colorEffects: true };
const OCEAN: ResultFigure = { skin: { id: 'bumps', parts: ['tophat', 'bowtie', 'blacksuit'] }, fill: COLORS.Blau[0], face: 'lost', side: 1, colorEffects: true };

const WIDE = { frame: 'wide', sky: 'online' } as const, TILE = { frame: 'tile' } as const;
/** The picture of every state and the looks of its wobbles. */
const PICTURES: Readonly<Record<string, readonly [BeachPicture, ...ResultFigure[]]>> = {
  figure: [{ ...WIDE, figures: 1 }, ADA],
  'two-figures': [{ ...WIDE, sky: 'local', figures: 2 }, ADA, OCEAN],
  text: [{ ...WIDE, content: '<p>2 : 1</p>' }],
  band: [{ ...WIDE, frame: 'band', figures: 1 }, ADA],
  stage: [{ frame: 'stage', sky: 'online' }],
  'sky-online': [{ ...TILE, sky: 'online' }], 'sky-solo': [{ ...TILE, sky: 'solo' }], 'sky-local': [{ ...TILE, sky: 'local' }],
  botEasy: [{ ...TILE, sky: 'solo', motif: 'botEasy' }], botMedium: [{ ...TILE, sky: 'solo', motif: 'botMedium' }], botHard: [{ ...TILE, sky: 'solo', motif: 'botHard' }],
  globe: [{ ...TILE, sky: 'online', motif: 'globe' }], trophy: [{ ...TILE, sky: 'local', motif: 'trophy' }],
  card: [{ frame: 'card', sky: 'solo', figures: 2, content: '<p>15:9</p>' }, ADA, OCEAN],
};

const beachPictureCases: LibraryCase[] = [{
  ...decl('beach-picture'), presentation: 'atom', cellHeight: 210, title: 'Beach picture · wobbles, text and props', group: 'Foundations', owners: ['m-me', 'm-leaderboard', 'm-replays'],
  description: 'The beach of the play tiles as a picture for card screens (#2881): the statistics and the leaderboard (#2882) and the replays (#2883). `wide` is the backdrop of wobbles or text, `tile` a small picture with a prop, `stage` the square beach behind the podium, `card` a replay. The sky names the kind of match: blue online, orange alone, green on one device.',
  sources: [{ file: 'src/ui/components/beach-picture.ts', symbol: 'beachPicture / paintBeachPictures', selector: '.beach' }, { file: 'src/render/beach-picture.ts', symbol: 'drawBeachPicture' }, { file: 'src/styles/components/beach-picture.css', symbol: '.beach', selector: '.beach' }],
  capabilities: 'Production beachPicture() and paintBeachPictures(). The sheet sets the size of the picture and the place of the wobbles, as each owning screen does.',
  expectations: decl('beach-picture').states.map(state => {
    const [{ figures = 0, motif, sky }] = PICTURES[state];
    return { state, selector: `.beach > .beach-back[data-sky="${sky}"]${motif ? `[data-motif="${motif}"]` : ':not([data-motif])'}[data-ready]`,
      ...(figures ? { also: `.beach > .beach-figure:nth-child(${figures + 1}) > canvas[data-ready]` } : { absent: '.beach-figure' }) };
  }),
  async mount() {
    const { beachPicture, paintBeachPictures } = await import('../../../src/ui/components/beach-picture');
    const [picture, ...looks] = PICTURES[new URLSearchParams(location.search).get('state') ?? 'figure'] ?? PICTURES.figure;
    const host = document.createElement('div');
    host.innerHTML = beachPicture(picture);
    document.body.append(host);
    const beach = host.querySelector<HTMLElement>('.beach')!;
    beach.style.cssText = { wide: 'height:178px;--fig:154px', band: 'height:52px;--fig:46px', tile: 'width:150px;height:68px', stage: 'width:178px;height:178px', card: 'width:360px;height:112px;--fig:92px', scene: 'width:340px;height:176px;--fig:96px' }[picture.frame];
    beach.querySelectorAll<HTMLElement>('.beach-figure').forEach((figure, i) => { figure.style.cssText = `${i ? 'right' : 'left'}:12%;bottom:12px`; });
    beach.querySelectorAll('p').forEach(p => { p.className = 'label'; p.style.cssText = 'position:relative;margin:24px;text-align:center'; });
    paintBeachPictures(host, looks);
    while (host.querySelector('canvas:not([data-ready])')) await new Promise(done => requestAnimationFrame(done));
  },
}];

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = beachPictureCases;
