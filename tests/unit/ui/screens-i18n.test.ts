import { afterEach, describe, expect, it } from 'vitest';
import { setLang, t } from '../../../src/i18n';
import type { TextKey } from '../../../src/i18n';
import { ITEMS } from '../../../src/data/items';
import { itemLabel, shopButton } from '../../../src/ui/screens/shop';
import { gameOverButtons } from '../../../src/ui/screens/game-over';
import { profileDeviceOptions } from '../../../src/ui/components/device-options';
import { unlocksBetween } from '../../../src/profile/achievements';
import { newProfileStats } from '../../../src/profile/model';

afterEach(() => setLang('de'));

describe('Touch-Steuerung: Einstellungstexte (#344)', () => {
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

describe('Shop-, Umkleide- und Spielende-Texte folgen der Sprache', () => {
  it('names the sunglasses category Brille/Glasses', () => {
    expect(t('screens.inv.cat.eyes')).toBe('Augen');
    expect(t('screens.inv.cat.eye-line')).toBe('Brille');
    setLang('en');
    expect(t('screens.inv.cat.eyes')).toBe('Eyes');
    expect(t('screens.inv.cat.eye-line')).toBe('Glasses');
  });
  it('itemLabel: Teil und Variante in beiden Sprachen', () => {
    expect(itemLabel('cap:rot')).toBe('Kappe (Rot)');
    setLang('en');
    expect(itemLabel('cap:rot')).toBe('Cap (Red)');
    expect(itemLabel('plain')).toBe('Baldie');
  });
  it('itemLabel: unbekanntes Teil zeigt seine ID statt eines Schlüssels', () => {
    setLang('en');
    expect(itemLabel('zzz:qq')).toBe('zzz (qq)');
  });
  it('jedes Item des Katalogs hat Teil- und Variantenname in beiden Sprachen', () => {
    for (const lang of ['de', 'en'] as const) {
      setLang(lang);
      for (const i of ITEMS) {
        const [part, variant] = i.id.split(':');
        if (part === 'bumps') continue;   // freie Kopfform: heißt in der Umkleide screens.part.bumps, nie im Shop
        expect(t(`screens.item.${part}` as TextKey), `${lang} ${part}`).not.toBe(`screens.item.${part}`);
        if (variant) expect(t(`screens.variant.${variant}` as TextKey), `${lang} ${variant}`).not.toBe(`screens.variant.${variant}`);
      }
    }
  });
  it('shopButton und Spielende-Buttons', () => {
    setLang('en');
    expect(shopButton({ kind: 'short', missing: 60 })).toEqual({ label: '60 more gold', disabled: true });
    expect(shopButton({ kind: 'buyable' }).label).toBe('Buy');
    expect(gameOverButtons('tournament').map(b => b.label)).toEqual(['To the bracket']);
    expect(gameOverButtons('bot').map(b => b.label)).toEqual(['New round', 'Exit']);
  });
  it('Geräte-Chips folgen der Sprache', () => {
    const ctx = { hasFine: true, hasCoarse: false, hasTilt: false };
    expect(profileDeviceOptions(ctx)[0].label).toBe('Maus');
    setLang('en');
    expect(profileDeviceOptions(ctx)[0].label).toBe('Mouse');
  });
  it('geheimer Erfolg: Untertitel wird beim Freischalten in der aktiven Sprache gebaut', () => {
    const st = newProfileStats(), before = { owl: 0 } as Record<string, number>;
    st.secret = { owl: 1 };
    setLang('en');
    expect(unlocksBetween(before, st, 'Ann', true).find(u => u.id === 'owl')!.sub).toBe('Ann · Secret achievement unlocked');
  });
});

// Device labels remain text; canonical drawings are separate chip metadata.
describe('device drawings and reaction wording (#1107)', () => {
  it.each(['de', 'en'] as const)('%s keeps supplied emoji out of device controls', lang => {
    setLang(lang);
    const options = profileDeviceOptions({ hasFine: true, hasCoarse: true, hasTilt: true });
    expect(options.map(o => (o as { icon?: { id: string } }).icon?.id)).toEqual([
      'device:mouse', 'device:keyboard', 'device:keyboard', 'device:gamepad', 'device:touch', 'device:tilt',
    ]);
    for (const option of options) expect(option.label).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(t('screens.settings.reactions.touch')).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(t('screens.settings.reactions.touch')).toContain(lang === 'de' ? 'Reaktionen' : 'Reactions');
  });
});
