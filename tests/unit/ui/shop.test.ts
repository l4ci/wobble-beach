import { setLang, t } from '../../../src/i18n';
import { describe, expect, it } from 'vitest';
import { shopButton } from '../../../src/ui/item-foot';
import { itemLabel } from '../../../src/ui/item-label';

describe('shopButton', () => {
  it('buyable: active "Kaufen"', () => {
    expect(shopButton({ kind: 'buyable' })).toEqual({ label: 'Kaufen', disabled: false });
  });
  it('short: disabled with the missing gold', () => {
    expect(shopButton({ kind: 'short', missing: 60 })).toEqual({ label: 'Noch 60 Gold', disabled: true });
  });
  it('owned: disabled "Besitzt du"', () => {
    expect(shopButton({ kind: 'owned' })).toEqual({ label: 'Im Besitz', disabled: true });
  });
});

describe('itemLabel', () => {
  it('names base and variant items', () => {
    expect(itemLabel('cap')).toBe('Kappe');
    expect(itemLabel('cap:rot')).toBe('Kappe (Rot)');
    expect(itemLabel('plain')).toBe('Glatzkopf');
  });
});

it('names spiky in both shop languages', () => {
  expect(itemLabel('spiky')).toBe('Stachelig');
  setLang('en');
  try { expect(itemLabel('spiky')).toBe('Spiky'); } finally { setLang('de'); }
});


it('names ball cosmetics using their translated renderer names', () => {
  for (const lang of ['de', 'en'] as const) {
    setLang(lang);
    expect(itemLabel('ball:white')).toBe(t('ball.white'));
    expect(itemLabel('ball:logo')).toBe(t('ball.logo'));
  }
  setLang('de');
});

it('labels the seasonal purchase restriction in German and English', () => {
  try {
    setLang('de');
    expect(shopButton({ kind: 'season', season: 'winter' })).toEqual({ label: 'Nur im Winter', disabled: true });
    setLang('en');
    expect(shopButton({ kind: 'season', season: 'winter' })).toEqual({ label: 'Winter only', disabled: true });
  } finally { setLang('de'); }
});
