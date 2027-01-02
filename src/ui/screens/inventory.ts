import '../../styles/components/category-nav.css';

import { RARITY_LEVEL, type Rarity } from '../../data/rarity';
import { levelFor } from '../../profile/level';
import { icon } from '../components/icon';
import type { EconomyPorts } from '../contracts/economy';
import { registry as marks } from '../../render/icons/mark-registry';
import { CATEGORY_TABS, SETS_ICON, colorBackground, cosmeticNameHtml, rarityAttributes, rarityLabel, rarityFilter, paintItemThumbs, setThumbHtml, setRarityItem, setPartsSpoken, swatchColors, variantSwatchHtml, lockSpoken, tileLockHtml } from '../cosmetic-tiles';
import { ballById, weekBall, DEFAULT_BALL, type BallId } from '../../data/balls';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import type { CosmeticSetUi, OutfitUi, ProfileActions, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { ITEM_SLOT_ORDER, colorOfItem, cosmeticById, type ItemSlot } from '../../data/items';
import { colorLabel, type ColorName } from '../../data/colors';
import type { Profile, SkinRef } from '../../config/types';
import type { SeasonId } from '../../data/seasons';
import { seasonPicks, type SeasonPicks } from '../../data/season-picks';
import { themeWeekOf } from '../../data/theme-weeks';
import type { CosmeticSet } from '../../data/cosmetic-sets';
import { setLoadoutIds } from '../../profile/cosmetic-sets';
import type { CosmeticCategory } from '../../profile/categories';
import type { InventoryLabels, InventoryTileInput, InventoryTab, WardrobeOpenOptions, Swatch, Tile, WardrobeSet } from '../contracts/inventory';
import { SETS_TAB, isShopTab, shopTabSeason, setBuyStatus, hasBoughtItem } from '../../profile/shop';
import type { FootAction } from '../item-foot-model';
import type { ItemBarView } from '../item-foot';
import { inventoryPreviewSkin, inventoryView, swipeCategory, swipeStep, tapFor, tilesFor as modelTilesFor, variantBarFor, wardrobeSeasonSets, wardrobeSetSections, wardrobeTabs, wardrobeStartTab, weekEndKey, daysLeftText, countdownText, tabOfEntry, categoryEntryOf, wardrobeCategories, searchTiles, tileOfItem, type WardrobeCategory, wearsSaved } from './inventory-model';
import { $, $opt, closestTarget, esc } from '../dom';
import { itemFootView, liveButton, renderItemBar, shopButton } from '../item-foot';
import { ownSetBar, ownSetsHtml, type OwnSetsAction } from '../own-sets';
import { emptyState, paintEmptyStates } from '../components/empty-state';
import { searchFieldHtml, searchIcon } from '../components/search-field';
import { dismissStack } from '../dismiss-stack';
import { foldName, nameMatches } from './name-search';
import { itemLabel, variantName, partLabel } from '../item-label';
import { closeButton } from '../components/close-button';
import { breakNames } from '../components/text-fit';
import { bindChipRow, chipId, renderChipRow, revealActiveChip, type ChipSpec } from '../components/chip-row';
import { bindCategoryNav, centreCategory, renderCategoryNav } from '../components/category-nav';
import { bindPullSheet } from '../components/pull-sheet';
import { menuZoom } from '../zoom';
import { insertCard, setCardTitle, type ScreenHandle } from './types';
import { overlayHeadHtml } from '../components/gold-chip';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { shownEconomy } from '../../profile/economy';
import { cosmeticSetKey, inventoryCategoryKey, seasonKey, seasonNameKey, setCategoryKey } from '../text-keys';
import { INVENTORY_DEF } from './defs';
import { runPurchase } from '../purchase-flow';

/** The wardrobe's element ids in the shared selected-item bar (#1683). */
const BAR_IDS = { strip: 'inv-vbar', row: 'inv-buybar', line: 'inv-buy-line', name: 'inv-buy-name', price: 'inv-buy-price', buy: 'inv-buy', cancel: 'inv-no' } as const;
const PULL = `<button type="button" class="inv-pull" id="inv-pull" aria-expanded="false" aria-controls="inv-grid" data-i18n-aria-label="screens.inv.largerList"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 15l7-7 7 7"/></svg></button>`;
const SEARCH_BUTTON = `<button type="button" class="helpbtn inv-search-btn" id="inv-search-open" aria-expanded="false" aria-controls="inv-search" data-i18n-aria-label="screens.inv.search.open">${searchIcon('inv-search-icon')}</button>`;
const HTML = `<div id="m-inventory" class="cv" hidden>
      ${overlayHeadHtml('inv', PULL + SEARCH_BUTTON)}
      <div class="chip-row inv-cats" id="inv-cats" data-i18n-aria-label="screens.inv.categories"></div>
      ${searchFieldHtml('inv-search', { label: 'screens.inv.search.label', clear: 'screens.friends.search.clear', maxLength: 40 })}
      <div class="inv-body">
        <div class="chip-row inv-cats inv-subcats" id="inv-subcats" data-i18n-aria-label="screens.inv.subcategories" hidden></div>
        <div class="inv-grid" id="inv-grid" role="tabpanel"></div>
      </div>
      <div class="inv-foot item-bar" id="inv-foot" hidden></div>
      ${closeButton('inv-back', 'screens.inv.back')}
    </div>`;

export { INVENTORY_DEF } from './defs';

/** render() hides tabs without items (empty when a slot has no items). */
export const SLOTS = CATEGORY_TABS;

/** Narrow a `data-` string back to its category or slot, without a cast; undefined when it names neither. */
const categoryOf = (v: string | undefined): CosmeticCategory | undefined => SLOTS.find(c => c.slot === v)?.slot;
/** Showcase and category chips share the same selection and swipe controls. */
const tabOf = (v: string | undefined): InventoryTab | undefined => isShopTab(v) ? v : categoryOf(v);
const itemSlotOf = (v: string | undefined): ItemSlot | undefined => ITEM_SLOT_ORDER.find(s => s === v);

/** One cell size per drawer width (#2295): the fewest columns whose previews stay within the maximum, never under the minimum.
 * The item count and the drawer height change only the rows and the scroll length, so every category shares the size. */
function fitCells(width: number, minimum: number, maximum: number, gap: number, extraWidth: number): { columns: number; size: number } {
  const most = Math.max(1, Math.floor((width + gap) / (minimum + extraWidth + gap)));
  const columns = Math.min(most, Math.max(1, Math.ceil((width + gap) / (maximum + extraWidth + gap))));
  const size = (width - gap * (columns - 1)) / columns - extraWidth;
  return { columns, size: Math.max(minimum, Math.min(maximum, Math.floor(size))) };
}

/** Part id of the Random tile in the ball and colour grids. */
const RANDOM_PART = 'random';
/** How long after a swipe's release a pointer click still belongs to that swipe (#1556). */
const SWIPE_CLICK_MS = 500;

export type { BuyBar, Swatch, TapTarget, Tile } from '../contracts/inventory';

export const inventoryLabels = (): InventoryLabels => ({
  random: t('screens.common.random'), item: itemLabel, part: partLabel, color: colorLabel,
  gold: n => t('screens.common.gold', { n }),
});
export const tilesFor = (slot: InventoryTab, p: InventoryTileInput, shown?: ReadonlySet<Rarity>): Tile[] => modelTilesFor(slot, p, inventoryLabels(), shown);

export interface InventoryHandle extends ScreenHandle { show(options?: WardrobeOpenOptions): void; dispose(): void; readonly previewBall: BallId | null; readonly previewColor: ColorName | null }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface InventoryPorts {
  /** The server's numbers while its economy is live (#1346). */
  cloud?: { economy?: EconomyPorts } | null;
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'buyItem' | 'focusMenuFigure'>;
  profileActions: Pick<ProfileActions, 'equip' | 'equipRandom' | 'preview' | 'clearPreview' | 'unequip'>;
  query: Pick<SessionQuery, 'blobColor' | 'itemSeasons' | 'itemSeasonRemaining' | 'figureCategoryAt'>;
  /** Pin the release ceiling for deterministic fixtures. */
  newUpTo?: string;
  session: SessionView;
  /** Cosmetic sets (#1282). Fixtures supply the same list and action ports as production. */
  sets?: Pick<CosmeticSetUi, 'list' | 'equipSet' | 'previewSet'> & Partial<Pick<CosmeticSetUi, 'buySet'>>;
  /** The player's own sets (#2687); absent, the Sets tab shows only the built-in ones. */
  outfits?: OutfitUi;
}

/** One wardrobe tile. Pure markup from the tile and the saved profile, so the UI library shows every state with it (#2804). `blocked`: why Buy does not work now, see `ItemLock`. */
export function itemTileHtml(tile: Tile, profile: Pick<Profile, 'ball' | 'color'> | null | undefined, picked = false, blocked?: string): string {
  const barred = variantBarFor(tile) !== null;
  const dots = tile.swatches.map(w => {
    const { bg, edge } = swatchColors(tile.part, w.tint);
    return `<span class="inv-dot${w.on ? ' on' : ''}" style="background:${bg};border-color:${edge}"></span>`;
  }).join('');
  const thumb = tile.swatches.find(w => w.on)?.id ?? tile.id;
  const isRandom = tile.part === RANDOM_PART;
  const ball = isRandom && tile.slot === 'ball' ? ballById(profile?.ball ?? DEFAULT_BALL) : ballById(tile.id);
  const color = isRandom && tile.slot === 'color' ? profile?.color : colorOfItem(tile.id);
  const dice = isRandom ? `<span class="inv-dice" aria-hidden="true">${icon('mark:dice', marks)}</span>` : '';
  const thumbHtml = dice + (color ? `<span class="inv-color" style="background:${colorBackground(color)}"></span>` : ball ? `<img width="64" height="64" alt="" data-ball-thumb="${ball.id}" src="${ballThumb(BALL_STYLES[ball.id])}">` : `<canvas width="64" height="64" data-thumb="${esc(thumb)}"></canvas>`);
  return `<div class="inv-tile${tile.worn ? ' on' : ''}${picked && barred ? ' picked' : ''}${tile.owned ? '' : ' locked'}"${isRandom ? '' : rarityAttributes(thumb)}>` +
    `<button class="inv-main" data-part="${esc(tile.part)}"${ball || color ? ` aria-pressed="${tile.worn}"` : ''}>${thumbHtml}` +
    `${cosmeticNameHtml(tile.name, isRandom ? RANDOM_PART : thumb, 'card')}${tile.owned ? '' : tileLockHtml({ status: tile.status, price: tile.price, blocked })}${tile.worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}</button>` +
    (dots ? `<div class="inv-dots${barred ? ' hint' : ''}"${barred ? ' aria-hidden="true"' : ''}>${dots}</div>` : '') + `</div>`;
}

/** Wardrobe: categories and tile grid; equipping acts at once on the menu figure and is saved at once. */
export function mountInventory(root: HTMLElement, ctx: InventoryPorts): InventoryHandle {
  const el = insertCard(root, INVENTORY_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let cat: InventoryTab = 'color';   // Screen-lokaler Zustand (D28)
  let shownTabs: InventoryTab[] = [];
  let lastSeason: InventoryTab | undefined;   // the season last shown: its button opens it again (#2608)
  let picked: string | null = null;   // part whose variants the bar shows (#671); cleared with the category
  let filterLevel = 1;
  let shown = new Set<Rarity>();
  const legend = rarityFilter($('inv-rarity-help'), { shown: () => shown, level: () => filterLevel, change: (rarity, enabled) => {
    if (enabled) shown.add(rarity); else shown.delete(rarity);
    choices++; dropPreview(); picked = null; selectedSet = null; render();
  } });
  let selectedSet: string | null = null;
  // The one rule for the form (#2934), the same as in the styles: upright (a square window counts) the sheet with a category row and two heights,
  // else the side panel with a category column.
  const portrait = typeof matchMedia === 'undefined' ? null : matchMedia('(orientation:portrait)');
  const upright = (): boolean => portrait?.matches ?? false;
  let tall = false;
  let browsing: { tall: boolean; scroll: number } | null = null;   // where the list was when the item bar opened
  let barFor: string | null = null;   // the choice the item bar is open for
  let visit = 0;   // counts wardrobe visits: a purchase answer belongs to the visit that started it (#2576)
  let choices = 0;   // counts the player's own selection changes; a render that drops a bought set is none (#2714)
  let preview: string | null = null;   // item not owned that the figure currently wears on trial; never saved
  let trialSet: CosmeticSet | null = null;   // set not fully owned that the figure wears on trial: all its parts, colour and ball (#2610); never saved

  let ownAct: OwnSetsAction | null = null;   // what the player does with the own sets (#2687): a slot on trial, a slot to choose, or the question before one is replaced

  /** The text of the search field (#3312); null while the field is closed. */
  let search: string | null = null;
  let beforeSearch = { scroll: 0, tall: false };   // the tab as the player left it
  let offSearch: (() => void) | null = null;
  /** The search that fills the grid: none while the field is closed or holds no text, then the grid shows the tab. */
  const query = (): string | undefined => search !== null && foldName(search) ? search : undefined;
  const searchText = $<HTMLInputElement>('inv-search-text');

  /** Only parts are tried on the figure; ball and colour have their own previews. */
  const previewSkin = (skin: SkinRef): SkinRef => inventoryPreviewSkin(skin, preview);
  function title(): void { if (!el.hidden) setCardTitle(t('screens.title.wardrobe')); }
  const variantLabel = (id: string): string => { const v = id.split(':')[1]; return v ? variantName(v) : t('screens.inv.default'); };
  /** Variant bar (#671): one 44px target per colour of the picked part; locked ones carry lock and price. */
  function variantBarHtml(tile: Tile, variants: Swatch[], blocked?: string): string {
    return variants.map(w => {
      const lock = w.owned ? undefined : { status: w.status, price: w.price, blocked };
      return variantSwatchHtml({ part: tile.part, id: w.id, tint: w.tint, on: w.on, lock,
        label: [`${tile.name} ${variantLabel(w.id)}`, rarityLabel(w.id), lock && lockSpoken(lock)].filter(Boolean).join(', ') });
    }).join('');
  }
  /** Complete and incomplete sets use one canonical card and the same category grouping. */
  const setSections = () => ctx.sets && s.profile ? wardrobeSetSections(s.profile, ctx.sets.list, ctx.query.itemSeasons?.() ?? [], shown) : [];
  /** A season tab's sets (#2491): the same entries and cards as the Sets tab. */
  const seasonSets = (season: SeasonId | undefined) => season && ctx.sets && s.profile ? wardrobeSeasonSets(s.profile, ctx.sets.list, season, ctx.query.itemSeasons?.() ?? [], shown) : [];
  /** The sets of the Sets tab whose name holds the search text. */
  const foundSets = (text: string) => setSections().flatMap(section => section.entries).filter(set => nameMatches(t(cosmeticSetKey(set.id)), text));
  /** One item-sized card per set: a dressed wobble and rarest-member border, with the ownership list spoken.
   * `lock`: the level the player still needs, in a theme week or a season, which show every set. Screen readers get the set name and rarity as the group name, the wear action, and every part with its ownership state. */
  function setCardHtml(w: WardrobeSet, lock?: Parameters<typeof tileLockHtml>[0]): string {
    const name = t(cosmeticSetKey(w.id)), nameId = `inv-set-${esc(w.id)}`;
    const saving = w.fullPrice - w.price;
    const price = t('screens.common.gold', { n: w.price }), full = t('screens.common.gold', { n: w.fullPrice });
    const note = w.complete ? t('screens.inv.setComplete') : w.offered ? saving > 0 ? t('screens.shop.setPrice', { price, full }) : price : null;
    const spoken = [...setPartsSpoken(w.parts), ...note ? [note] : [], ...lock ? [lockSpoken(lock)] : [], ...w.worn ? [t('screens.inv.equipped')] : []].join(', ');
    const items = w.parts.map(p => p.id), rarityItem = setRarityItem(items);
    const prices = !w.complete && w.offered ? `<span class="inv-set-prices"><span>${esc(price)}</span>${saving > 0 ? ` <s>${esc(full)}</s>` : ''}</span>` : '';
    const body = `${setThumbHtml(items)}<span id="${nameId}">${cosmeticNameHtml(name, rarityItem, 'card')}</span>${prices}${lock ? tileLockHtml(lock) : ''}${w.worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}`;
    const main = w.complete || w.offered
      ? `<button type="button" class="inv-main" ${w.complete ? 'data-wear-set' : 'data-buy-set'}="${esc(w.id)}" data-part="set:${esc(w.id)}" aria-label="${esc(w.complete ? name : t('screens.shop.buy') + ': ' + name)}">${body}</button>`
      : `<div class="inv-main">${body}</div>`;
    return `<div class="inv-tile inv-set${selectedSet === w.id ? ' picked' : ''}${w.complete ? ' complete' : ''}${w.worn ? ' on' : ''}" data-set="${esc(w.id)}"${rarityAttributes(rarityItem)} role="group" aria-labelledby="${nameId}">` + main +
      (w.complete ? `<small class="inv-set-done sr-only" aria-hidden="true">${esc(t('screens.inv.setComplete'))}</small>` : '') +
      `<span class="sr-only">${esc(spoken)}</span></div>`;
  }
  /** A ball as the picture on a button. */
  const ballArt = (id: BallId): string => `<img class="cat-art" alt="" src="${ballThumb(BALL_STYLES[id])}">`;
  /** The ball of a holiday or a theme week (#3137); none when it has no ball, then its button keeps the clock. */
  const seasonArt = (season: SeasonId | undefined): string | undefined => { const ball = season && weekBall(season); return ball && ballArt(ball.id); };
  const tabChip = (id: InventoryTab): ChipSpec => {
    const season = shopTabSeason(id), category = SLOTS.find(c => c.slot === id);
    return { id, icon: season ? 'achievement:clock' : category!.ic, label: season ? t(seasonNameKey(season)) : t(inventoryCategoryKey(category!.slot)), art: seasonArt(season) };
  };
  /** The worn item of a category, as the picture on its button; none for New, Seasons, Sets and an empty slot. */
  function wornArt(id: WardrobeCategory): string | undefined {
    const p = s.profile; if (!p || id === 'featured' || id === 'seasons' || id === 'sets') return undefined;
    const worn = tilesFor(id, { ...p, seasons: ctx.query.itemSeasons?.() ?? [], newUpTo: ctx.newUpTo }).find(tile => tile.worn);
    if (!worn || worn.part === 'bumps') return undefined;
    const item = worn.part === RANDOM_PART ? id === 'ball' ? p.ball ?? DEFAULT_BALL : null : worn.swatches.find(w => w.on)?.id ?? worn.id;
    const color = item ? colorOfItem(item) : p.color, ball = item ? ballById(item) : undefined;
    return color ? `<span class="cat-art cat-color" style="background:${colorBackground(color)}"></span>`
      : ball ? ballArt(ball.id) : `<canvas class="cat-art" width="54" height="54" data-thumb="${esc(item!)}"></canvas>`;
  }
  /** One button for all running seasons, with the ball of the first (#3137). A theme week (#2950) stands first and gives it its name. */
  function seasonsChip(): ChipSpec {
    const first = shownTabs.map(shopTabSeason).find(Boolean), week = themeWeekOf(first);
    return { id: 'seasons', icon: 'achievement:clock', label: week ? t(seasonNameKey(week)) : t('screens.inv.seasons'), art: seasonArt(first) };
  }
  const categorySpec = (id: WardrobeCategory): ChipSpec => id === 'featured' ? { id, icon: 'achievement:star', label: t('screens.shop.new') }
    : id === 'seasons' ? seasonsChip()
      : id === 'sets' ? { id, icon: SETS_ICON, label: t('screens.shop.sets') } : { ...tabChip(id), art: wornArt(id) };
  /** The selected chip of the lowest row shown: where keyboard and pad focus lands after a swipe or a tab that went away. */
  const activeChip = (): HTMLElement | null => $($('inv-subcats').hidden ? 'inv-cats' : 'inv-subcats').querySelector('[data-chip][aria-selected="true"]');
  const revealChips = (): void => { centreCategory($('inv-cats')); revealActiveChip($('inv-subcats')); };
  /** The category buttons, and the running seasons above the items while two or more run (#2608). */
  function renderChips(): void {
    const rows = [$('inv-cats'), $('inv-subcats')];
    const kept = rows.map(row => ({ row, scrollLeft: row.scrollLeft, scrollTop: row.scrollTop, focused: row.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.chip : undefined }));
    const tabs = s.profile ? shownTabs : [], seasons = shopTabSeason(cat) ? tabs.filter(tab => shopTabSeason(tab)) : [], two = seasons.length > 1;
    renderCategoryNav(rows[0], wardrobeCategories(tabs).map(categorySpec), categoryEntryOf(cat), 'inv-grid', !upright());
    paintItemThumbs(rows[0], ctx.query.blobColor(0), 27);
    rows[1].hidden = !two;
    el.classList.toggle('inv-two-rows', two);
    renderChipRow(rows[1], two ? seasons.map(tabChip) : [], cat, 'inv-grid', 'inv-sub');
    $('inv-grid').setAttribute('aria-labelledby', two ? chipId('inv-sub', cat) : chipId('inv-grid', categoryEntryOf(cat)));
    for (const { row, scrollLeft, scrollTop, focused } of kept) {
      if (focused) row.querySelector<HTMLButtonElement>(`[data-chip="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
      row.scrollLeft = scrollLeft; row.scrollTop = scrollTop;
    }
  }
  const noResultHtml = (): string => emptyState({ scene: 'search', title: t('screens.inv.search.none'), text: t('screens.inv.search.noneText'), textClass: 'inv-search-none',
    action: `<button type="button" class="btn primary" id="inv-search-reset" data-search-reset>${esc(t('screens.friends.search.clear'))}</button>` });
  /** What the footer button does right now; set by render(). Equip wears the item, only then is the outfit saved (#1237). */
  let footAction: { id: string; action: FootAction } | null = null;
  let previewOrigin: { part?: string; id?: string; none?: string } | null = null;
  const tileFocus = (button: HTMLElement) => ({ part: button.dataset.part, id: button.dataset.id, none: button.dataset.none });
  /** Focuses the button again after a render. A colour's button goes away with the item bar: then the tile of its item takes the focus. */
  function focusTile(target: typeof previewOrigin): void {
    if (!target) return;
    const tiles = [...$('inv-grid').querySelectorAll<HTMLButtonElement>('button')];
    const button = [...tiles, ...$opt('inv-vbar')?.querySelectorAll<HTMLButtonElement>('button') ?? []].find(button =>
      button.dataset.part === target.part && button.dataset.id === target.id && button.dataset.none === target.none);
    (button ?? tiles.find(tile => target.part && tile.dataset.part === target.part))?.focus({ preventScroll: true });
  }
  /** A Buy button as the server's economy allows it now: no connection or a purchase in flight turns it off (#1346 slice 4). */
  const liveBuy = (profileId: string, button: { label: string; disabled: boolean }) =>
    liveButton(button, ctx.cloud?.economy?.mode?.(profileId) ?? 'local', ctx.cloud?.economy?.busy?.(profileId) ?? false);
  function selectedSetBar(sets: readonly WardrobeSet[]): ItemBarView | null {
    const p = s.profile, chosen = sets.find(set => set.id === selectedSet && (set.complete || set.offered));
    const definition = ctx.sets?.list.find(set => set.id === selectedSet);
    if (!p || !chosen || !definition) { dropPreview(); selectedSet = null; return null; }
    const line = () => cosmeticNameHtml(t(cosmeticSetKey(chosen.id)), setRarityItem(chosen.parts.map(part => part.id)), 'foot');
    // An owned set is on trial like an own set: only this button wears it (#3321).
    if (chosen.complete) {
      footAction = { id: chosen.id, action: 'equip' };
      return { strip: null, stripLabel: t('screens.shop.setItems'), line: { nameHtml: line(), priceText: '', priceShort: false },
        button: { label: t(chosen.worn ? 'screens.inv.equipped' : 'screens.inv.equip'), disabled: chosen.worn, data: {} } };
    }
    const own = s.stats[p.id], { gold, xp } = shownEconomy(ctx.cloud?.economy?.shown(p.id), own);
    if (!own) return null;
    const status = setBuyStatus(p, { ...own, gold, xp }, definition, ctx.query.itemSeasons?.() ?? []);
    const named = shopButton(status, chosen.price), button = liveBuy(p.id, named);
    const money = (n: number) => t('screens.common.gold', { n });
    const saving = chosen.fullPrice - chosen.price;
    const strip = chosen.parts.map(part => `<${part.owned ? 's' : 'span'} class="set-part${part.owned ? ' owned' : ''}"><b>${esc(itemLabel(part.id))}</b><small>${esc(money(cosmeticById(part.id)?.price ?? 0))}</small></${part.owned ? 's' : 'span'}>`).join('');
    return { strip, stripLabel: t('screens.shop.setItems'),
      line: { nameHtml: line(), priceText: status.kind === 'buyable' && button === named ? '' : money(chosen.price), priceShort: status.kind === 'short',
        ...saving > 0 ? { fullText: money(chosen.fullPrice), saveText: t('screens.shop.setSave', { gold: money(saving) }) } : {} },
      button: { ...button, disabled: button.disabled || !ctx.sets?.buySet, data: { 'buy-set': chosen.id } }, earning: !hasBoughtItem(p.inventory) };
  }
  const countdownLabel = (season: NonNullable<ReturnType<typeof shopTabSeason>>) => {
    const left = ctx.query.itemSeasonRemaining?.(season);
    if (themeWeekOf(season)) return t(weekEndKey(left));
    return seasonPicks(season) ? daysLeftText(left ?? 0) : t('screens.shop.endsIn', { time: countdownText(left ?? 0) });
  };
  /** A set card with the level its player still needs. */
  function leveledSetHtml(set: WardrobeSet): string {
    const p = s.profile, own = p && s.stats[p.id], definition = ctx.sets?.list.find(entry => entry.id === set.id);
    if (!p || !own || !definition || set.complete) return setCardHtml(set);
    const { gold, xp } = shownEconomy(ctx.cloud?.economy?.shown(p.id), own);
    const status = setBuyStatus(p, { ...own, gold, xp }, definition, ctx.query.itemSeasons?.() ?? []);
    return setCardHtml(set, status.kind === 'level' ? { status, price: set.price } : undefined);
  }
  /** A heading of the season category with a small text after it. */
  const seasonHead = (text: string, small: string, id = '') => `<h2 class="section-head inv-setsec inv-week-head"${id && ` id="${id}"`}>${esc(text)} ${small}</h2>`;
  /** The heading of what is sold only now, with the time that is left. */
  const onlyNowHead = (text: string, season: SeasonId) => seasonHead(text, `<small id="inv-countdown" data-season="${esc(season)}">${esc(countdownLabel(season))}</small>`);
  /** A theme week (#2950): the balls that are sold only now, then the sets of the week, each with the level it still needs. */
  function weekHtml(week: SeasonId, balls: readonly string[], sets: readonly WardrobeSet[]): string {
    return onlyNowHead(t('screens.inv.week.only'), week) +
      `${balls.join('')}<p class="inv-week-note">${esc(t(balls.length > 1 ? 'screens.inv.week.noteAll' : 'screens.inv.week.note'))}</p>` +
      `<h2 class="section-head inv-setsec" id="inv-season-sets">${esc(t('screens.inv.week.sets'))}</h2>${sets.map(leveledSetHtml).join('')}`;
  }
  /** Spring, summer or autumn (#3143): what is sold only now, then the sets and the items that fit and stay on sale all year. */
  function seasonHtml(season: SeasonId, picks: SeasonPicks, tiles: readonly Tile[], tilesHtml: readonly string[], sets: readonly WardrobeSet[]): string {
    const setsOf = (fit: boolean) => sets.filter(set => picks.sets.includes(set.id) === fit).map(leveledSetHtml).join('');
    const itemsOf = (fit: boolean) => tilesHtml.filter((_, i) => [tiles[i]!.id, tiles[i]!.part].some(id => picks.items.includes(id)) === fit).join('');
    const allYear = `<small>${esc(t('screens.inv.fit.year'))}</small>`;
    return onlyNowHead(t(seasonKey(season)), season) + setsOf(false) + itemsOf(false) +
      seasonHead(t('screens.inv.fit.sets'), allYear, 'inv-season-sets') + setsOf(true) +
      seasonHead(t('screens.inv.fit.items'), allYear, 'inv-season-items') + itemsOf(true);
  }
  let ticker: ReturnType<typeof setInterval> | undefined;
  let disposed = false;
  function stopCountdown(): void { if (ticker !== undefined) { clearInterval(ticker); ticker = undefined; } }
  function syncCountdown(): void {
    const want = !disposed && !el.hidden && query() === undefined && !!shopTabSeason(cat) && !!ctx.query.itemSeasonRemaining;
    if (!want) stopCountdown();
    else if (ticker === undefined) ticker = setInterval(() => {
      if (el.hidden || !shopTabSeason(cat)) { syncCountdown(); return; }
      const season = shopTabSeason(cat)!;
      if (!(ctx.query.itemSeasons?.() ?? []).includes(season)) { render(); return; }
      $('inv-countdown').textContent = countdownLabel(season);
    }, 1000);
  }
  const visibility = typeof MutationObserver === 'undefined' ? undefined : new MutationObserver(() => { syncCountdown(); if (el.hidden) placeTitle(); });   // the ribbon belongs to the next screen again
  visibility?.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  function dispose(): void { offSearch?.(); legend.close(); disposed = true; stopCountdown(); visibility?.disconnect(); resizeObserver.disconnect?.(); stopNav(); portrait?.removeEventListener('change', turned); document.fonts?.removeEventListener('loadingdone', sizeGrid); }
  function render(): void { draw(); followBar(); }
  function draw(): void {
    const active = document.activeElement;
    const focusedTile = active instanceof HTMLElement && ($('inv-grid').contains(active) || !!$opt('inv-vbar')?.contains(active)) ? tileFocus(active) : null;
    const barButton = (active as HTMLElement | null)?.id, restoreOrigin = barButton === 'inv-buy' || barButton === 'inv-no';
    const gridScroll = $('inv-grid').scrollTop;
    title();
    const p = s.profile; if (!p) return;
    const seasons = ctx.query.itemSeasons?.() ?? [];
    const tabs = wardrobeTabs(seasons, ctx.newUpTo);
    let changedTab = false;
    if (!tabs.includes(cat)) {
      changedTab = true;
      dropPreview(); picked = null; selectedSet = null;
      const prior = shownTabs.indexOf(cat);
      cat = shopTabSeason(cat) ? (prior < 0 ? undefined : shownTabs.slice(prior + 1).find(id => tabs.includes(id))) ?? SETS_TAB : wardrobeStartTab(seasons, ctx.newUpTo);
    }
    shownTabs = tabs;
    if (shopTabSeason(cat)) lastSeason = cat;
    const sets = setSections(), ownState = ctx.outfits?.state() ?? 'off';
    // A sign-out or another device's save can take the slot away while it is on trial.
    if (ownAct && (ownState !== 'on' || ownAct.kind !== 'choose' && !p.outfits?.[ownAct.slot])) dropPreview();
    $('inv-foot').classList.toggle('own-bar', !!ownAct);
    const found = query();
    if (cat === SETS_TAB && found === undefined) {
      $('inv-gold').textContent = String(shownEconomy(ctx.cloud?.economy?.shown(p.id), s.stats[p.id]).gold);   // the server's balance while its economy is live (#1346)
      legend.render();
      footAction = null;
      renderItemBar($('inv-foot'), ownAct ? ownSetBar(p, ownAct) : selectedSetBar(sets.flatMap(section => section.entries)), BAR_IDS);
      renderChips();
      $('inv-grid').innerHTML = ownSetsHtml(ownState, p, ownAct) + sets.map(sec => `<h2 class="section-head inv-setsec" id="inv-setsec-${sec.category}">${esc(t(setCategoryKey(sec.category)))}</h2>${sec.entries.map(set => setCardHtml(set)).join('')}`).join('');
      paintEmptyStates($('inv-grid'), p, true);   // the wardrobe is locked where skins are off
      $('inv-grid').scrollTop = gridScroll;
      focusTile(focusedTile);
      // Signing in or out swaps the invitation and the slots: the focus stays in the section.
      if (focusedTile?.part?.startsWith('own:') && !$('inv-grid').contains(document.activeElement)) $('inv-grid').querySelector<HTMLElement>('[data-own-save], [data-own-signin]')?.focus({ preventScroll: true });
      if (restoreOrigin && (selectedSet || ownAct)) $opt(barButton)?.focus({ preventScroll: true });
      if (changedTab) { revealChips(); activeChip()?.focus({ preventScroll: true }); }
      sizeGrid(); syncCountdown();
      if (ownAct) paintItemThumbs($('inv-foot'), ctx.query.blobColor(0));
      return;
    }
    // The server's gold while its economy is live (#1346): the price check and the shown balance read the same number.
    const own = s.stats[p.id], { gold, xp } = shownEconomy(ctx.cloud?.economy?.shown(p.id), own);
    const view = inventoryView({ profile: p, stats: own && { ...own, gold, xp }, category: cat === SETS_TAB ? 'color' : cat, query: found, picked, preview, seasons, newUpTo: ctx.newUpTo, shown }, inventoryLabels());
    $('inv-gold').textContent = String(gold);
    legend.render();
    const { barTile, variants } = view;
    // The price tags follow the Buy button (#2804): none while the button is off for a reason other than gold, level or season.
    const buyNow = liveBuy(p.id, { label: '', disabled: false }), blocked = buyNow.disabled ? buyNow.label : undefined;
    footAction = null;
    const season = found === undefined ? shopTabSeason(cat) : undefined, setsOfSeason = found === undefined ? seasonSets(season) : foundSets(found);
    let barView: ItemBarView | null = selectedSet ? selectedSetBar(setsOfSeason) : null;
    const b = view.buyBar;
    if (!barView && !b.hidden && b.actionId && b.status) {
      const foot = itemFootView({ id: b.actionId, status: b.status, action: b.action, price: b.price });
      // A buyable item while the server owns the economy: no connection, or a purchase in flight (#1346 slice 4).
      const button = b.action === 'buy' ? liveBuy(p.id, { label: foot.label, disabled: b.disabled }) : { label: foot.label, disabled: b.disabled };
      // The button that names the price is the one place for it (#3262).
      const line = b.status.kind === 'buyable' && button.label === foot.label ? { ...foot, priceText: foot.besidePrice } : foot;
      barView = { strip: barTile && variants ? variantBarHtml(barTile, variants, blocked) : null, line, button: { ...button, data: {} }, cancel: b.cancelVisible, earning: !hasBoughtItem(p.inventory) };
      footAction = { id: b.actionId, action: b.action };
    }
    renderItemBar($('inv-foot'), barView, BAR_IDS);
    renderChips();
    const none = view.none ?
      `<div class="inv-tile${view.none.worn ? ' on' : ''}"><button class="inv-main" data-none="${view.none.slot}"><span class="inv-x">∅</span><b>${t('screens.inv.none')}</b>${view.none.worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}</button></div>` : '';
    // A season with sets shows them first under their own heading, then its single items (#2491); no set, no headings.
    const sectionHead = (id: string, key: 'screens.shop.sets' | 'screens.inv.items') => `<h2 class="section-head inv-setsec" id="inv-season-${id}">${esc(t(key))}</h2>`;
    const setsHtml = setsOfSeason.length ? sectionHead('sets', 'screens.shop.sets') + setsOfSeason.map(set => setCardHtml(set)).join('') + (view.tiles.length ? sectionHead('items', 'screens.inv.items') : '') : '';
    const tilesHtml = view.tiles.map(tile => itemTileHtml(tile, s.profile, picked === tile.part, blocked));
    const picks = seasonPicks(season);
    $('inv-grid').innerHTML = season && picks ? seasonHtml(season, picks, view.tiles, tilesHtml, setsOfSeason)
      : season && themeWeekOf(season) ? weekHtml(season, tilesHtml, setsOfSeason)
      : (season ? `<p class="inv-countdown" id="inv-countdown" data-season="${esc(season)}">${esc(countdownLabel(season))}</p>` : '') + setsHtml + none + tilesHtml.join('');
    if (found !== undefined) {
      $('inv-grid').setAttribute('aria-labelledby', searchText.id);
      if (!view.tiles.length && !setsOfSeason.length) $('inv-grid').innerHTML = noResultHtml();
      paintEmptyStates($('inv-grid'), p, true);
    }
    $('inv-grid').scrollTop = gridScroll;
    const strip = $opt('inv-vbar'); if (strip) revealPickedSwatch(strip);
    focusTile(focusedTile ?? (restoreOrigin && !preview ? previewOrigin : null));
    // The bar is rebuilt on every render (#1683): a render that keeps the trial item (a gold change, a pending purchase) gives
    // keyboard and pad focus back to the same button.
    // A selected set's Buy keeps the focus the same way (#2491).
    if (restoreOrigin && preview || barButton === 'inv-buy' && selectedSet) $opt(barButton)?.focus({ preventScroll: true });
    if (changedTab) { revealChips(); activeChip()?.focus({ preventScroll: true }); }
    sizeGrid(); syncCountdown();
  }
  function setTall(on: boolean): void {
    tall = on;
    el.classList.toggle('inv-tall', on);
    $('inv-pull').setAttribute('aria-expanded', String(on));
  }
  /** The tile of the current choice, or of the last one after its bar closed. */
  function chosenTile(): HTMLElement | null {
    const part = selectedSet ? `set:${selectedSet}` : ownAct ? `own:${ownAct.kind === 'choose' ? 0 : ownAct.slot}` : picked ?? previewOrigin?.part;
    return part ? $('inv-grid').querySelector(`[data-part="${CSS.escape(part)}"]`)?.closest<HTMLElement>('.inv-tile') ?? null : null;
  }
  /** Keeps the chosen tile whole: clear of the item bar and of the fade at both edges. */
  function showChosen(): void {
    const tile = chosenTile(), grid = $('inv-grid'); if (!tile) return;
    const zoom = menuZoom(grid), g = grid.getBoundingClientRect(), r = tile.getBoundingClientRect();
    const room = Math.max(0, Math.min(24 * zoom, (g.height - r.height) / 2));
    if (r.bottom > g.bottom - room) grid.scrollTop += (r.bottom - g.bottom + room) / zoom;
    else if (r.top < g.top + room) grid.scrollTop -= (g.top + room - r.top) / zoom;
  }
  /** The chosen tile stays whole when the item bar opens, and the list goes back to its place when it closes (#2934). A pulled-up list lowers for a new choice, so the figure can be judged. */
  function followBar(): void {
    if (el.hidden) { browsing = null; barFor = null; return; }
    const open = $('inv-foot').hidden ? null : selection() ?? picked ?? 'bar';
    if (open === barFor) return;
    barFor = open;
    if (open) {
      if (!browsing?.tall) browsing = { tall, scroll: $('inv-grid').scrollTop };
      setTall(false);
    } else if (browsing) {
      setTall(browsing.tall); $('inv-grid').scrollTop = browsing.scroll; browsing = null;
    }
    showChosen();
  }
  /** A pulled-up list comes back only with the item bar closed, so the end of a trial also closes the colours of its part. */
  const endTrial = (): void => { if (browsing?.tall) picked = null; };
  // The first tile in view: a turned screen has other columns, so the same scroll distance would show other items (#2934).
  // A new size moves the list too, and its scroll event comes later: only a scroll by the player (away from `settled`) picks another item.
  let shape = upright(), firstPart: string | undefined, settled = -1;
  const itemAt = (part: string): Element | null | undefined => $('inv-grid').querySelector(`[data-part="${CSS.escape(part)}"]`)?.closest('.inv-tile');
  $('inv-grid').addEventListener('scroll', () => {
    const grid = $('inv-grid'); if (upright() !== shape || grid.scrollTop === settled) return;   // the turn itself moved the list
    settled = -1;
    const top = grid.getBoundingClientRect().top;
    firstPart = grid.scrollTop > 0 ? [...grid.querySelectorAll<HTMLElement>('[data-part]')].find(part => { const r = part.getBoundingClientRect(); return (r.top + r.bottom) / 2 > top; })?.dataset.part : undefined;
  }, { passive: true });
  /** Puts the item that stood first back at the top of the list. */
  function keepPlace(first: string | undefined): void {
    const grid = $('inv-grid'), tile = first && itemAt(first);
    if (!tile) return;
    grid.scrollTop += (tile.getBoundingClientRect().top - grid.getBoundingClientRect().top) / menuZoom(grid) - 3;
    settled = grid.scrollTop;
  }
  /** After a new width: the list moves only when its item left the view or stands in other columns, or each step of a dragged window would move it. */
  function keepPlaceAfterResize(columnsChanged: boolean): void {
    const grid = $('inv-grid'), tile = firstPart && itemAt(firstPart);
    if (!tile) return;
    const list = grid.getBoundingClientRect(), r = tile.getBoundingClientRect(), middle = (r.top + r.bottom) / 2;
    if (columnsChanged || middle < list.top || middle > list.bottom) keepPlace(firstPart);
    settled = grid.scrollTop;
  }
  /** The screen turned: the other shape has its own place for the categories and one height. Category, choice, trial and the place in the list stay. */
  function turned(): void {
    const first = firstPart; shape = upright();
    setTall(false); browsing = null; barFor = null; if (el.hidden) return;
    draw();
    keepPlace(first);
    followBar(); revealChips();
  }
  /** The colour strip scrolls sideways (#1556): keep the picked colour in view, with room for the edge fade. */
  function revealPickedSwatch(strip: HTMLElement): void {
    const on = strip.querySelector('.inv-sw.on');
    if (!on || strip.hidden) return;
    const room = 22, row = strip.getBoundingClientRect(), sw = on.getBoundingClientRect();
    if (sw.left - room < row.left) strip.scrollLeft -= row.left - sw.left + room;
    else if (sw.right + room > row.right) strip.scrollLeft += sw.right - row.right + room;
  }
  /** The title ribbon of the side panel stays on the card's middle (#3312). Where the gold or the search button take a part of that
   * place, it stands in the middle of the room between them, and gets smaller when that room is too narrow for it. */
  function placeTitle(): void {
    const ribbon = root.querySelector<HTMLElement>(':scope > .ptitle'); if (!ribbon) return;
    ribbon.classList.remove('tight'); ribbon.style.left = '';
    if (el.hidden || !ribbon.getClientRects().length) return;
    const card = root.getBoundingClientRect(), from = el.querySelector('.gold-chip')!.getBoundingClientRect().right, to = $('inv-search-open').getBoundingClientRect().left;
    const measure = () => { const box = ribbon.getBoundingClientRect(); return { half: box.width / 2 + 16 * box.height / 44 }; };   // its folds stand 16px past the box
    let { half } = measure();
    const middle = (card.left + card.right) / 2;
    if (middle - half > from && middle + half < to) return;
    if (2 * half >= to - from) { ribbon.classList.add('tight'); ({ half } = measure()); }
    ribbon.style.left = `calc(50% + ${((from + to) / 2 - middle) / menuZoom(root)}px)`;
  }
  /** The arrow of the upright sheet takes the room its header row really has, after safe areas and the gold's digits (#3312): 64px on
   * the card's middle, else 44px there, else in the row between gold and search button, and on a sheet too narrow for that above it.
   * Measured, not a container query: that would also place the fixed filter panel of this row against the row. */
  function placeArrow(): void {
    const arrow = $('inv-pull');
    arrow.classList.remove('small', 'in-row', 'above');
    if (el.hidden || !arrow.getClientRects().length) return;
    const rect = (node: Element) => node.getBoundingClientRect(), gap = 8 * menuZoom(arrow) - 1;
    const fits = (): boolean => {
      const a = rect(arrow);
      return a.left - rect(el.querySelector('.gold-chip')!).right >= gap && rect($('inv-search-open')).left - a.right >= gap
        && rect($('inv-rarity-help')).right <= rect($('inv-back')).left;
    };
    for (const form of ['small', 'in-row', 'above']) {
      if (fits()) return;
      arrow.classList.remove('small', 'in-row');
      arrow.classList.add(form);
    }
  }
  /** Only the item area scales. The shortest viewport axis preserves both phone orientations. */
  function sizeGrid(): void {
    const grid = $('inv-grid');
    if (!grid.clientWidth || !grid.clientHeight) return; // hidden screen
    placeTitle(); placeArrow();
    grid.style.setProperty('--inv-bar', `${grid.offsetWidth - grid.clientWidth}px`);   // a scroll bar that takes room stands inside the right gutter
    const roomy = matchMedia('(min-width:600px) and (min-height:600px)').matches;
    el.classList.toggle('inv-scaled', roomy);
    if (roomy) {
      const css = getComputedStyle(grid), portrait = matchMedia('(orientation:portrait)').matches;
      const width = grid.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const { columns, size } = fitCells(width, 64, portrait ? 112 : 128, 12, 22);
      el.style.setProperty('--inv-columns', String(columns));
      el.style.setProperty('--inv-thumb', `${size}px`);
      el.style.setProperty('--inv-scale', String(size / 64));
    }
    breakNames([...grid.querySelectorAll<HTMLElement>('.inv-main .cosmetic-name > b')]);
    paintItemThumbs(grid, ctx.query.blobColor(0));
    const dpr = Math.min(2, devicePixelRatio || 1);
    for (const img of grid.querySelectorAll<HTMLImageElement>('img[data-ball-thumb]')) {
      const ball = ballById(img.dataset.ballThumb ?? ''), size = roomy ? Math.round(img.getBoundingClientRect().width * dpr) : 64;
      if (ball && img.dataset.resolution !== String(size)) {
        img.src = ballThumb(BALL_STYLES[ball.id], size); img.dataset.resolution = String(size);
      }
    }
  }
  let sizedFor = '', columns = 0;
  /** Tiles depend on the width only: a sheet that changes its height keeps them and only keeps the chosen one in view. */
  const resizeObserver = new ResizeObserver(() => {
    const size = `${$('inv-grid').clientWidth} ${matchMedia('(min-width:600px) and (min-height:600px)').matches}`;
    if (size !== sizedFor) {
      const shown = sizedFor !== '' && !sizedFor.startsWith('0 ');
      sizedFor = size; sizeGrid();
      const before = columns; columns = getComputedStyle($('inv-grid')).gridTemplateColumns.split(' ').length;
      if (shown) keepPlaceAfterResize(columns !== before);   // Safari reports a turn before the list has its new width; a list that opens starts at the top
    }
    if (!$('inv-foot').hidden) showChosen();
  });
  resizeObserver.observe($('inv-grid'));
  // Tabs and names measured with a fallback font are wrong once the web font arrives.
  document.fonts?.addEventListener('loadingdone', sizeGrid);
  /** Discard the preview: the figure wears the saved skin again. */
  function dropPreview(): void { if (preview || trialSet || ownAct) { preview = null; trialSet = null; ownAct = null; ctx.profileActions.clearPreview(); } }
  /** A tap on a set card tries the whole set on (#2610, #3321); the previous trial ends first, and a second tap only ends it. */
  function pickSet(id: string, card: HTMLElement): void {
    const again = selectedSet === id;
    dropPreview(); picked = null; previewOrigin = tileFocus(card); selectedSet = again ? null : id;
    trialSet = ctx.sets?.list.find(set => set.id === selectedSet) ?? null;
    dressTrial();
  }
  /** The figure wears the current trial, if there is one. A colour or ball has its own preview. */
  function dressTrial(): void {
    if (ownAct?.kind === 'preview') ctx.outfits?.preview(ownAct.slot);
    else if (trialSet) {
      const p = s.profile, { id, items } = trialSet;
      // A set to buy goes over the worn outfit. An owned one shows as Equip leaves it, the other slots back to default;
      // a worn one has nothing to try, its bar only says so.
      if (!p || !items.every(item => p.inventory.includes(item))) ctx.profileActions.preview(setLoadoutIds(trialSet).parts);
      else if (!items.every(item => wearsSaved(p, item))) ctx.sets?.previewSet(id);
    }
    else if (preview && !colorOfItem(preview)) ctx.profileActions.preview([preview]);
  }
  /** The outfit of the slot on trial; its colour and ball show like those of a set on trial. */
  const trialOutfit = () => ownAct?.kind === 'preview' ? s.profile?.outfits?.[ownAct.slot] ?? null : null;
  /**
   * A tap in the own sets (#2687). An empty slot takes the worn outfit at once; a used one goes on trial, or asks before it is
   * replaced when the player is choosing a slot. What is on trial is never saved: each tap ends it first.
   */
  function pickOwn(b: HTMLElement): void {
    const outfits = ctx.outfits; if (!s.profile || outfits?.state() !== 'on') return;
    const before = ownAct, saving = before?.kind === 'choose' || before?.kind === 'replace';
    dropPreview(); selectedSet = null; picked = null; previewOrigin = tileFocus(b);
    if (b.dataset.own === undefined) ownAct = { kind: 'choose' };
    else {
      const slot = Number(b.dataset.own);
      if (!s.profile.outfits?.[slot]) outfits.save(slot);
      else if (saving) ownAct = { kind: 'replace', slot };
      else if (before?.slot !== slot) { ownAct = { kind: 'preview', slot }; dressTrial(); }
    }
    // "Save outfit" hides itself for the choice, so keyboard and pad go on at the first slot; Cancel leads back to the button.
    render(); focusTile(ownAct?.kind === 'choose' ? { part: 'own:0' } : previewOrigin);
  }
  function show(options?: WardrobeOpenOptions): void {
    visit++;
    setTall(false); browsing = null; barFor = null;
    legend.close();
    const p = s.profile;
    filterLevel = levelFor(p ? shownEconomy(ctx.cloud?.economy?.shown(p.id), s.stats[p.id]).xp : 0);
    shown = new Set((Object.keys(RARITY_LEVEL) as Rarity[]).filter(rarity => RARITY_LEVEL[rarity] <= filterLevel));
    dropPreview();
    // An entry point that names a tab wins; otherwise the wardrobe opens where the player left it, the first time on Colour (#2608).
    const tabs = p ? wardrobeTabs(ctx.query.itemSeasons?.() ?? [], ctx.newUpTo) : [];
    leaveSearch(); beforeSearch = { scroll: 0, tall: false };
    if (options?.search !== undefined) enterSearch(options.search);
    cat = tabOf(options?.tab) ?? (tabs.includes(cat) ? cat : 'color'); selectedSet = null; picked = null; preview = null; previewOrigin = null; render(); ctx.router.show('m-inventory'); title(); syncCountdown();
    sizeGrid();
    revealChips();
    $('inv-grid').scrollTop = 0;
    a.focusMenuFigure(true);
    if (options?.pick) select(options.pick);
  }
  /**
   * Selects the tile of an item as a tap does (#3313): an owned colour goes on trial, Equip is the next tap. A tap on a worn
   * tile takes the item off, so a worn one is only focused; with colours, its tap opens the colour bar and changes nothing.
   */
  function select(id: string): void {
    const p = s.profile, found = query(); if (!p || found === undefined) return;
    const input = { ...p, skin: previewSkin(p.skin), seasons: ctx.query.itemSeasons?.() ?? [], newUpTo: ctx.newUpTo };
    const tile = tileOfItem(searchTiles(found, input, inventoryLabels(), shown), id);
    const button = tile && $('inv-grid').querySelector<HTMLButtonElement>(`button[data-part="${CSS.escape(tile.part)}"]:not([data-id])`);
    if (!tile || !button) return;
    if (!tile.worn || variantBarFor(tile)) button.click();
    const chosen = $('inv-grid').querySelector<HTMLButtonElement>(`button[data-part="${CSS.escape(tile.part)}"]:not([data-id])`);
    chosen?.focus({ preventScroll: true });
    chosen?.scrollIntoView({ block: 'nearest' });
  }
  function selectTab(next: InventoryTab): void {
    choices++; browsing = null; leaveSearch();
    dropPreview(); selectedSet = null; picked = null; cat = next; render();
    $('inv-grid').scrollTop = 0;
    centreCategory($('inv-cats'));
    a.focusMenuFigure(true);
  }
  /** The field, its buttons and the layout follow `search`. */
  function showSearch(): void {
    const open = search !== null;
    el.classList.toggle('inv-searching', open);
    $('inv-search').hidden = !open;
    $('inv-search-open').setAttribute('aria-expanded', String(open));
    searchText.value = search ?? '';   // the same text leaves the cursor where it is
    $('inv-search-clear').hidden = !search;
  }
  function enterSearch(text: string): void {
    search = text; showSearch();
    // Escape and the system's back close the field before they leave the wardrobe.
    offSearch ??= dismissStack.push({ seen: () => !el.hidden, close: () => { offSearch = null; const seen = !el.hidden; closeSearch(); return seen; } });
  }
  /** Closes the field without a draw: the caller draws what comes next. */
  function leaveSearch(): void { offSearch?.(); offSearch = null; search = null; showSearch(); }
  /** A new list of results, or none: the trial and the item bar belonged to the old one. */
  function endChoice(): void { choices++; dropPreview(); picked = null; selectedSet = null; previewOrigin = null; browsing = null; barFor = null; }
  function openSearch(): void {
    legend.close(); endChoice();
    beforeSearch = { scroll: $('inv-grid').scrollTop, tall };
    enterSearch('');
    if (upright()) setTall(true);   // room for the results above an on-screen keyboard
    render();
    searchText.focus();   // in the tap itself, or a phone shows no keyboard
  }
  /** Empties the search and shows the tab from before. */
  function closeSearch(): void {
    const inside = [$('inv-search'), $('inv-grid')].some(box => box.contains(document.activeElement));
    leaveSearch(); endChoice(); setTall(beforeSearch.tall); render();
    $('inv-grid').scrollTop = beforeSearch.scroll;
    revealChips();
    if (inside) $('inv-search-open').focus({ preventScroll: true });
  }
  function typeSearch(text: string): void {
    const was = foldName(search ?? '');
    search = text; showSearch();
    if (foldName(text) === was) return;
    endChoice(); render();
    $('inv-grid').scrollTop = 0;
  }
  $('inv-search-open').addEventListener('click', () => { if (search === null) openSearch(); else closeSearch(); });
  searchText.addEventListener('input', () => typeSearch(searchText.value));
  searchText.addEventListener('keydown', e => {
    // Enter closes the on-screen keyboard and goes on at the first result.
    if (e.key === 'Enter' && query() !== undefined) { e.preventDefault(); $('inv-grid').querySelector<HTMLButtonElement>('button')?.focus(); }
    // A field with text takes Escape for itself: the text goes, the focus stays.
    else if (e.key === 'Escape' && search) { e.preventDefault(); e.stopPropagation(); typeSearch(''); }
  });
  $('inv-search-clear').addEventListener('click', () => { typeSearch(''); searchText.focus(); });
  const stopNav = bindCategoryNav($('inv-cats'), id => { const next = tabOfEntry(shownTabs, id as WardrobeCategory, lastSeason); if (next) selectTab(next); });
  bindChipRow($('inv-subcats'), id => { const next = tabOf(id); if (next) selectTab(next); });
  // A sideways touch or pen swipe on the grid selects the neighbour category (#1556); swipeStep decides, the grid keeps pan-y.
  let swipe: { id: number; x: number; y: number; type: string } | null = null, swipedAt = -Infinity;
  $('inv-grid').addEventListener('pointerdown', e => { swipe = e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType } : null; });
  $('inv-grid').addEventListener('pointercancel', () => { swipe = null; });   // the browser took the gesture as a vertical scroll
  $('inv-grid').addEventListener('pointerup', e => {
    const start = swipe; swipe = null;
    if (start?.id !== e.pointerId || search !== null) return;
    const next = swipeCategory(shownTabs, cat, swipeStep({ dx: e.clientX - start.x, dy: e.clientY - start.y, pointerType: start.type, onGrid: true }));
    if (!next) return;
    swipedAt = e.timeStamp;
    const hadFocus = el.contains(document.activeElement);
    selectTab(next);
    revealChips();
    // The tile under the finger is gone: focus lands on the new category's chip, as after a chip tap.
    if (hadFocus) activeChip()?.focus({ preventScroll: true });
  });
  // The release of a swipe is not a tap on the tile it ended on. Only a pointer click right after the release is dropped:
  // a keyboard or gamepad activation (detail 0) and any later tap go through, so nothing stays armed.
  $('inv-grid').addEventListener('click', e => {
    if (e.detail > 0 && e.timeStamp - swipedAt < SWIPE_CLICK_MS) { swipedAt = -Infinity; e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  const onPick = (e: Event): void => {
    const p = s.profile, b = closestTarget(e, 'button'); if (!p || !b) return;
    if (b.dataset.searchReset !== undefined) { typeSearch(''); searchText.focus(); return; }
    choices++;
    if (b.dataset.ownSignin !== undefined) { ctx.outfits?.signIn(); return; }
    if (b.dataset.own !== undefined || b.dataset.ownSave !== undefined) { pickOwn(b); return; }
    // Set cards act the same in the Sets tab and in a season tab (#2491); picking a set ends an item trial.
    const found = query();
    if (found === undefined && cat === SETS_TAB || b.dataset.buySet || b.dataset.wearSet) {
      const id = b.dataset.wearSet ?? b.dataset.buySet;
      if (id) { pickSet(id, b); render(); focusTile(tileFocus(b)); }
      return;
    }
    if (trialSet) dropPreview();   // an item tile ends a set trial; its own trial (`preview`) is still the toggle `tapFor` reads
    selectedSet = null;
    const none = itemSlotOf(b.dataset.none);
    if (none) { picked = null; dropPreview(); ctx.profileActions.unequip(none); }
    else {
      const skin = previewSkin(p.skin);
      const input = { ...p, skin, seasons: ctx.query.itemSeasons?.() ?? [], newUpTo: ctx.newUpTo };
      const tile = (found === undefined ? tilesFor(cat, input, shown) : searchTiles(found, input, inventoryLabels(), shown)).find(t => t.part === b.dataset.part); if (!tile) return;
      // A first tap on a worn tile with variants only opens its bar; taking it off needs the None tile or a second tap (#671).
      const opens = !b.dataset.id && variantBarFor(tile) !== null && tile.worn && picked !== tile.part;
      if (!b.dataset.id) picked = variantBarFor(tile) ? tile.part : null;
      if (opens) { dropPreview(); render(); focusTile(tileFocus(b)); return; }
      const swatch = b.dataset.id ? tile.swatches.find(w => w.id === b.dataset.id) : undefined;
      const t = tapFor(tile, swatch, preview);
      if (t.kind === 'random') { dropPreview(); ctx.profileActions.equipRandom(t.slot); }
      else if (t.kind === 'locked' || t.kind === 'preview') { previewOrigin = tileFocus(b); preview = t.id; dressTrial(); }
      else {
        dropPreview();
        if (t.kind === 'equip') ctx.profileActions.equip(t.id);
        else if (t.kind === 'unequip') ctx.profileActions.unequip(t.slot);
      }
    }
    render();
    focusTile(tileFocus(b));
  };
  $('inv-grid').addEventListener('click', onPick);
  // The bar is rebuilt on every render (#1683): one listener on its box routes Equip/Buy, Cancel and the colour swatches.
  $('inv-foot').addEventListener('click', e => {
    const id = closestTarget(e, 'button')?.id;
    if (id === 'inv-buy') onFoot();
    else if (id === 'inv-no') { choices++; endTrial(); dropPreview(); render(); focusTile(previewOrigin); }
    else if (closestTarget(e, '.item-bar-strip button')) onPick(e);
  });
  function onFoot(): void {
    const seasons = ctx.query.itemSeasons?.() ?? [];
    // Calendar changes can arrive between ticks and a click; discard the trial before any purchase.
    if (s.profile && !wardrobeTabs(seasons, ctx.newUpTo).includes(cat)) { render(); return; }
    if (ownAct) {
      const action = ownAct; if (action.kind === 'choose') return;
      dropPreview();
      if (action.kind === 'preview') ctx.outfits?.wear(action.slot); else ctx.outfits?.save(action.slot);
      render(); focusTile({ part: `own:${action.slot}` });
      return;
    }
    if (query() === undefined && cat === SETS_TAB || selectedSet) {
      const p = s.profile, set = ctx.sets?.list.find(set => set.id === selectedSet);
      if (footAction?.action === 'equip' && ctx.sets) {
        const { id } = footAction;
        dropPreview(); ctx.sets.equipSet(id); render(); focusTile({ part: `set:${id}` });
        return;
      }
      if (!p || !set || !ctx.sets?.buySet) return;
      const own = s.stats[p.id], { gold, xp } = shownEconomy(ctx.cloud?.economy?.shown(p.id), own);
      if (!own || setBuyStatus(p, { ...own, gold, xp }, set, seasons).kind !== 'buyable') return;
      if (liveBuy(p.id, { label: '', disabled: false }).disabled) return;
      const buySet = ctx.sets.buySet;
      // The bought set is worn: its trial and bar end with the purchase.
      purchase(() => buySet(set.id), () => { dropPreview(); selectedSet = null; render(); focusTile({ part: `set:${set.id}` }); });
      return;
    }
    const act = footAction; if (!act) return;
    if (act.action === 'equip') {
      // The only place an owned item is worn: selecting it before only previewed it (#1237).
      endTrial(); preview = null; ctx.profileActions.equip(act.id); render(); focusTile(previewOrigin);
      return;
    }
    const id = preview; if (!id || act.action !== 'buy') return;
    // `buyItem` wears what was bought on the profile that bought it (or leaves it unworn); the screen only drops its trial.
    purchase(() => a.buyItem(id), () => { endTrial(); dropPreview(); render(); focusTile(previewOrigin); });
  }
  const selection = (): string | null => ownAct ? `own:${JSON.stringify(ownAct)}` : selectedSet ? `set:${selectedSet}` : preview;
  /**
   * One completion for item and set purchases (#2714): `finish` runs only while the selection that started the purchase is still the
   * current one, in the same wardrobe visit. Otherwise the answer shows the new ownership and leaves the later selection and the
   * focus alone; wearing the bought item redressed the figure, so it puts the later trial back on.
   */
  function purchase(buy: () => boolean | Promise<boolean>, finish: () => void): void {
    const started = { visit, choices, selection: selection() };
    runPurchase(buy(), { pending: () => render(), done: () => {   // the button shows "Buying…" until the server answers
      if (visit === started.visit && (choices === started.choices || selection() === started.selection)) { finish(); return; }
      dressTrial(); render();
    } });
  }
  function close(): void {
    legend.close();
    choices++; leaveSearch(); dropPreview(); stopCountdown(); a.focusMenuFigure(false); ctx.home.to('m-step1');
  }
  $('inv-back').addEventListener('click', close);
  bindPullSheet({ edge: el.querySelector<HTMLElement>('.ov-head') ?? el, button: $('inv-pull'), sheet: root, enabled: upright, tall: () => tall,
    set(on) { browsing = null; setTall(on); } });   // a height the player chose stays
  portrait?.addEventListener('change', turned);
  /** A tap beside the panel closes the wardrobe. Upright (#2934) it lowers a pulled-up list, and on the figure it opens the category of that part. */
  function tapOutside(x: number, y: number): void {
    if (!upright()) { $('inv-back').click(); return; }
    if (tall) { browsing = null; setTall(false); return; }
    const part = ctx.query.figureCategoryAt?.(x, y);
    if (part && (part !== cat || search !== null)) selectTab(part);
  }
  // The drawer owns gestures that start in it. Act only after an outside tap
  // finishes, so a scroll/drag cannot count as one on release over the beach.
  let outsideTap: { id: number; x: number; y: number } | null = null;
  const outside = (x: number, y: number): boolean => {
    const target = document.elementFromPoint(x, y);
    return !!target && !root.contains(target) && !target.closest('button, input, select, a');
  };
  document.addEventListener('pointerdown', e => {
    outsideTap = !el.hidden && e.button === 0 && outside(e.clientX, e.clientY)
      ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  }, true);
  document.addEventListener('pointermove', e => {
    if (outsideTap?.id === e.pointerId && Math.hypot(e.clientX - outsideTap.x, e.clientY - outsideTap.y) > 8) outsideTap = null;
  }, true);
  document.addEventListener('pointercancel', () => { outsideTap = null; }, true);
  document.addEventListener('pointerup', e => {
    const tap = outsideTap; outsideTap = null;
    // Touch implicitly captures the pointer: test the release position, not e.target.
    if (tap?.id === e.pointerId && !el.hidden && e.button === 0 &&
      Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 8 && outside(e.clientX, e.clientY)) tapOutside(e.clientX, e.clientY);
  }, true);
  applyI18n(el);
  const trialLoadout = (): { color?: ColorName; ball?: BallId } | null => trialOutfit() ?? (trialSet && setLoadoutIds(trialSet));
  return { el, def: INVENTORY_DEF, render, show, dispose, get previewBall() { return preview ? ballById(preview)?.id ?? null : trialLoadout()?.ball ?? null; }, get previewColor() { return preview ? colorOfItem(preview) ?? null : trialLoadout()?.color ?? null; } };
}
