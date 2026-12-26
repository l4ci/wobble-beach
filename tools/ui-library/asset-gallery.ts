import { BALL_ITEMS } from '../../src/data/balls';
import { CAREER } from '../../src/data/career';
import { COLORS, HAIR_BASE, HAIR_TINTS, PALETTES } from '../../src/data/colors';
import { COSMETIC_SETS } from '../../src/data/cosmetic-sets';
import { COLOR_ITEMS, ITEMS } from '../../src/data/items';
import { t, textKey } from '../../src/i18n';
import { ballThumb, BALL_STYLES } from '../../src/render/ball-styles';
import { chips } from '../../src/ui/components/chips';
import { drawResultWobble, ITEM_IMAGE_SIZE, renderItemImage } from '../../src/render/skins/item-image';
import { loadSkinParts } from '../../src/render/skins/registry';
import { drawSetThumb } from '../../src/render/skins/thumbnail';
import { itemLabel } from '../../src/ui/item-label';
import { CAREER_LOOK_COLOR } from '../../src/ui/screens/career-model';
import { cosmeticSetKey, inventoryCategoryKey, setCategoryKey } from '../../src/ui/text-keys';
import './asset-gallery.css';

interface Asset {
  id: string;
  name: string;
  category: string;
  keywords: string;
  image: HTMLCanvasElement | HTMLImageElement;
  swatch?: HTMLElement;
}

/** All members stay mounted and checkable. Filtering only hides the ones outside the selection. */
function gallery(root: HTMLElement, assets: Asset[]): void {
  root.classList.add('asset-gallery');
  root.insertAdjacentHTML('beforeend', `
    <div class="asset-filters">
      <input type="search" aria-label="Search assets" placeholder="Search by name or ID">
      <select aria-label="Asset category"><option value="">All categories</option></select>
      <output></output>
    </div>
    <div class="asset-grid" tabindex="0" role="region" aria-label="Asset previews"></div>`);
  const search = root.querySelector('input')!;
  const category = root.querySelector('select')!;
  const count = root.querySelector('output')!;
  const grid = root.querySelector('.asset-grid')!;
  const categories = new Set(assets.map(asset => asset.category));
  for (const name of categories) category.add(new Option(name, name));
  category.hidden = categories.size < 2;
  const entries = assets.map(({ id, name, category, keywords, image, swatch }) => {
    const figure = document.createElement('figure');
    figure.dataset.registryMember = id;
    const caption = document.createElement('figcaption');
    const code = document.createElement('code');
    code.textContent = id;
    caption.append(name, code);
    figure.append(image);
    if (swatch) figure.append(swatch);
    figure.append(caption);
    grid.append(figure);
    return { figure, category, id: id.toLowerCase(), text: [id, name, category, keywords].join(' ').toLowerCase() };
  });
  const filter = () => {
    const query = search.value.toLowerCase().trim();
    const exact = entries.some(entry => entry.id === query);
    let matches = 0;
    for (const entry of entries) {
      const match = exact ? entry.id === query || entry.id.startsWith(query + ':') : entry.text.includes(query);
      entry.figure.hidden = !!(category.value && category.value !== entry.category) || !match;
      if (!entry.figure.hidden) matches++;
    }
    count.textContent = matches ? `${matches} of ${entries.length}` : 'No matches. Clear the search or change category.';
    grid.scrollTop = 0;
  };
  search.addEventListener('input', filter);
  category.addEventListener('change', filter);
  filter();
}

export function itemGallery(root: HTMLElement): void {
  const tints = document.createElement('div');
  tints.className = 'asset-tints';
  tints.append('Hair tints');
  for (const [name, tint] of Object.entries({ base: HAIR_BASE, ...HAIR_TINTS })) {
    const swatch = document.createElement('span');
    swatch.dataset.registryState = `hair-tint:${name}`;
    swatch.title = name;
    swatch.setAttribute('role', 'img');
    swatch.setAttribute('aria-label', name);
    swatch.style.backgroundColor = tint.fill;
    swatch.style.borderColor = tint.edge;
    tints.append(swatch);
  }
  root.append(tints);
  gallery(root, ITEMS.map(item => ({
    id: item.id, name: itemLabel(item.id), category: item.slot === 'headShape' ? 'Head shapes' : t(inventoryCategoryKey(item.slot)),
    keywords: [item.slot, item.rarity, item.season, item.part].join(' '), image: renderItemImage(item.id),
  })));
}

export function setGallery(root: HTMLElement): void {
  gallery(root, COSMETIC_SETS.map(set => {
    const image = document.createElement('canvas');
    image.width = image.height = 160;
    drawSetThumb(image.getContext('2d')!, image.width, set.items, PALETTES.Orange);
    image.title = set.items.join(', ');
    return {
      id: set.id, name: t(cosmeticSetKey(set.id)), category: t(setCategoryKey(set.category)),
      keywords: [set.category, ...set.items, ...set.items.map(itemLabel)].join(' '), image,
    };
  }));
}

export async function careerGallery(root: HTMLElement): Promise<void> {
  const skins = CAREER.flatMap(league => league.opponents.map(async opponent => {
    const image = document.createElement('canvas');
    await loadSkinParts([opponent.skin]);
    drawResultWobble(image, { skin: opponent.skin, fill: CAREER_LOOK_COLOR, face: 'neutral', side: 0, colorEffects: true }, ITEM_IMAGE_SIZE);
    const { parts } = opponent.skin;
    image.title = parts.join(', ');
    return {
      id: opponent.id, name: t(opponent.nameKey), category: t(textKey(`screens.career.league.${league.id}`)),
      keywords: [league.id, opponent.skin.id, ...parts, ...parts.map(itemLabel)].join(' '), image,
    };
  }));
  gallery(root, await Promise.all(skins));
}

export function colorGallery(root: HTMLElement): void {
  gallery(root, COLOR_ITEMS.map(item => {
    const swatch = document.createElement('div');
    swatch.className = 'chips sw';
    const name = itemLabel(item.id);
    chips(swatch, [{ value: item.color, label: '', color: COLORS[item.color][0], title: name }], 'Orange', () => {});
    return {
      id: item.color, name, category: 'Colors', keywords: item.id, swatch, image: renderItemImage(item.id),
    };
  }));
}

export function ballGallery(root: HTMLElement): void {
  gallery(root, BALL_ITEMS.map(ball => {
    const image = new Image(64, 64);
    image.alt = '';
    image.src = ballThumb(BALL_STYLES[ball.id]);
    return { id: ball.id, name: itemLabel(ball.id), category: 'Balls', keywords: ball.season ?? '', image };
  }));
}
