import { GOLD_CSS } from '../../render/gold';
import { ballById, DEFAULT_BALL, type BallId } from '../../data/balls';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import type { ProfileActions, SessionQuery, SessionView, UiActions } from '../context';
import type { ScreenDef, ScreenRouter } from '../router';
import { ITEMS, colorOfItem, type Item, type ItemSlot } from '../../data/items';
import { COLORS, PALETTES, HAIR_BASE, colorLabel, paletteFor, type ColorName } from '../../data/colors';
import type { SkinRef } from '../../config/types';
import type { ColorSwatch, InventoryCategory, InventoryLabels, InventoryTileInput, Swatch, Tile } from '../contracts/inventory';
import { colorSwatches as modelColorSwatches, inventoryPreviewSkin, inventoryView, tapFor, tilesFor as modelTilesFor, variantBarFor } from './inventory-model';
import { drawItemThumb } from '../../render/skins/thumbnail';
import { $, closestTarget, esc, replay } from '../dom';
import { shopButton } from './shop';
import { itemLabel, variantName } from '../item-label';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t, textKey } from '../../i18n';

const HTML = `<div id="m-inventory" class="cv" hidden>
      <button id="inv-back" class="back btn" data-i18n="screens.inv.back"></button>
      <h1 class="inv-title" id="inv-title" data-i18n="screens.title.wardrobe"></h1>
      <div class="shopgold"><span data-i18n="screens.common.yourGold"></span><b id="inv-gold" aria-live="polite">0</b></div>
      <div class="inv-body">
        <div class="inv-cats" id="inv-cats"></div>
        <div class="inv-grid" id="inv-grid"></div>
      </div>
      <div class="inv-vbar" id="inv-vbar" hidden></div>
      <div class="inv-buybar" id="inv-buybar" hidden><span class="bn" id="inv-buy-name"></span><span class="bp" id="inv-buy-price"></span><button id="inv-buy" class="primary"></button><button id="inv-no" data-i18n="screens.inv.no"></button></div>
    </div>`;

export const INVENTORY_DEF: ScreenDef = { id: 'm-inventory', group: 'menu', primary: 'inv-back' };

/** Tabs ohne Items blendet render() aus (leer, wenn ein Slot keine Items hat). */
export const SLOTS: readonly { slot: InventoryCategory; ic: string }[] = [
  { slot: 'color', ic: '🎨' },
  { slot: 'ball', ic: '🏐' },
  { slot: 'hair', ic: '💇' },
  { slot: 'head-top', ic: '🧢' },
  { slot: 'eyes', ic: '👀' },
  { slot: 'eye-line', ic: '🕶️' },
  { slot: 'mouth', ic: '👄' },
  { slot: 'neck', ic: '🌺' },
  { slot: 'body', ic: '🥋' },
];

/** Narrow a `data-` string back to its category or slot, without a cast; undefined when it names neither. */
const categoryOf = (v: string | undefined): InventoryCategory | undefined => SLOTS.find(c => c.slot === v)?.slot;
const itemSlotOf = (v: string | undefined): ItemSlot | undefined => ITEMS.find(i => i.slot === v)?.slot;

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
const visibleCategories = (): InventoryCategory[] =>
  SLOTS.filter(c => c.slot === 'ball' || c.slot === 'color' || ITEMS.some(i => i.slot === c.slot)).map(c => c.slot);

/** Kachelname eines Teils; „Noppen/Glatt“ nur für Kopfformen, sonst der Item-Name (unbekannt: die Teil-ID). */
function partLabel(part: string): string {
  const key = part === 'bumps' || part === 'plain' ? `screens.part.${part}` : `screens.item.${part}`;
  const v = t(textKey(key));
  return v === key ? part : v;
}

/** Farbe des Basis-Punkts: die Standardfarbe, die das Teil ohne Variante zeichnet. */
const BASE_DOT: Record<string, string> = {santahat: '#dc3545', santabeard: '#fff8ee', santaoutfit: '#dc3545', elfhat: '#279655', elfoutfit: '#279655', antlers: '#a77545', charcoaleyes: '#282c31', carrotnose: '#f58a22', lipstick: '#d6213f', biggrin: '#d6213f', tongue: '#ff5a7a', lollipop: '#ff7ab8', fangs: '#ffffff', whistle: '#2a2d3a', bowtie: '#d9475f', goldmedal: '#f4c64e', spacesuit: '#f1f3f7', jumpsuit: '#f6f4ee', roundeyes: '#d9a400', cateyes: '#d9a400', buttoneyes: '#d9a400', sleepyeyes: '#d9a400', cyclops: '#d9a400', sunglasses: '#1b1b22', nerdglasses: '#1b1b22', monocle: '#d9a400', cap: '#2f8cff', headband: '#ff3b6b', napoleon: '#2a2d3a', crown: '#ffc83d', pirate: '#26262e', bikehelmet: '#3ddc84', soldierhelmet: '#6b7a2a', wizard: '#5b3fd0', lei: '#ff9f43', goldchain: '#f4c64e', piratebelt: '#d63a3a', leatherbelt: '#c58b4a', vampirecape: '#6e2449', overalls: '#397ba8', tutu: '#f4a3ca', shorthair: HAIR_BASE.fill, sidepart: HAIR_BASE.fill, curls: HAIR_BASE.fill, mohawk: HAIR_BASE.fill, longhair: HAIR_BASE.fill, bun: HAIR_BASE.fill, pompadour: HAIR_BASE.fill, walrus: HAIR_BASE.fill, handlebar: HAIR_BASE.fill, pencil: HAIR_BASE.fill, chevron: HAIR_BASE.fill, fumanchu: HAIR_BASE.fill, scarf: '#d9475f', bandana: '#2f8cff', swimring: '#f4d03f', stripedswimsuit: '#d94a4a', hawaiishirt: '#2f9bb5', lifevest: '#f08a24', herocape: '#d62f3f', divingmask: '#2f8cff', heartglasses: '#ff4d79', starglasses: '#ffc83d', glasses3d: '#e03a3a', skigoggles: '#e8452c'};

/** Part id of the Random tile in the ball and colour grids. */
const RANDOM_PART = 'random';

export type { BuyBar, ColorSwatch, InventoryCategory, Swatch, SwatchState, TapTarget, Tile } from '../contracts/inventory';
export { buyBarFor, tapFor, tapTarget, variantBarFor } from './inventory-model';

const inventoryLabels = (): InventoryLabels => ({
  random: t('screens.common.random'), item: itemLabel, part: partLabel, color: colorLabel,
  gold: n => t('screens.common.gold', { n }), state: state => t(textKey(`screens.inv.state.${state}`)),
});
export const tilesFor = (slot: InventoryCategory, p: InventoryTileInput): Tile[] => modelTilesFor(slot, p, inventoryLabels());
export const colorSwatches = (tiles: readonly Tile[], current: ColorName = 'Orange'): ColorSwatch[] => modelColorSwatches(tiles, current, inventoryLabels());

/** Snowflake remains identifiable on small and dimmed locked swatches, beside plain White. */
const SNOW_SWATCH_ICON = encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path d="M20 4v32M6.14 12l27.72 16M6.14 28l27.72-16M15 8l5 5 5-5M15 32l5-5 5 5M7 18l7-2-2-7M33 22l-7 2 2 7M12 31l2-7-7-2M28 9l-2 7 7 2" fill="none" stroke="#526879" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
const colorBackground = (name: ColorName): string => {
  if (PALETTES[name].material === 'gold') return GOLD_CSS;
  if (PALETTES[name].material === 'snow') return `url('data:image/svg+xml,${SNOW_SWATCH_ICON}') center / 72% 72% no-repeat, linear-gradient(145deg, #ffffff, #d1e1e9)`;
  return COLORS[name][0];
};

export interface InventoryHandle extends ScreenHandle { show(): void; readonly previewBall: BallId | null; readonly previewColor: ColorName | null }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface InventoryPorts {
  /** Optional catalog context for canonical UI-library samples. */
  catalog?: readonly Item[];
  router: Pick<ScreenRouter, 'show'>;
  actions: Pick<UiActions, 'buyItem' | 'focusMenuFigure'>;
  profileActions: Pick<ProfileActions, 'equip' | 'equipRandom' | 'preview' | 'clearPreview' | 'unequip'>;
  query: Pick<SessionQuery, 'blobColor' | 'itemSeasons'>;
  session: SessionView;
}

/** Umkleide: Kategorien und Kachel-Raster; Anziehen wirkt sofort an der Menü-Figur und wird sofort gespeichert. */
export function mountInventory(root: HTMLElement, ctx: InventoryPorts): InventoryHandle {
  const el = insertCard(root, INVENTORY_DEF.id, HTML);
  const s = ctx.session, a = ctx.actions;
  let cat: InventoryCategory = visibleCategories()[0];   // Screen-lokaler Zustand (D28)
  let picked: string | null = null;   // part whose variants the bar shows (#671); cleared with the category
  let preview: string | null = null;   // nicht besessenes Item, das die Figur gerade probeweise trägt; nie gespeichert

  /** Nur Teile werden an der Figur probeweise getragen; Ball und Farbe haben eigene Vorschauen. */
  const previewSkin = (skin: SkinRef): SkinRef => inventoryPreviewSkin(skin, preview);
  function title(): void { if (!el.hidden) $('m-title').textContent = t('screens.title.wardrobe'); }
  const variantLabel = (id: string): string => { const v = id.split(':')[1]; return v ? variantName(v) : t('screens.inv.default'); };
  function swatchHtml(sw: ColorSwatch): string {
    return `<button class="inv-main inv-swatch ${sw.state}" data-part="${esc(sw.name)}" data-caption="${esc(sw.caption)}" aria-pressed="${sw.state === 'worn'}" aria-label="${esc(sw.label)}">` +
      `<span class="inv-color" style="background:${colorBackground(sw.shown)}"></span>${sw.name === RANDOM_PART ? '<span class="inv-dice" aria-hidden="true">🎲</span>' : ''}${sw.state === 'locked' ? '<span class="inv-lock" aria-hidden="true">🔒</span>' : ''}</button>`;
  }
  const swatchCaption = (text: string): string => `<div class="inv-caption" id="inv-caption" aria-hidden="true">${esc(text)}</div>`;
  const dotColors = (tile: Tile, w: Swatch): { bg: string; edge: string } => ({ bg: w.tint?.material === 'gold' ? GOLD_CSS : w.tint?.fill ?? BASE_DOT[tile.part] ?? '#ccc', edge: w.tint?.edge ?? '#143f85' });
  /** Variant bar (#671): one 44px target per colour of the picked part; locked ones carry lock and price. */
  function variantBarHtml(tile: Tile, variants: Swatch[]): string {
    return variants.map(w => {
      const { bg, edge } = dotColors(tile, w);
      return `<span class="vsw"><button class="inv-sw${w.on ? ' on' : ''}${w.owned ? '' : ' dim'}" data-part="${esc(tile.part)}" data-id="${esc(w.id)}" style="--inv-swatch:${bg};border-color:${edge}" aria-pressed="${w.on}" aria-label="${esc(tile.name)} ${esc(variantLabel(w.id))}${w.owned ? '' : `, ${w.level !== undefined ? t('screens.inv.levelLocked', { n: w.level }) : t('screens.common.gold', { n: w.price })}`}"></button>` +
        (w.owned ? '' : `<small aria-hidden="true">🔒 ${w.level !== undefined ? t('screens.inv.levelLocked', { n: w.level }) : w.price}</small>`) + `</span>`;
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
    const dice = isRandom ? '<span class="inv-dice" aria-hidden="true">🎲</span>' : '';
    const thumbHtml = dice + (color ? `<span class="inv-color" style="background:${colorBackground(color)}"></span>` : ball ? `<img width="64" height="64" alt="" data-ball-thumb="${ball.id}" src="${ballThumb(BALL_STYLES[ball.style])}">` : `<canvas width="64" height="64" data-thumb="${esc(thumb)}"></canvas>`);
    return `<div class="inv-tile${tile.worn ? ' on' : ''}${picked === tile.part && barred ? ' picked' : ''}${tile.owned ? '' : ' locked'}">` +
      `<button class="inv-main" data-part="${esc(tile.part)}"${ball || color ? ` aria-pressed="${tile.worn}"` : ''}>${thumbHtml}` +
      `<b>${esc(tile.name)}</b>${tile.owned ? '' : `<span class="inv-lock">🔒 ${tile.price}</span>`}</button>` +
      (dots ? `<div class="inv-dots${barred ? ' hint' : ''}"${barred ? ' aria-hidden="true"' : ''}>${dots}</div>` : '') + `</div>`;
  }
  let previewOrigin: { part?: string; id?: string; none?: string } | null = null;
  const tileFocus = (button: HTMLElement) => ({ part: button.dataset.part, id: button.dataset.id, none: button.dataset.none });
  function focusTile(target: typeof previewOrigin): void {
    if (!target) return;
    const button = [...$('inv-grid').querySelectorAll<HTMLButtonElement>('button'), ...$('inv-vbar').querySelectorAll<HTMLButtonElement>('button')].find(button =>
      button.dataset.part === target.part && button.dataset.id === target.id && button.dataset.none === target.none);
    button?.focus({ preventScroll: true });
  }
  function render(): void {
    const active = document.activeElement;
    const focusedTile = active instanceof HTMLElement && ($('inv-grid').contains(active) || $('inv-vbar').contains(active)) ? tileFocus(active) : null;
    const restoreOrigin = active === $('inv-buy') || active === $('inv-no');
    const gridScroll = $('inv-grid').scrollTop;
    title();
    const p = s.profile; if (!p) return;
    const view = inventoryView({ profile: p, stats: s.stats[p.id], category: cat, picked, preview, seasons: ctx.query.itemSeasons?.(), catalog: ctx.catalog }, inventoryLabels());
    $('inv-gold').textContent = String(view.gold);
    const { barTile, variants, buyBar: barView } = view;
    const bar = $('inv-buybar'); bar.hidden = barView.hidden;
    bar.classList.toggle('bare', barView.bare);
    if (barView.actionId && barView.status) {
      const b = shopButton(barView.status);
      $('inv-buy-name').textContent = itemLabel(barView.actionId);
      const price = b.level !== undefined ? t('screens.inv.levelLocked', { n: b.level }) : t('screens.common.gold', { n: barView.price });
      // Out of season the disabled button carries the season; during its sale the price does.
      const season = barView.season && barView.status.kind !== 'season' ? t(textKey(`screens.shop.season.${barView.season}`)) : '';
      $('inv-buy-price').textContent = season ? `${price} · ${season}` : price;
      const buy = $<HTMLButtonElement>('inv-buy'); buy.textContent = b.label; buy.disabled = barView.disabled;
      $('inv-no').style.visibility = barView.cancelVisible ? '' : 'hidden';
    }
    const cats = $('inv-cats'), scrollLeft = cats.scrollLeft;
    const focusedCat = cats.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.cat : undefined;
    const visible = new Set(visibleCategories());
    cats.innerHTML = SLOTS.filter(c => visible.has(c.slot)).map(c => `<button class="inv-cat${c.slot === cat ? ' on' : ''}" data-cat="${c.slot}" aria-pressed="${c.slot === cat}"><span class="ic">${c.ic}</span>${t(textKey(`screens.inv.cat.${c.slot}`))}</button>`).join('');
    if (focusedCat) cats.querySelector<HTMLButtonElement>(`[data-cat="${focusedCat}"]`)?.focus({ preventScroll: true });
    cats.scrollLeft = scrollLeft;
    const none = view.none ?
      `<div class="inv-tile${view.none.worn ? ' on' : ''}"><button class="inv-main" data-none="${view.none.slot}"><span class="inv-x">∅</span><b>${t('screens.inv.none')}</b></button></div>` : '';
    $('inv-grid').classList.toggle('inv-swatches', view.colors);
    if (view.colors) {
      $('inv-grid').innerHTML = swatchCaption(view.caption) + view.swatches.map(swatchHtml).join('');
    } else $('inv-grid').innerHTML = none + view.tiles.map(tileHtml).join('');
    $('inv-grid').scrollTop = gridScroll;
    $('inv-vbar').hidden = !(barTile && variants);
    $('inv-vbar').innerHTML = barTile && variants ? variantBarHtml(barTile, variants) : '';
    focusTile(focusedTile ?? (restoreOrigin && !preview ? previewOrigin : null));
    sizeGrid();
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
      const colors = cat === 'color', gap = colors ? 10 : 12;
      if (colors) height -= $('inv-caption').offsetHeight + gap;
      // Opening variants must not feed their growing height back into their own scale.
      else height += $('inv-vbar').offsetHeight + $('inv-buybar').offsetHeight;
      const { columns, size } = fitCells(grid.querySelectorAll(colors ? '.inv-swatch' : '.inv-tile').length,
        width, height, colors ? 44 : 64, colors ? (portrait ? 128 : 160) : (portrait ? 112 : 128), gap, colors ? 0 : 22, colors ? 0 : 72);
      el.style.setProperty('--inv-columns', String(columns));
      el.style.setProperty(colors ? '--inv-cell' : '--inv-thumb', `${size}px`);
      if (!colors) el.style.setProperty('--inv-scale', String(size / 64));
    }
    const pal = paletteFor(ctx.query.blobColor(0)), dpr = Math.min(2, devicePixelRatio || 1);
    for (const cv of $('inv-grid').querySelectorAll<HTMLCanvasElement>('canvas[data-thumb]')) {
      cv.width = cv.height = Math.round(cv.getBoundingClientRect().width * dpr);
      const c = cv.getContext('2d'); if (c) drawItemThumb(c, cv.width, cv.dataset.thumb!, pal);
    }
    for (const img of grid.querySelectorAll<HTMLImageElement>('img[data-ball-thumb]')) {
      const ball = ballById(img.dataset.ballThumb ?? ''), size = roomy ? Math.round(img.getBoundingClientRect().width * dpr) : 64;
      if (ball && img.dataset.resolution !== String(size)) {
        img.src = ballThumb(BALL_STYLES[ball.style], size); img.dataset.resolution = String(size);
      }
    }
  }
  new ResizeObserver(sizeGrid).observe($('inv-grid'));
  /** Vorschau verwerfen: die Figur trägt wieder den gespeicherten Skin. */
  function dropPreview(): void { if (preview) { preview = null; ctx.profileActions.clearPreview(); } }
  function show(): void {
    cat = visibleCategories()[0]; picked = null; preview = null; previewOrigin = null; render(); ctx.router.show('m-inventory'); title();
    sizeGrid();
    $('inv-cats').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    $('inv-grid').scrollTop = 0;
    a.focusMenuFigure(true);
  }
  $('inv-cats').addEventListener('click', e => {
    const next = categoryOf(closestTarget(e, 'button[data-cat]')?.dataset.cat); if (!next) return;
    dropPreview(); picked = null; cat = next; render();
    $('inv-grid').scrollTop = 0;
    a.focusMenuFigure(true, cat === 'body' ? 'body' : 'head');
  });
  /** Hover, Fokus und Tipp zeigen Name (und Preis) der Farbe in der Zeile über dem Raster. */
  const showCaption = (e: Event): void => {
    const sw = closestTarget(e, '.inv-swatch'), cap = document.getElementById('inv-caption');
    if (sw && cap) cap.textContent = sw.dataset.caption ?? '';
  };
  $('inv-grid').addEventListener('mouseover', showCaption);
  $('inv-grid').addEventListener('focusin', showCaption);
  const onPick = (e: Event): void => {
    const p = s.profile, b = closestTarget(e, 'button'); if (!p || !b) return;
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
      else if (t.kind === 'locked') { previewOrigin = tileFocus(b); preview = t.id; if (!colorOfItem(t.id)) ctx.profileActions.preview(t.id); }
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
  $('inv-vbar').addEventListener('click', onPick);
  $('inv-buy').addEventListener('click', () => {
    const id = preview; if (!id) return;
    const bought = a.buyItem(id); preview = null;
    // Nur anziehen, wenn der Kauf geklappt hat (equip setzt auch die Figur zurück auf den gespeicherten Skin).
    // Eine gekaufte Farbe zieht buyItem selbst an.
    if (bought && !colorOfItem(id)) ctx.profileActions.equip(id);
    else ctx.profileActions.clearPreview();
    render();
    focusTile(previewOrigin);
  });
  $('inv-no').addEventListener('click', () => { dropPreview(); render(); focusTile(previewOrigin); });
  function close(): void {
    dropPreview(); a.focusMenuFigure(false); ctx.router.show('m-step1'); $('m-title').textContent = 'Wobble Beach'; replay($('m-step1'), true);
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
