import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import type { TextKey } from '../../../src/i18n';
import { ITEMS } from '../../../src/data/items';
import { itemLabel } from '../../../src/ui/item-label';
import { shopButton } from '../../../src/ui/item-foot';
import { gameOverButtons } from '../../../src/ui/screens/game-over';
import { profileDeviceOptions } from '../../../src/ui/components/device-options';
import { mutateWithUnlocks } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

afterEach(() => setLang('de'));

describe('touch controls: settings texts (#344)', () => {
  it.each([
    ['de', 'Feste Steuerung', 'Steuerung ausblenden', 'An'],
    ['en', 'Fixed controls', 'Auto-hide controls', 'On'],
  ] as const)('%s', (lang, fixed, hide, on) => {
    setLang(lang);
    expect(t('screens.settings.touchFixed')).toBe(fixed);
    expect(t('screens.settings.touchAutoHide')).toBe(hide);
    expect(t('screens.common.on')).toBe(on);
  });
});

describe('shop, wardrobe and game-over texts follow the language', () => {
  it('names the sunglasses category Brille/Glasses', () => {
    expect(t('screens.inv.cat.eyes')).toBe('Augen');
    expect(t('screens.inv.cat.eye-line')).toBe('Brille');
    setLang('en');
    expect(t('screens.inv.cat.eyes')).toBe('Eyes');
    expect(t('screens.inv.cat.eye-line')).toBe('Glasses');
  });
  it('itemLabel: part and variant in both languages', () => {
    expect(itemLabel('cap:rot')).toBe('Kappe (Rot)');
    setLang('en');
    expect(itemLabel('cap:rot')).toBe('Cap (Red)');
    expect(itemLabel('plain')).toBe('Baldie');
  });
  it('itemLabel: an unknown part shows its ID instead of a key', () => {
    setLang('en');
    expect(itemLabel('zzz:qq')).toBe('zzz (qq)');
  });
  it('every catalog item has a part and variant name in both languages', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      for (const i of ITEMS) {
        const [part, variant] = i.id.split(':');
        if (part === 'bumps') continue;   // free head shape: named screens.part.bumps in the wardrobe, never in the shop
        expect(t(`screens.item.${part}` as TextKey), `${lang} ${part}`).not.toBe(`screens.item.${part}`);
        if (variant) expect(t(`screens.variant.${variant}` as TextKey), `${lang} ${variant}`).not.toBe(`screens.variant.${variant}`);
      }
    }
  });
  it('shopButton and game-over buttons', () => {
    setLang('en');
    expect(shopButton({ kind: 'short', missing: 60 })).toEqual({ label: '60 more gold', disabled: true });
    expect(shopButton({ kind: 'buyable' }).label).toBe('Buy');
    expect(gameOverButtons('tournament').map(b => b.label)).toEqual(['To the bracket']);
    expect(gameOverButtons('bot').map(b => b.label)).toEqual(['New round', 'Exit']);
  });
  it('device chips follow the language', () => {
    const ctx = { hasFine: true, hasCoarse: false, hasTilt: false };
    expect(profileDeviceOptions(ctx)[0].label).toBe('Maus');
    setLang('en');
    expect(profileDeviceOptions(ctx)[0].label).toBe('Mouse');
  });
  it('secret achievement: the subtitle is built in the active language on unlock', () => {
    const st = newProfileStats();
    setLang('en');
    const { unlocks } = mutateWithUnlocks({ stats: () => st, owned: () => ({ wardrobe: 0, sets: 0 }), name: 'Ann', withName: true }, stats => { stats.secret.owl = 1; });
    expect(unlocks.find(u => u.id === 'owl')!.sub).toBe('Ann · Secret achievement unlocked');
  });
});

// Device labels remain text; canonical drawings are separate chip metadata.
describe('device drawings (#1107)', () => {
  it.each(['de', 'en'] as const)('%s keeps supplied emoji out of device controls', lang => {
    setLang(lang);
    const options = profileDeviceOptions({ hasFine: true, hasCoarse: true, hasTilt: true });
    expect(options.map(o => (o as { icon?: { id: string } }).icon?.id)).toEqual([
      'device:mouse', 'device:keyboard', 'device:keyboard', 'device:gamepad', 'device:touch', 'device:tilt',
    ]);
    for (const option of options) expect(option.label).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
