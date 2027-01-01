import type { Outfit, Profile } from '../config/types';
import { OUTFIT_SLOTS, outfitItems, wearsOutfit, wornOutfit } from '../profile/outfits';
import { t } from '../i18n';
import { emptyState } from './components/empty-state';
import { setThumbHtml } from './cosmetic-tiles';
import type { OutfitUi } from './contracts/cosmetic-sets';
import type { ItemBarView } from './item-foot';
import { esc } from './dom';

/** What the player does with the own sets (#2687): one slot on trial, the choice of a slot to save into, or the question before a used slot is replaced. */
export type OwnSetsAction = { kind: 'preview' | 'replace'; slot: number } | { kind: 'choose' };

const slotName = (slot: number): string => t('screens.inv.ownSlot', { n: slot + 1 });

function slotHtml(profile: Profile, slot: number, action: OwnSetsAction | null): string {
  const outfit = profile.outfits?.[slot] ?? null, name = slotName(slot), worn = !!outfit && wearsOutfit(profile, outfit);
  const marked = action && (action.kind === 'choose' || action.slot === slot);
  const label = outfit ? worn ? `${name}, ${t('screens.inv.equipped')}` : name : `${t('screens.inv.saveOutfit')}: ${name}`;
  return `<div class="inv-tile inv-set own${outfit ? '' : ' own-empty'}${worn ? ' on' : ''}${marked ? ' picked' : ''}">` +
    `<button type="button" class="inv-main" data-own="${slot}" data-part="own:${slot}" aria-label="${esc(label)}">` +
    `${outfit ? setThumbHtml(outfitItems(outfit)) : '<span class="own-plus" aria-hidden="true"></span>'}<b>${esc(name)}</b>` +
    `${worn ? '<span class="inv-check" aria-hidden="true"></span>' : ''}</button></div>`;
}

/** The section above the built-in sets: the five slots, or without an account the way to sign in. Nothing where the game has no accounts. */
export function ownSetsHtml(state: ReturnType<OutfitUi['state']>, profile: Profile, action: OwnSetsAction | null): string {
  if (state === 'off') return '';
  const head = (button: string) => `<div class="own-head"><h2 class="section-head inv-setsec" id="inv-setsec-own">${esc(t('screens.inv.ownSets'))}</h2>${button}</div>`;
  if (state === 'signed-out') return head('') + emptyState({ scene: 'chest', title: t('empty.ownSets.title'), text: t('screens.inv.ownSignin', { n: OUTFIT_SLOTS }), textClass: 'own-signin-text', className: 'own-signin',
    action: `<button type="button" class="btn primary" data-own-signin data-part="own:signin">${esc(t('screens.friends.signinAction'))}</button>` });
  const saving = action?.kind === 'choose' || action?.kind === 'replace';
  return head(`<button type="button" class="btn own-save${saving ? ' own-saving' : ''}" data-own-save data-part="own:save">${esc(t('screens.inv.saveOutfit'))}</button>`) +
    `<div class="own-strip">${Array.from({ length: OUTFIT_SLOTS }, (_, slot) => slotHtml(profile, slot, action)).join('')}</div>`;
}

/** The selected-item bar for the own sets: Equip for the slot on trial, the slot choice without a primary button, or the question with the old and the new picture. */
export function ownSetBar(profile: Profile, action: OwnSetsAction): ItemBarView {
  const picture = (outfit: Outfit) => setThumbHtml(outfitItems(outfit));
  const bar = (text: string, strip: string | null, button: ItemBarView['button']): ItemBarView =>
    ({ strip, stripLabel: t('screens.inv.ownSets'), line: { nameHtml: `<b>${esc(text)}</b>`, priceText: '', priceShort: false }, button, cancel: true });
  if (action.kind === 'choose') return bar(t('screens.inv.chooseSlot'), picture(wornOutfit(profile)), null);
  const saved = profile.outfits![action.slot]!;
  if (action.kind === 'replace') return bar(t('screens.inv.replaceAsk', { n: action.slot + 1 }), `${picture(saved)}<span class="own-arrow" aria-hidden="true">→</span>${picture(wornOutfit(profile))}`, { label: t('screens.inv.replace'), disabled: false, data: {} });
  const worn = wearsOutfit(profile, saved);
  return bar(slotName(action.slot), null, { label: t(worn ? 'screens.inv.equipped' : 'screens.inv.equip'), disabled: worn, data: {} });
}
