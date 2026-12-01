import { icon } from '../components/icon';
import type { EconomyPorts } from '../contracts/economy';
import { registry as marks } from '../../render/icons/mark-registry';
import { CATEGORY_TABS, SETS_ICON, colorBackground, cosmeticNameHtml, rarityAttributes, rarityLabel, rarityLegend, swatchColors, variantSwatchHtml } from '../cosmetic-tiles';
import { ballById, DEFAULT_BALL, type BallId } from '../../data/balls';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import type { CosmeticSetUi, ProfileActions, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenDef, ScreenRouter } from '../router';
import { ITEMS, ITEM_SLOT_ORDER, colorOfItem, type Item, type ItemSlot } from '../../data/items';
import { colorLabel, paletteFor, type ColorName } from '../../data/colors';
import type { SkinRef } from '../../config/types';
import type { CosmeticCategory } from '../../profile/categories';
import type { InventoryLabels, InventoryTileInput, Swatch, Tile, WardrobeSet } from '../contracts/inventory';
import { SETS_TAB } from '../../profile/shop';
import type { FootAction } from '../item-foot-model';
import type { ItemBarView } from '../item-foot';
import { inventoryPreviewSkin, inventoryView, swipeCategory, swipeStep, tapFor, tilesFor as modelTilesFor, variantBarFor, wardrobeSetSections } from './inventory-model';
import { drawItemThumb } from '../../render/skins/thumbnail';
import { $, $opt, closestTarget, esc } from '../dom';
import { itemFootView, liveButton, renderItemBar } from '../item-foot';
import { itemLabel, variantName } from '../item-label';
import { closeButton } from '../components/close-button';
import { bindChipRow, chipId, chipRowHtml, revealActiveChip, type ChipSpec } from '../components/chip-row';
import { insertCard, type ScreenHandle } from './types';
import { overlayHeadHtml } from '../components/gold-chip';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { cosmeticSetKey, headShapeKey, inventoryCategoryKey, itemPartKey, setCategoryKey } from '../text-keys';

/** The wardrobe's element ids in the shared selected-item bar (#1683). */
const BAR_IDS = { strip: 'inv-vbar', row: 'inv-buybar', line: 'inv-buy-line', name: 'inv-buy-name', price: 'inv-buy-price', buy: 'inv-buy', cancel: 'inv-no' } as const;
const HTML = `<div id="m-inventory" class="cv" hidden>
      ${overlayHeadHtml('inv')}
      <div class="inv-body">
        <div class="chip-row inv-cats" id="inv-cats" data-i18n-aria-label="screens.inv.categories"></div>
        <div class="inv-grid" id="inv-grid" role="tabpanel"></div>
      </div>
      <div class="inv-foot item-bar" id="inv-foot" hidden></div>
      ${closeButton('inv-back', 'screens.inv.back')}
    </div>`;

export const INVENTORY_DEF: ScreenDef = { id: 'm-inventory', group: 'menu', primary: 'inv-back' };

/** Tabs ohne Items blendet render() aus (leer, wenn ein Slot keine Items hat). */
export const SLOTS = CATEGORY_TABS;

/** Narrow a `data-` string back to its category or slot, without a cast; undefined when it names neither. */
const categoryOf = (v: string | undefined): CosmeticCategory | undefined => SLOTS.find(c => c.slot === v)?.slot;
/** A chip of the category row: an item category, or the Sets tab (#1282) when the sets port is passed. */
type InventoryTab = CosmeticCategory | typeof SETS_TAB;
const tabOf = (v: string | undefined): InventoryTab | undefined => v === SETS_TAB ? SETS_TAB : categoryOf(v);
const itemSlotOf = (v: string | undefined): ItemSlot | undefined => ITEM_SLOT_ORDER.find(s => s === v);

/** Fit square previews into the actual drawer, reserving room for tile labels and borders.
 * At the minimum size, long categories scroll instead of shrinking their controls. */
function fitCells(count: number, width: number, height: number, minimum: number, maximum: number, gap: number, extraWidth = 0, extraHeight = 0): { columns: number; size: number } {
  const limit = Math.min(count, Math.max(1, Math.floor((width + gap) / (minimum + extraWidth + gap))));
  let columns = 1, best = -Infinity;
  for (let n = 1; n <= limit; n++) {
    const rows = Math.ceil(count / n);
    const size = Math.min(maximum, (width - gap * (n - 1)) / n - extraWidth, (height - gap * (rows - 1)) / rows - extraHeight);
    if (size > best) { best = size; columns = n; }
  }
  return { columns, size: Math.max(minimum, Math.floor(best)) };
}

/** Tabs der Kategorie-Zeile; leere Slots fehlen. */
const visibleCategories = (): CosmeticCategory[] =>
  SLOTS.filter(c => c.slot === 'ball' || c.slot === 'color' || ITEMS.some(i => i.slot === c.slot)).map(c => c.slot);

/** Kachelname eines Teils; „Noppen/Glatt“ nur für Kopfformen, sonst der Item-Name (unbekannt: die Teil-ID). */
function partLabel(part: string): string {
  const key = part === 'bumps' || part === 'plain' ? headShapeKey(part) : itemPartKey(part);
  const v = t(key);
  return v === key ? part : v;
}


/** Part id of the Random tile in the ball and colour grids. */
const RANDOM_PART = 'random';
/** How long after a swipe's release a pointer click still belongs to that swipe (#1556). */
const SWIPE_CLICK_MS = 500;

export type { BuyBar, Swatch, TapTarget, Tile } from '../contracts/inventory';
export { buyBarFor, tapFor, tapTarget, variantBarFor } from './inventory-model';

const inventoryLabels = (): InventoryLabels => ({
  random: t('screens.common.random'), item: itemLabel, part: partLabel, color: colorLabel,
  gold: n => t('screens.common.gold', { n }),
});
export const tilesFor = (slot: CosmeticCategory, p: InventoryTileInput): Tile[] => modelTilesFor(slot, p, inventoryLabels());

export interface InventoryHandle extends ScreenHandle { show(): void; readonly previewBall: BallId | null; readonly previewColor: ColorName | null }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface InventoryPorts {
  /** The server's numbers while its economy is live (#1346). */
  economy?: EconomyPorts;
  /** Optional catalog context for canonical UI-library samples. */
  catalog?: readonly Item[];
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'buyItem' | 'focusMenuFigure'>;
  profileActions: Pick<ProfileActions, 'equip' | 'equipRandom' | 'preview' | 'clearPreview' | 'unequip'>;
  query: Pick<SessionQuery, 'blobColor' | 'itemSeasons'>;
  session: SessionView;
  /** Cosmetic sets (#1282). Without this port the wardrobe has no Sets tab. */
  sets?: Pick<CosmeticSetUi, 'list' | 'equipSet'>;
}

/** Umkleide: Kategorien und Kachel-Raster; Anziehen wirkt sofort an der Menü-Figur und wird sofort gespeichert. */
export function mountInventory(root: HTMLElement, ctx: InventoryPorts): InventoryHandle {
  const el = insertCard(root, INVENTORY_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let cat: InventoryTab = visibleCategories()[0];   // Screen-lokaler Zustand (D28)
  let picked: string | null = null;   // part whose variants the bar shows (#671); cleared with the category
  const legend = rarityLegend($('inv-rarity-help'));
  let preview: string | null = null;   // nicht besessenes Item, das die Figur gerade probeweise trägt; nie gespeichert

  /** Nur Teile werden an der Figur probeweise getragen; Ball und Farbe haben eigene Vorschauen. */
  const previewSkin = (skin: SkinRef): SkinRef => inventoryPreviewSkin(skin, preview);
  function title(): void { if (!el.hidden) $('m-title').textContent = t('screens.title.wardrobe'); }
  const variantLabel = (id: string): string => { const v = id.split(':')[1]; return v ? variantName(v) : t('screens.inv.default'); };
  const dotColors = (tile: Tile, w: Swatch) => swatchColors(tile.part, w.tint);
  /** Variant bar (#671): one 44px target per colour of the picked part; locked ones carry lock and price. */
  function variantBarHtml(tile: Tile, variants: Swatch[]): string {
    return variants.map(w => {
      const lock = w.level !== undefined ? t('screens.inv.levelLocked', { n: w.level }) : null;
      return variantSwatchHtml({ part: tile.part, id: w.id, tint: w.tint, on: w.on, dim: !w.owned,
        label: `${tile.name} ${variantLabel(w.id)}${rarityLabel(w.id) ? `, ${rarityLabel(w.id)}` : ''}${w.owned ? '' : `, ${t('screens.ach.markLocked')}, ${lock ?? t('screens.common.gold', { n: w.price })}`}`,
        ...(w.owned ? {} : { note: `${lock ?? w.price}`, locked: true }) });
    }).join('');
  }
  function tileHtml(tile: Tile): string {
    const barred = variantBarFor(tile) !== null;
    const dots = tile.swatches.map(w => {
      const { bg, edge } = dotColors(tile, w);
      return `<span class="inv-dot${w.on ? ' on' : ''}" style="background:${bg};border-color:${edge}"></span>`;
    }).join('');
    const thumb = tile.swatches.find(w => w.on)?.id ?? tile.id;
    const isRandom = tile.part === RANDOM_PART;
    const ball = isRandom && tile.slot === 'ball' ? ballById(s.profile?.ball ?? DEFAULT_BALL) : ballById(tile.id);
    const color = isRandom && tile.slot === 'color' ? s.profile?.color : colorOfItem(tile.id);
    const dice = isRandom ? `<span class="inv-dice" aria-hidden="true">${icon('mark:dice', marks)}</span>` : '';
    const thumbHtml = dice + (color ? `<span class="inv-color" style="background:${colorBackground(color)}"></span>` : ball ? `<img width="64" height="64" alt="" data-ball-thumb="${ball.id}" src="${ballThumb(BALL_STYLES[ball.id])}">` : `<canvas width="64" height="64" data-thumb="${esc(thumb)}"></canvas>`);
    return `<div class="inv-tile${tile.worn ? ' on' : ''}${picked === tile.part && barred ? ' picked' : ''}${tile.owned ? '' : ' locked'}"${isRandom ? '' : rarityAttributes(thumb)}>` +
      `<button class="inv-main" data-part="${esc(tile.part)}"${ball || color ? ` aria-pressed="${tile.worn}"` : ''}>${thumbHtml}` +
      `${cosmeticNameHtml(tile.name, isRandom ? RANDOM_PART : thumb, 'card')}${tile.owned ? '' : `<span class="inv-lock">${icon('mark:lock', marks, { label: t('screens.ach.markLocked') })} ${tile.price}</span>`}${tile.worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}</button>` +
      (dots ? `<div class="inv-dots${barred ? ' hint' : ''}"${barred ? ' aria-hidden="true"' : ''}>${dots}</div>` : '') + `</div>`;
  }
  /** Sets with an owned part (#1282) by category (#1734); empty without the sets port. */
  const ownedSets = () => ctx.sets && s.profile ? wardrobeSetSections(s.profile, ctx.sets.list, ctx.query.itemSeasons?.() ?? []) : [];
  /** One card per set (#1282): every part (missing ones dimmed, owned ones checked), "Set complete" when nothing is missing, and Wear set.
   * Screen readers get the set name as the group name, then one line with each part and its state, then the button. */
  function setCardHtml(w: WardrobeSet): string {
    const name = t(cosmeticSetKey(w.id)), nameId = `inv-set-${esc(w.id)}`;
    const parts = w.parts.map(part => `<span class="shop-set-part inv-set-part${part.owned ? '' : ' missing'}" title="${esc(itemLabel(part.id))}">` +
      `<canvas width="64" height="64" data-thumb="${esc(part.id)}"></canvas>${part.owned ? '<span class="shop-set-mark"></span>' : ''}</span>`).join('');
    const spoken = [...w.parts.map(part => `${itemLabel(part.id)}: ${t(part.owned ? 'screens.shop.owned' : 'screens.shop.notOwned')}`),
      ...w.complete ? [t('screens.inv.setComplete')] : [], ...w.worn ? [t('screens.inv.equipped')] : []].join(', ');
    return `<div class="inv-set${w.complete ? ' complete' : ''}${w.worn ? ' on' : ''}" data-set="${esc(w.id)}" role="group" aria-labelledby="${nameId}">` +
      `<span class="shop-set-parts" aria-hidden="true">${parts}</span><b id="${nameId}" aria-hidden="true">${esc(name)}</b>` +
      (w.complete ? `<small class="inv-set-done" aria-hidden="true">${esc(t('screens.inv.setComplete'))}</small>` : '') +
      `<span class="sr-only">${esc(spoken)}</span>${w.worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}` +
      `<button type="button" class="primary inv-set-wear" data-wear-set="${esc(w.id)}" data-part="set:${esc(w.id)}">${esc(t('screens.inv.wearSet'))}</button></div>`;
  }
  /** The category chips; the Sets chip comes last, so the wardrobe still opens on its first category. */
  function renderChips(withSets: boolean): void {
    const cats = $('inv-cats'), scrollLeft = cats.scrollLeft;
    const focusedCat = cats.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.chip : undefined;
    const visible = new Set(visibleCategories());
    const chips = SLOTS.filter(c => visible.has(c.slot)).map((c): ChipSpec => ({ id: c.slot, icon: c.ic, label: t(inventoryCategoryKey(c.slot)) }));
    if (withSets) chips.push({ id: SETS_TAB, icon: SETS_ICON, label: t('screens.shop.sets') });
    cats.innerHTML = chipRowHtml(chips, cat, 'inv-grid');
    $('inv-grid').setAttribute('aria-labelledby', chipId('inv-grid', cat));
    if (focusedCat) cats.querySelector<HTMLButtonElement>(`[data-chip="${focusedCat}"]`)?.focus({ preventScroll: true });
    cats.scrollLeft = scrollLeft;
  }
  /** What the footer button does right now; set by render(). Equip wears the item, only then is the outfit saved (#1237). */
  let footAction: { id: string; action: FootAction } | null = null;
  let previewOrigin: { part?: string; id?: string; none?: string } | null = null;
  const tileFocus = (button: HTMLElement) => ({ part: button.dataset.part, id: button.dataset.id, none: button.dataset.none });
  function focusTile(target: typeof previewOrigin): void {
    if (!target) return;
    const button = [...$('inv-grid').querySelectorAll<HTMLButtonElement>('button'), ...$opt('inv-vbar')?.querySelectorAll<HTMLButtonElement>('button') ?? []].find(button =>
      button.dataset.part === target.part && button.dataset.id === target.id && button.dataset.none === target.none);
    button?.focus({ preventScroll: true });
  }
  function render(): void {
    const active = document.activeElement;
    const focusedTile = active instanceof HTMLElement && ($('inv-grid').contains(active) || !!$opt('inv-vbar')?.contains(active)) ? tileFocus(active) : null;
    const barButton = (active as HTMLElement | null)?.id, restoreOrigin = barButton === 'inv-buy' || barButton === 'inv-no';
    const gridScroll = $('inv-grid').scrollTop;
    title();
    const p = s.profile; if (!p) return;
    const sets = ownedSets();
    if (cat === SETS_TAB && !sets.length) cat = visibleCategories()[0];
    if (cat === SETS_TAB) {
      $('inv-gold').textContent = String(ctx.economy?.shown(p.id)?.gold ?? s.stats[p.id]?.gold ?? 0);   // the server's balance while its economy is live (#1346)
      legend.render();
      renderItemBar($('inv-foot'), null, BAR_IDS); footAction = null;
      renderChips(true);
      $('inv-grid').innerHTML = sets.map(sec => `<h2 class="shop-sec" id="inv-setsec-${sec.category}">${esc(t(setCategoryKey(sec.category)))}</h2>${sec.entries.map(setCardHtml).join('')}`).join('');
      $('inv-grid').scrollTop = gridScroll;
      focusTile(focusedTile);
      sizeGrid();
      return;
    }
    // The server's gold while its economy is live (#1346): the price check and the shown balance read the same number.
    const serverGold = ctx.economy?.shown(p.id)?.gold;
    const view = inventoryView({ profile: p, stats: serverGold === undefined ? s.stats[p.id] : { ...s.stats[p.id], gold: serverGold }, category: cat, picked, preview, seasons: ctx.query.itemSeasons?.(), catalog: ctx.catalog }, inventoryLabels());
    $('inv-gold').textContent = String(ctx.economy?.shown(p.id)?.gold ?? view.gold);
    legend.render();
    const { barTile, variants } = view;
    footAction = null;
    let barView: ItemBarView | null = null;
    const b = view.buyBar;
    if (!b.hidden && b.actionId && b.status) {
      const foot = itemFootView({ id: b.actionId, status: b.status, action: b.action, price: b.price, season: b.season });
      // A buyable item while the server owns the economy: no connection, or a purchase in flight (#1346 slice 4).
      const button = b.action === 'buy' ? liveButton({ label: foot.label, disabled: b.disabled }, ctx.economy?.mode?.(p.id) ?? 'local', ctx.economy?.busy?.(p.id) ?? false) : { label: foot.label, disabled: b.disabled };
      barView = { strip: barTile && variants ? variantBarHtml(barTile, variants) : null, line: foot, button: { ...button, data: {} }, cancel: b.cancelVisible };
      footAction = { id: b.actionId, action: b.action };
    }
    renderItemBar($('inv-foot'), barView, BAR_IDS);
    renderChips(sets.length > 0);
    const none = view.none ?
      `<div class="inv-tile${view.none.worn ? ' on' : ''}"><button class="inv-main" data-none="${view.none.slot}"><span class="inv-x">∅</span><b>${t('screens.inv.none')}</b>${view.none.worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}</button></div>` : '';
    $('inv-grid').innerHTML = none + view.tiles.map(tileHtml).join('');
    $('inv-grid').scrollTop = gridScroll;
    const strip = $opt('inv-vbar'); if (strip) revealPickedSwatch(strip);
    focusTile(focusedTile ?? (restoreOrigin && !preview ? previewOrigin : null));
    // The bar is rebuilt on every render (#1683): a render that keeps the trial item (a gold change, a pending purchase) gives
    // keyboard and pad focus back to the same button.
    if (restoreOrigin && preview) $opt(barButton)?.focus({ preventScroll: true });
    sizeGrid();
  }
  /** The colour strip scrolls sideways (#1556): keep the picked colour in view, with room for the edge fade. */
  function revealPickedSwatch(strip: HTMLElement): void {
    const on = strip.querySelector('.inv-sw.on');
    if (!on || strip.hidden) return;
    const room = 22, row = strip.getBoundingClientRect(), sw = on.getBoundingClientRect();
    if (sw.left - room < row.left) strip.scrollLeft -= row.left - sw.left + room;
    else if (sw.right + room > row.right) strip.scrollLeft += sw.right - row.right + room;
  }
  /** Only the item area scales. The shortest viewport axis preserves both phone orientations. */
  function sizeGrid(): void {
    const grid = $('inv-grid');
    if (!grid.clientWidth || !grid.clientHeight) return; // hidden screen
    const roomy = matchMedia('(min-width:600px) and (min-height:600px)').matches;
    el.classList.toggle('inv-scaled', roomy);
    if (roomy) {
      const css = getComputedStyle(grid), portrait = matchMedia('(orientation:portrait)').matches;
      const width = grid.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      let height = grid.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
      const gap = 12;
      // Opening variants must not feed their growing height back into their own scale.
      height += $('inv-foot').offsetHeight;
      const { columns, size } = fitCells(grid.querySelectorAll('.inv-tile').length,
        width, height, 64, portrait ? 112 : 128, gap, 22, 72);
      el.style.setProperty('--inv-columns', String(columns));
      el.style.setProperty('--inv-thumb', `${size}px`);
      el.style.setProperty('--inv-scale', String(size / 64));
    }
    const pal = paletteFor(ctx.query.blobColor(0)), dpr = Math.min(2, devicePixelRatio || 1);
    for (const cv of $('inv-grid').querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
      cv.width = cv.height = Math.round(cv.getBoundingClientRect().width * dpr);
      const c = cv.getContext('2d'); if (c) drawItemThumb(c, cv.width, cv.dataset.thumb!, pal);
    }
    for (const img of grid.querySelectorAll<HTMLImageElement>('img[data-ball-thumb]')) {
      const ball = ballById(img.dataset.ballThumb ?? ''), size = roomy ? Math.round(img.getBoundingClientRect().width * dpr) : 64;
      if (ball && img.dataset.resolution !== String(size)) {
        img.src = ballThumb(BALL_STYLES[ball.id], size); img.dataset.resolution = String(size);
      }
    }
  }
  new ResizeObserver(sizeGrid).observe($('inv-grid'));
  /** Vorschau verwerfen: die Figur trägt wieder den gespeicherten Skin. */
  function dropPreview(): void { if (preview) { preview = null; ctx.profileActions.clearPreview(); } }
  function show(): void {
    cat = visibleCategories()[0]; picked = null; preview = null; previewOrigin = null; render(); ctx.router.show('m-inventory'); title();
    sizeGrid();
    revealActiveChip($('inv-cats'));
    $('inv-grid').scrollTop = 0;
    a.focusMenuFigure(true);
  }
  function selectTab(next: InventoryTab): void {
    dropPreview(); picked = null; cat = next; render();
    $('inv-grid').scrollTop = 0;
    a.focusMenuFigure(true, cat === 'body' || cat === SETS_TAB ? 'body' : 'head');
  }
  bindChipRow($('inv-cats'), id => { const next = tabOf(id); if (next) selectTab(next); });
  // A sideways touch or pen swipe on the grid selects the neighbour category (#1556); swipeStep decides, the grid keeps pan-y.
  let swipe: { id: number; x: number; y: number; type: string } | null = null, swipedAt = -Infinity;
  $('inv-grid').addEventListener('pointerdown', e => { swipe = e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType } : null; });
  $('inv-grid').addEventListener('pointercancel', () => { swipe = null; });   // the browser took the gesture as a vertical scroll
  $('inv-grid').addEventListener('pointerup', e => {
    const start = swipe; swipe = null;
    if (start?.id !== e.pointerId) return;
    const tabs = [...$('inv-cats').querySelectorAll<HTMLElement>('[data-chip]')].flatMap(chip => tabOf(chip.dataset.chip) ?? []);
    const next = swipeCategory(tabs, cat, swipeStep({ dx: e.clientX - start.x, dy: e.clientY - start.y, pointerType: start.type, onGrid: true }));
    if (!next) return;
    swipedAt = e.timeStamp;
    const hadFocus = el.contains(document.activeElement);
    selectTab(next);
    revealActiveChip($('inv-cats'));
    // The tile under the finger is gone: focus lands on the new category's chip, as after a chip tap.
    if (hadFocus) $('inv-cats').querySelector<HTMLElement>('[data-chip][aria-selected="true"]')?.focus({ preventScroll: true });
  });
  // The release of a swipe is not a tap on the tile it ended on. Only a pointer click right after the release is dropped:
  // a keyboard or gamepad activation (detail 0) and any later tap go through, so nothing stays armed.
  $('inv-grid').addEventListener('click', e => {
    if (e.detail > 0 && e.timeStamp - swipedAt < SWIPE_CLICK_MS) { swipedAt = -Infinity; e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  const onPick = (e: Event): void => {
    const p = s.profile, b = closestTarget(e, 'button'); if (!p || !b) return;
    if (cat === SETS_TAB) {
      const id = b.dataset.wearSet;
      if (id && ctx.sets) { ctx.sets.equipSet(id); render(); focusTile(tileFocus(b)); }
      return;
    }
    const none = itemSlotOf(b.dataset.none);
    if (none) { picked = null; dropPreview(); ctx.profileActions.unequip(none); }
    else {
      const skin = previewSkin(p.skin);
      const tile = tilesFor(cat, { ...p, skin }).find(t => t.part === b.dataset.part); if (!tile) return;
      // A first tap on a worn tile with variants only opens its bar; taking it off needs the None tile or a second tap (#671).
      const opens = !b.dataset.id && variantBarFor(tile) !== null && tile.worn && picked !== tile.part;
      if (!b.dataset.id) picked = variantBarFor(tile) ? tile.part : null;
      if (opens) { dropPreview(); render(); focusTile(tileFocus(b)); return; }
      const swatch = b.dataset.id ? tile.swatches.find(w => w.id === b.dataset.id) : undefined;
      const t = tapFor(tile, swatch, preview);
      if (t.kind === 'random') { dropPreview(); ctx.profileActions.equipRandom(t.slot); }
      else if (t.kind === 'locked' || t.kind === 'preview') { previewOrigin = tileFocus(b); preview = t.id; if (!colorOfItem(t.id)) ctx.profileActions.preview(t.id); }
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
    else if (id === 'inv-no') { dropPreview(); render(); focusTile(previewOrigin); }
    else if (closestTarget(e, '.item-bar-strip button')) onPick(e);
  });
  function onFoot(): void {
    const act = footAction; if (!act) return;
    if (act.action === 'equip') {
      // The only place an owned item is worn: selecting it before only previewed it (#1237).
      preview = null; ctx.profileActions.equip(act.id); render(); focusTile(previewOrigin);
      return;
    }
    const id = preview; if (!id || act.action !== 'buy') return;
    const finish = (bought: boolean): void => {
      preview = null;
      // Nur anziehen, wenn der Kauf geklappt hat (equip setzt auch die Figur zurück auf den gespeicherten Skin).
      // Eine gekaufte Farbe zieht buyItem selbst an.
      if (bought && !colorOfItem(id)) ctx.profileActions.equip(id);
      else ctx.profileActions.clearPreview();
      render();
      focusTile(previewOrigin);
    };
    // A live profile buys through the server: the answer comes later (#1346); a local purchase answers at once.
    const bought = a.buyItem(id);
    if (typeof bought === 'boolean') finish(bought);
    else { render(); void bought.then(finish); }   // the button shows "Buying…" until the server answers
  }
  function close(): void {
    dropPreview(); a.focusMenuFigure(false); ctx.home.to('m-step1');
  }
  $('inv-back').addEventListener('click', close);
  // The drawer owns gestures that start in it. Close only after an outside tap
  // finishes, so a scroll/drag cannot dismiss it on release over the beach.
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
      Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= 8 && outside(e.clientX, e.clientY)) $('inv-back').click();
  }, true);
  applyI18n(el);
  return { el, def: INVENTORY_DEF, render, show, get previewBall() { return preview ? ballById(preview)?.id ?? null : null; }, get previewColor() { return preview ? colorOfItem(preview) ?? null : null; } };
}
