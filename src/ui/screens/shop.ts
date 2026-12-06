import { overlayHeadHtml } from '../components/gold-chip';
import type { EconomyPorts } from '../contracts/economy';
import { ballById } from '../../data/balls';
import { BALL_STYLES, ballThumb } from '../../render/ball-styles';
import type { CosmeticSetUi, SessionQuery, SessionView, UiActions } from '../context';
import type { HomeReturn, ScreenRouter } from '../router';
import { $, closestTarget, esc } from '../dom';
import { FEATURED_TAB, shopTabSeason, SETS_TAB, buyStatus, featuredShop, isShopTab, nextShopTab, seasonalShop, setBuyStatus, setsShop, shopGroups, shopTabs, type ShopGroup, type ShopTabId } from '../../profile/shop';
import { setSeason, setSections, type SetOffer, type SetSection } from '../../profile/cosmetic-sets';
import type { SetCategory } from '../../data/cosmetic-sets';
import { colorOfItem, cosmeticById, type CosmeticItem } from '../../data/items';
import { SETS_ICON, colorBackground, cosmeticNameHtml, rarityAttributes, rarityLabel, rarityLegend, paintItemThumbs, setThumbHtml, setRarityItem, setPartsSpoken, swatchColors, variantSwatchHtml } from '../cosmetic-tiles';
import { bindChipRow, chipId, chipRowHtml, renderChipRow, revealActiveChip, type ChipSpec } from '../components/chip-row';
import { closeButton } from '../components/close-button';
import { icon } from '../components/icon';
import { registry as marks } from '../../render/icons/mark-registry';
import { insertCard, type ScreenHandle } from './types';
import { applyI18n } from '../i18n-dom';
import { t } from '../../i18n';
import { cosmeticSetKey, seasonKey, seasonNameKey, setCategoryKey } from '../text-keys';
import { itemLabel, variantName } from '../item-label';
import { footAction } from '../item-foot-model';
import type { Profile, ProfileStats } from '../../config/types';
import { itemFootView, liveButton, renderItemBar, shopButton, type ItemBarView } from '../item-foot';
import type { SeasonId } from '../../data/seasons';
import { SHOP_DEF } from './defs';
import { shownEconomy } from '../../profile/economy';

/** Select-then-buy (#1121): the tiles select, the sticky footer (`#shop-foot`, the card's own `.actions` row) holds the colours and the one buy button. */
/** The shop's element ids in the shared selected-item bar (#1683). */
const BAR_IDS = { strip: 'shop-colors', buy: 'shop-buy' } as const;
const HTML = `<div id="m-shop" class="cv" hidden>
      ${overlayHeadHtml('shop')}
      <div class="chip-row" id="shop-cats" data-i18n-aria-label="screens.shop.categories"></div>
      <div class="chip-row shop-setcats" id="shop-setcats" data-i18n-aria-label="screens.shop.setCategories" hidden></div>
      <div class="shopgrid" id="shop-grid" role="tabpanel"></div>
      <div class="sr-only" id="shop-status" role="status" aria-live="polite"></div>
      <div class="actions shop-foot item-bar" id="shop-foot" hidden></div>
      ${closeButton('shop-back', 'screens.common.back')}
    </div>`;

export { SHOP_DEF } from './defs';

/** Default tab: New, the newest release (#1061). The seasonal offer has its own tab (#1236); single items are bought in the wardrobe (#1684). */
export const FEATURED = FEATURED_TAB;
export type ShopTab = ShopTabId;
/** A set card's `data-part`: the selection and focus code treat it like a part tile. */
const SET_PART = 'set:';

export { itemLabel, variantName };

/** "3d 04:12:09" from a day on, else "04:12:09". */
export function countdownText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000)), days = Math.floor(total / 86400), p = (n: number) => String(n).padStart(2, '0');
  const clock = `${p(Math.floor(total % 86400 / 3600))}:${p(Math.floor(total % 3600 / 60))}:${p(total % 60)}`;
  return days > 0 ? `${days}d ${clock}` : clock;
}

export { shopButton };
/** The shop control that had focus before a rebuild: a chip, a set category jump chip (`jump`), a tile (`part`) or a footer control (`foot`: a colour's id, '' for the buy button). */
export type ShopFocus = { chip: string } | { jump: string } | { part: string } | { foot: string };
/** Selectors to try in order to put focus back after a rebuild: the active chip, then the back button, which is always there (#1121 review). */
export function focusCandidates(f: ShopFocus, activeTab: ShopTab): string[] {
  const chip = `#shop-cats [data-chip="${activeTab}"]`, back = '#shop-back';
  if ('chip' in f) return [`#shop-cats [data-chip="${f.chip}"]`, chip, back];
  if ('jump' in f) return [`#shop-setcats [data-chip="${f.jump}"]`, '#shop-setcats .chip.on', chip, back];
  if ('part' in f) return [`#shop-grid .shopitem[data-part="${f.part}"]`, chip, back];
  return [...(f.foot ? [`#shop-foot [data-id="${f.foot}"]:not(:disabled)`] : []), '#shop-buy:not(:disabled)', chip, back];
}

/** `open(tab)`: an id that is no shop tab, such as an old category link (`hair`), opens New (#1684). */
export interface ShopHandle extends ScreenHandle { open(tab?: string): void }

/** The slice of `UiContext` this screen reads; wiring passes the full context. */
export interface ShopPorts {
  /** The server's numbers while its economy is live (#1346). */
  economy?: EconomyPorts;
  query?: Partial<Pick<SessionQuery, 'itemSeasons' | 'itemSeasonRemaining' | 'blobColor'>>;
  /** Last release the New tab considers; the UI library caps it so its samples stay put when a release ships (#2001). The game shows the newest. */
  newUpTo?: string;
  router: Pick<ScreenRouter, 'show'>;
  home: Pick<HomeReturn, 'to'>;
  actions: Pick<UiActions, 'buyItem'>;
  /** `showOwnedInShop` (#1967) is read live on every render: off hides complete sets and fully bought parts. */
  session: Pick<SessionView, 'profile' | 'stats' | 'showOwnedInShop'>;
  /** Cosmetic sets (#1282). Without this port the shop has no Sets tab. */
  sets?: Pick<CosmeticSetUi, 'list' | 'buySet'>;
}

/** Shop: New, Seasonal and Sets (#1684); select a tile, buy in the footer through the shared `buyItem` action. */
export function mountShop(root: HTMLElement, ctx: ShopPorts): ShopHandle {
  const el = insertCard(root, SHOP_DEF.id, HTML);
  const s = ctx.session;
  let tab: ShopTab = FEATURED;   // Screen-lokaler Zustand
  let sel: { part: string; id: string } | null = null;   // the selected tile and the colour Kaufen buys
  let jump: SetCategory | undefined;   // the Sets view's category in view (#1734): the active jump chip
  const legend = rarityLegend($('shop-rarity-help'));
  function title(): void { if (!el.hidden) $('m-title').textContent = t('screens.title.shop'); }
  const seasons = () => ctx.query?.itemSeasons?.() ?? [];
  const owned = (i: CosmeticItem) => s.profile!.inventory.includes(i.id);
  const unbought = (g: ShopGroup): CosmeticItem[] => g.items.filter(i => !owned(i));
  /**
   * The empty state of a fully bought tab, set section or whole shop (#1967, #2071): the shopping-bag icon over the own-everything line.
   * A whole tab announces it once (`live`); a set section does not, since several sections of one view may be empty.
   */
  const ownAllHtml = (live: boolean, text = t('screens.shop.ownAll')): string =>
    `<div class="shop-empty"${live ? ' role="status"' : ''}><span class="shop-empty-ic" aria-hidden="true">${icon('mark:shopping', marks)}</span><p>${esc(text)}</p></div>`;

  function thumbHtml(item: CosmeticItem): string {
    const ball = ballById(item.id), color = colorOfItem(item.id);
    if (color) return `<span class="ic shop-swatch" style="background:${colorBackground(color)}"></span>`;
    if (ball) return `<img class="ic" width="64" height="64" alt="" src="${ballThumb(BALL_STYLES[ball.id])}">`;
    return `<canvas class="ic" width="64" height="64" data-thumb="${esc(item.id)}"></canvas>`;
  }
  const MAX_DOTS = 4;
  /** Small colour dots for the colours still on sale (#1121); more than four end in "+N". */
  function dotsHtml(group: ShopGroup, open: readonly CosmeticItem[]): string {
    if (open.length < 2) return '';
    const dots = open.slice(0, MAX_DOTS).map(i => `<span class="shop-dot" style="background:${swatchColors(group.part, 'tint' in i ? i.tint : undefined).bg}"></span>`).join('');
    return `<span class="shop-dots" aria-hidden="true">${dots}${open.length > MAX_DOTS ? `<span class="shop-more">+${open.length - MAX_DOTS}</span>` : ''}</span>`;
  }
  /** One tile per part (#1061): the picture, name and price of the selected (else first unbought) colour; selecting is the only action. */
  function tileHtml(group: ShopGroup): string {
    const open = unbought(group), on = sel?.part === group.part;
    const item = (on ? open.find(i => i.id === sel!.id) : undefined) ?? open[0]!;
    const season = 'season' in item ? item.season : undefined;
    return `<button type="button" class="shopitem${on ? ' on' : ''}" data-part="${esc(group.part)}"${rarityAttributes(item.id)} aria-pressed="${on}">${thumbHtml(item)}${cosmeticNameHtml(itemLabel(item.id), item.id, 'card')}` +
      `<small class="shop-price">${t('screens.common.gold', { n: item.price })}</small>` +
      (season ? `<small class="shop-season">${esc(t(seasonKey(season)))}</small>` : '') +
      dotsHtml(group, open) + '</button>';
  }
  /** A fully bought part of the newest release (#1684): it stays on New as a card with an owned mark, without price or selection. */
  function ownedHtml(group: ShopGroup): string {
    const item = group.items[0]!;
    return `<div class="shopitem owned" data-part="${esc(group.part)}"${rarityAttributes(item.id)}>${thumbHtml(item)}${cosmeticNameHtml(itemLabel(item.id), item.id, 'card')}` +
      `<small class="shop-owned">${esc(t('screens.shop.owned'))}</small></div>`;
  }
  const countdownLabel = (season: SeasonId): string => t('screens.shop.endsIn', { time: countdownText(ctx.query?.itemSeasonRemaining?.(season) ?? 0) });
  const tiles = (items: readonly CosmeticItem[]): ShopGroup[] => shopGroups(items, s.profile!.inventory);
  /** A part's card: a selectable tile while a colour is left, else the owned card (New #1967, season tabs #2079). */
  const cardHtml = (g: ShopGroup): string => unbought(g).length ? tileHtml(g) : ownedHtml(g);
  /** The New tab's heading and the parts of the newest release: owned parts as owned cards while the setting shows them (#1967), else the own-everything line once none is left. */
  const section = (heading: string, groups: readonly ShopGroup[]): string =>
    `<h2 class="shop-sec">${esc(heading)}</h2>${groups.length ? groups.map(cardHtml).join('') : ownAllHtml(true)}`;
  /** The selectable tiles of the active tab in display order (owned cards on New and season tabs are not). */
  function groupsOf(): ShopGroup[] {
    const season = shopTabSeason(tab);
    if (season) return tiles(seasonalShop([season]));
    if (tab === SETS_TAB) return [];   // set cards render in renderSets
    return tiles(featuredShop(seasons(), ctx.newUpTo).newest?.items ?? []);
  }
  /** The server's gold while its economy is live for the profile, else the profile's own (#1346). */
  const goldOf = (p: Profile): number => shownEconomy(ctx.economy?.shown(p.id), s.stats[p.id]).gold;
  const statsOf = (p: Profile): ProfileStats => ({ ...s.stats[p.id], gold: goldOf(p) });
  const modeOf = (p: Profile) => ctx.economy?.mode?.(p.id) ?? 'local';
  const liveOf = <V extends { label: string; disabled: boolean }>(p: Profile, button: V): V => liveButton(button, modeOf(p), ctx.economy?.busy?.(p.id) ?? false);
  /** The footer (#1683, the wardrobe's bar): colours still on sale, name and price (warning colour when too dear), and the one buy button. */
  function footView(group: ShopGroup): ItemBarView {
    const p = s.profile!, open = unbought(group), item = open.find(i => i.id === sel!.id)!;
    const status = buyStatus(p, statsOf(p), item.id, seasons());
    // A seasonal item names its season on the price line, as in the wardrobe (#1683).
    const foot = liveOf(p, itemFootView({ id: item.id, status, action: footAction(status, false), price: item.price, ...('season' in item && item.season ? { season: item.season } : {}) }));
    const strip = open.length > 1 ? open.map(i => variantSwatchHtml({
      part: group.part, id: i.id, ...('tint' in i && i.tint ? { tint: i.tint } : {}), on: i.id === item.id, dim: false, label: `${itemLabel(i.id)}${rarityLabel(i.id) ? `, ${rarityLabel(i.id)}` : ''}, ${t('screens.common.gold', { n: i.price })}`,
    })).join('') : null;
    return { strip, line: foot, button: { label: foot.label, disabled: foot.disabled, data: { buy: item.id } } };
  }

  const gold = (n: number) => t('screens.common.gold', { n });
  const setName = (o: SetOffer) => t(cosmeticSetKey(o.set.id));
  const setOffers = (): SetOffer[] => setsShop(s.profile!.inventory, seasons(), ctx.sets?.list ?? []);
  /** One card per offered set: a dressed wobble, rarity, the set price and the struck-through single prices. A complete set offers nothing.
   * Screen readers get one line instead of the visual pieces: set name, each part with its state, then the price once. */
  function setCardHtml(o: SetOffer): string {
    const on = sel?.part === SET_PART + o.set.id;
    const parts = o.set.items.map(id => ({ id, owned: o.owned.includes(id) }));
    const rarityItem = setRarityItem(o.set.items), rarity = rarityLabel(rarityItem);
    const spoken = [setName(o), ...rarity ? [rarity] : [], ...setPartsSpoken(parts),
      ...o.complete ? [] : [t('screens.shop.setPrice', { price: gold(o.price), full: gold(o.fullPrice) })]].join(', ');
    // A seasonal set outside Holidays (Ski, Penguin) keeps its theme and shows its season (#1734).
    const season = o.set.category === 'holidays' ? undefined : setSeason(o.set);
    // The season follows the price, as on an item tile, so a row's prices share one line (#1894).
    const body = `${setThumbHtml(o.set.items)}<span aria-hidden="true">${cosmeticNameHtml(setName(o), rarityItem, 'card')}</span>`;
    const tail = (season ? `<small class="shop-season">${esc(t(seasonKey(season)))}</small>` : '') + `<span class="sr-only">${esc(spoken)}</span>`;
    if (o.complete) return `<div class="shopitem shop-set complete" data-part="${SET_PART}${esc(o.set.id)}"${rarityAttributes(rarityItem)}>${body}<small class="shop-set-done" aria-hidden="true">${esc(t('screens.shop.owned'))}</small>${tail}</div>`;
    return `<button type="button" class="shopitem shop-set${on ? ' on' : ''}" data-part="${SET_PART}${esc(o.set.id)}"${rarityAttributes(rarityItem)} aria-pressed="${on}">${body}` +
      `<span class="shop-set-prices" aria-hidden="true"><small class="shop-price">${esc(gold(o.price))}</small><s class="shop-set-full">${esc(gold(o.fullPrice))}</s></span>${tail}</button>`;
  }
  /** A set part's single price. */
  const partPrice = (id: string): number => cosmeticById(id)?.price ?? 0;
  /** What buying the set saves against buying its missing parts alone (#1966); 0 when the discount rounds away. */
  const setSaving = (o: SetOffer): number => o.fullPrice - o.price;
  /**
   * The footer of a selected set (#1966): its name, price (warning colour when too dear), the struck-through sum of the missing parts and
   * the saving, then every part with its single price in the strip, the owned ones struck through, beside the one buy button.
   */
  function setFootView(o: SetOffer): ItemBarView {
    const p = s.profile!, status = setBuyStatus(p, statsOf(p), o.set, seasons());
    const b = liveOf(p, shopButton(status));   // live: through the server's set route (#1523), like an item
    const parts = o.set.items.map(id => {
      const tag = o.owned.includes(id) ? 's' : 'span';
      return `<${tag} class="set-part${tag === 's' ? ' owned' : ''}"><b>${esc(itemLabel(id))}</b><small>${esc(gold(partPrice(id)))}</small></${tag}>`;
    }).join('');
    const save = setSaving(o);
    return { strip: parts, stripLabel: t('screens.shop.setItems'),
      line: { nameHtml: `<span class="cosmetic-name"><b>${esc(setName(o))}</b></span>`, priceText: gold(o.price), priceShort: status.kind === 'short',
        ...save > 0 ? { fullText: gold(o.fullPrice), saveText: t('screens.shop.setSave', { gold: gold(save) }) } : {} },
      button: { label: b.label, disabled: b.disabled, data: { 'buy-set': o.set.id } } };
  }
  /** The spoken footer: set name, every part with its single price or owned state, the price against the sum, the saving, then why the button is off. */
  function setStatusText(o: SetOffer): string {
    const p = s.profile!, status = setBuyStatus(p, statsOf(p), o.set, seasons()), button = liveOf(p, shopButton(status));
    const note = status.kind === 'short' || (status.kind === 'buyable' && button.disabled) ? button.label : '';
    const parts = o.set.items.map(id => `${itemLabel(id)}: ${o.owned.includes(id) ? t('screens.shop.owned') : gold(partPrice(id))}`);
    const save = setSaving(o);
    return [setName(o), ...parts, t('screens.shop.setPrice', { price: gold(o.price), full: gold(o.fullPrice) }),
      ...save > 0 ? [t('screens.shop.setSave', { gold: gold(save) })] : [], ...note ? [note] : []].join(', ');
  }
  /** The Sets view's sections (#1734) over every offered set, so a category of complete sets keeps its heading; `shown` drops complete sets unless the setting shows them (#1967). */
  function setView(): { section: SetSection<SetOffer>; shown: SetOffer[] }[] {
    return setSections(setOffers(), o => o.set, seasons()).map(section => ({ section, shown: section.entries.filter(o => s.showOwnedInShop || !o.complete) }));
  }
  /** The selectable set cards in display order: a purchase hands focus to a neighbour from this list. */
  const setOrder = (): string[] => setView().flatMap(v => v.shown.filter(o => !o.complete).map(o => SET_PART + o.set.id));
  /** Jump chips only for sections with a card left (#1967 AC-4). */
  const jumpCategories = (): SetCategory[] => setView().filter(v => v.shown.length).map(v => v.section.category);
  const selectedSet = (offers: readonly SetOffer[]): SetOffer | undefined => offers.find(o => !o.complete && sel?.part === SET_PART + o.set.id);

  function statusText(group: ShopGroup): string {
    const p = s.profile!, item = unbought(group).find(i => i.id === sel!.id)!, status = buyStatus(p, statsOf(p), item.id, seasons());
    const button = liveOf(p, shopButton(status));
    const note = status.kind === 'short' || (status.kind === 'buyable' && button.disabled) ? button.label : '';
    return `${itemLabel(item.id)}${rarityLabel(item.id) ? `, ${rarityLabel(item.id)}` : ''}, ${t('screens.common.gold', { n: item.price })}${note ? `, ${note}` : ''}`;
  }

  /** Where focus sat before a rebuild, so the same control (or its tile) gets it back (#1074 review). */
  function focusBefore(): ShopFocus | null {
    const a = document.activeElement as HTMLElement | null | undefined;
    if (!a?.dataset) return null;
    if ($('shop-cats').contains(a) && a.dataset.chip) return { chip: a.dataset.chip };
    if ($('shop-setcats').contains(a) && a.dataset.chip) return { jump: a.dataset.chip };
    if ($('shop-foot').contains(a)) return { foot: a.dataset.id ?? '' };
    const part = a.closest<HTMLElement>('.shopitem')?.dataset.part;
    return $('shop-grid').contains(a) && part ? { part } : null;
  }
  function render(focus: ShopFocus | null = focusBefore()): void {
    title();
    const p = s.profile; if (!p) { $('shop-grid').innerHTML = ''; renderItemBar($('shop-foot'), null, BAR_IDS); return; }
    $('shop-gold').textContent = String(goldOf(p));   // the server's balance while its economy is live (#1346)
    legend.render();
    // An ended season or emptied Sets tab loses its chip and hands over to its neighbour (#1121); New stays (#1684).
    const visible = shopTabs(p.inventory, seasons(), ctx.sets?.list, ctx.newUpTo), shown = nextShopTab(tab, visible);
    if (shown && shown !== tab) { tab = shown; sel = null; }
    const cats = $('shop-cats');
    cats.hidden = visible.length === 0;
    renderChipRow(cats, visible.map((id): ChipSpec => ({
      id, icon: id === FEATURED ? 'achievement:star' : shopTabSeason(id) ? 'achievement:clock' : SETS_ICON,
      label: id === FEATURED ? t('screens.shop.new') : shopTabSeason(id) ? t(seasonNameKey(shopTabSeason(id)!)) : t('screens.shop.sets'),
    })), tab, 'shop-grid');
    if (visible.length) $('shop-grid').setAttribute('aria-labelledby', chipId('shop-grid', tab)); else $('shop-grid').removeAttribute('aria-labelledby');
    revealActiveChip(cats);
    if (visible.length && tab === SETS_TAB) { renderSets(focus); return; }
    $('shop-setcats').hidden = true; $('shop-setcats').innerHTML = '';
    const groups = visible.length ? groupsOf() : [];
    const group = sel ? groups.find(g => g.part === sel!.part) : undefined;
    if (sel && group && !unbought(group).some(i => i.id === sel!.id)) sel.id = unbought(group)[0]!.id;
    if (!group) sel = null;
    renderItemBar($('shop-foot'), group ? footView(group) : null, BAR_IDS);
    // The footer is rebuilt on every change, so a persistent polite region says the new selection, price and missing amount.
    $('shop-status').textContent = group ? statusText(group) : '';
    if (!visible.length) $('shop-grid').innerHTML = ownAllHtml(true, t('screens.shop.allBought'));
    else if (tab === FEATURED) {
      const f = featuredShop(seasons(), ctx.newUpTo);
      $('shop-grid').innerHTML = f.newest ? section(t('screens.shop.newIn', { version: f.newest.release }), shopGroups(f.newest.items, p.inventory, s.showOwnedInShop)) : '';
    } else {
      const season = shopTabSeason(tab)!;
      // Owned parts stay as owned cards while the setting shows them, as on New (#2079); a fully bought season keeps its
      // countdown over the empty state, never the countdown alone (#2071).
      const shown = shopGroups(seasonalShop([season]), p.inventory, s.showOwnedInShop);
      $('shop-grid').innerHTML = `<p class="shop-countdown" data-season="${esc(season)}">${esc(countdownLabel(season))}</p>` + (shown.length ? shown.map(cardHtml).join('') : ownAllHtml(true));
    }
    paintThumbs();
    syncCountdown();
    if (focus) restoreFocus(focus);
  }
  /** Focuses the first of `focusCandidates` that exists. */
  function restoreFocus(focus: ShopFocus): void {
    for (const sel of focusCandidates(focus, tab)) {
      const target = el.querySelector<HTMLElement>(sel);
      if (target) { target.focus({ preventScroll: true }); return; }
    }
  }
  const setSectionId = (category: string) => `shop-setsec-${category}`;
  /** The jump row of the Sets view (#1734): one chip per category on offer, the one in view active. */
  function renderJumps(categories: readonly SetCategory[]): void {
    const row = $('shop-setcats'), scrollLeft = row.scrollLeft;
    if (!jump || !categories.includes(jump)) jump = categories[0];
    row.hidden = categories.length < 2;   // one category needs no control
    row.innerHTML = row.hidden ? '' : chipRowHtml(categories.map((id): ChipSpec => ({ id, icon: '', label: t(setCategoryKey(id)) })), jump ?? '', 'shop-grid', 'shop-setcats');
    row.scrollLeft = scrollLeft;
  }
  /** The Sets tab (#1282): set cards under one heading per category (#1734); a selected set fills the footer. */
  function renderSets(focus: ShopFocus | null): void {
    const chosen = selectedSet(setOffers()), view = setView();
    if (!chosen) sel = null;
    renderItemBar($('shop-foot'), chosen ? setFootView(chosen) : null, BAR_IDS);
    $('shop-status').textContent = chosen ? setStatusText(chosen) : '';
    // A section that hiding left empty keeps its heading, marked so the scroll spy skips it, over the own-everything line (#1967).
    $('shop-grid').innerHTML = view.map(({ section: sec, shown }) =>
      `<h2 class="shop-sec" id="${setSectionId(sec.category)}"${shown.length ? '' : ' data-empty=""'}>${esc(t(setCategoryKey(sec.category)))}</h2>${shown.length ? shown.map(setCardHtml).join('') : ownAllHtml(false)}`).join('');
    renderJumps(jumpCategories());
    paintThumbs();
    syncCountdown();
    if (focus) restoreFocus(focus);
  }
  /** The Seasonal tab ticks every second while it shows; a season that ends meanwhile drops its tiles (and the tab) through a re-render. */
  let ticker: ReturnType<typeof setInterval> | undefined;
  function tick(): void {
    if (el.hidden || !shopTabSeason(tab)) { syncCountdown(); return; }
    if (!seasons().includes(shopTabSeason(tab)!)) { render(); return; }
    for (const c of el.querySelectorAll<HTMLElement>('#shop-grid .shop-countdown')) c.textContent = countdownLabel(c.dataset.season as SeasonId);
  }
  function syncCountdown(): void {
    const want = !el.hidden && !!shopTabSeason(tab) && !!ctx.query?.itemSeasonRemaining;
    if (want && ticker === undefined) ticker = setInterval(tick, 1000);
    else if (!want && ticker !== undefined) { clearInterval(ticker); ticker = undefined; }
  }
  function paintThumbs(): void {
    if (s.profile) paintItemThumbs($('shop-grid'), ctx.query?.blobColor?.(0) ?? '', 64);
  }
  bindChipRow($('shop-cats'), id => {
    if (!isShopTab(id) || !shopTabs(s.profile?.inventory ?? [], seasons(), ctx.sets?.list, ctx.newUpTo).includes(id)) return;
    tab = id; sel = null; jump = undefined; render(); el.scrollTop = 0;
  });
  let pinned = false;
  /** Bottom edge of the sticky jump row: a section heading at or above it is the one in view. */
  const jumpEdge = (): number => $('shop-setcats').getBoundingClientRect().bottom;
  /** A jump chip scrolls its section heading up to the sticky jump row (#1734). */
  bindChipRow($('shop-setcats'), id => {
    const heading = el.querySelector<HTMLElement>(`#${setSectionId(id)}`); if (!heading) return;
    jump = id as SetCategory; pinned = true;
    renderJumps(jumpCategories());
    el.scrollTop += heading.getBoundingClientRect().top - jumpEdge() - 4;
  });
  /** Scrolling by hand moves the active jump chip to the last heading that reached the row. */
  el.addEventListener('scroll', () => {
    const row = $('shop-setcats'); if (tab !== SETS_TAB || row.hidden) return;
    if (pinned) { pinned = false; return; }   // the jump's own scroll: the chosen chip stays, also for a last section too short to reach the row
    const edge = jumpEdge() + 8, headings = [...el.querySelectorAll<HTMLElement>('#shop-grid .shop-sec:not([data-empty])')];
    const inView = headings.filter(h => h.getBoundingClientRect().top <= edge).at(-1) ?? headings[0];
    const id = inView?.id.slice('shop-setsec-'.length) as SetCategory | undefined;
    if (!id || id === jump) return;
    jump = id;
    for (const chip of row.querySelectorAll<HTMLElement>('[data-chip]')) {
      const on = chip.dataset.chip === id;
      chip.classList.toggle('on', on); chip.setAttribute('aria-selected', String(on)); chip.tabIndex = on ? 0 : -1;
    }
    revealActiveChip(row);
  }, { passive: true });
  /** Brings a selected tile into view above the sticky footer, which only now takes its height. */
  function revealTile(part: string): void {
    const tile = el.querySelector<HTMLElement>(`#shop-grid .shopitem[data-part="${part}"]`); if (!tile) return;
    tile.scrollIntoView?.({ block: 'nearest' });
    const hidden = tile.getBoundingClientRect().bottom - $('shop-foot').getBoundingClientRect().top;
    if (hidden > -6) el.scrollTop += hidden + 6;
  }
  /** Focus after a purchase: `order[at]` itself while still selectable, else the next of `order`, else the ones before it nearest first, else the active chip. */
  function focusNeighbour(order: readonly string[], at: number, now: readonly string[]): void {
    const from = Math.max(at, 0), left = new Set(now), next = [...order.slice(from), ...order.slice(0, from).reverse()].find(x => left.has(x));
    restoreFocus({ part: next ?? '' });
  }
  $('shop-grid').addEventListener('click', e => {
    const part = closestTarget(e, 'button.shopitem')?.dataset.part; if (!part) return;
    sel = sel?.part === part ? null : { part, id: '' };   // an empty id resolves to the first unbought colour in render
    render({ part });
    if (sel) revealTile(part);
  });
  $('shop-foot').addEventListener('click', e => {
    const setId = closestTarget(e, 'button[data-buy-set]')?.dataset.buySet;
    if (setId) {
      if (!ctx.sets || sel?.part !== SET_PART + setId) return;
      const before = setOrder(), at = before.indexOf(sel.part);
      const finish = (bought: boolean): void => {
        if (!bought) { render(); return; }
        // The bought card leaves (or stays as a complete card, which takes no focus): focus the next card, else the one before, else the active chip (#1967 AC-5).
        sel = null; render(null);
        focusNeighbour(before, at, setOrder());
      };
      const bought = ctx.sets.buySet(setId);
      if (typeof bought === 'boolean') finish(bought);
      else { render(); void bought.then(finish); }   // the footer shows "Buying…" until the server answers (#1523)
      return;
    }
    const id = closestTarget(e, 'button[data-buy]')?.dataset.buy;
    if (id) {
      if (!sel || !cosmeticById(id)) return;
      const before = groupsOf().map(g => g.part), at = before.indexOf(sel.part);
      const finish = (bought: boolean): void => {
        if (!bought) { render(); return; }
        sel = null; render(null);
        // Focus: the tile again while colours are left, else the neighbour after it, else the one before, else the active chip.
        focusNeighbour(before, at, groupsOf().map(g => g.part));
      };
      // A live profile buys through the server: the answer comes later (#1346); a local purchase answers at once.
      const bought = ctx.actions.buyItem(id);
      if (typeof bought === 'boolean') finish(bought);
      else { render(); void bought.then(finish); }   // the footer shows "Buying…" until the server answers
      return;
    }
    const sw = closestTarget(e, 'button.inv-sw')?.dataset;
    if (sw?.part && sw.id && sel?.part === sw.part) { sel.id = sw.id; render({ foot: sw.id }); }
  });
  $('shop-back').addEventListener('click', () => ctx.home.to('m-step1'));
  function open(next?: string): void { tab = isShopTab(next) ? next : FEATURED; sel = null; jump = undefined; ctx.router.show('m-shop'); render(null); el.scrollTop = 0; }
  applyI18n(el);
  return { el, def: SHOP_DEF, render, open };
}
