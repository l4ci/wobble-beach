import { getLang, t, type TextKey } from '../i18n';
import { deCountries } from '../i18n/lang/de/countries';
import { enCountries } from '../i18n/lang/en/countries';

/** Country list in display order: code (stored, language-independent). The name lives in the dictionary (`country.<Code>`), the flag is a drawing (`flag:<Code>`). `XX` is the neutral flag. */
export const COUNTRY_CODES = ['DE', 'AT', 'CH', 'NL', 'BE', 'FR', 'IT', 'ES', 'PT', 'GB', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'HU', 'GR', 'TR', 'UA', 'US', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AU', 'NZ', 'ZA', 'XX'] as const;
export type CountryCode = typeof COUNTRY_CODES[number];

/** Only for reading old saves: there the flag is an emoji, alone or before the name. Never show it. */
const LEGACY_FLAG_EMOJI: Readonly<Record<CountryCode, string>> = { DE: '🇩🇪', AT: '🇦🇹', CH: '🇨🇭', NL: '🇳🇱', BE: '🇧🇪', FR: '🇫🇷', IT: '🇮🇹', ES: '🇪🇸', PT: '🇵🇹', GB: '🇬🇧', IE: '🇮🇪', DK: '🇩🇰', SE: '🇸🇪', NO: '🇳🇴', FI: '🇫🇮', PL: '🇵🇱', CZ: '🇨🇿', HU: '🇭🇺', GR: '🇬🇷', TR: '🇹🇷', UA: '🇺🇦', US: '🇺🇸', CA: '🇨🇦', MX: '🇲🇽', BR: '🇧🇷', AR: '🇦🇷', JP: '🇯🇵', KR: '🇰🇷', CN: '🇨🇳', IN: '🇮🇳', AU: '🇦🇺', NZ: '🇳🇿', ZA: '🇿🇦', XX: '🏳️' };

const CODES: ReadonlySet<string> = new Set(COUNTRY_CODES);
const nameKey = (code: string) => `country.${code}` as TextKey;

const isCountryCode = (v: unknown): v is CountryCode => typeof v === 'string' && CODES.has(v);
/** Code of the flag to draw; anything unknown gets the neutral flag. */
export const flagCode = (code: string): CountryCode => isCountryCode(code) ? code : 'XX';
/** Name in the active language. */
export const countryName = (code: string): string => t(nameKey(code));
/**
 * Option list `[code, "Deutschland"]` in the active language (native options; the preview beside it shows the flag); built
 * fresh on every call, never cache it. "No country" (`XX`) comes first, the rest by name in the active language (#2161).
 */
export function countries(): (readonly [code: CountryCode, label: string])[] {
  const byName = new Intl.Collator(getLang()).compare;
  const named = COUNTRY_CODES.filter(c => c !== 'XX').map(c => [c, countryName(c)] as const).sort((a, b) => byName(a[1], b[1]));
  return [['XX', countryName('XX')] as const, ...named];
}

/**
 * Default country of a new profile (#2161): the region of the first browser locale tag that names one (`de-AT` → `AT`), when
 * the list has it; otherwise no country (`XX`). A tag without a region (`de`) gives no guess from its language.
 */
export function countryFromLocales(tags: readonly string[]): CountryCode {
  for (const tag of tags) {
    let region: string | undefined;
    try { region = new Intl.Locale(tag).region; } catch { continue; }
    if (region) return isCountryCode(region) && region !== 'XX' ? region : 'XX';
  }
  return 'XX';
}

const norm = (s: string) => s.normalize('NFC').toLowerCase().trim();
const BY_NAME = new Map<string, string>();
for (const c of COUNTRY_CODES) for (const tbl of [deCountries, enCountries] as Record<string, unknown>[]) { const n = tbl[`country.${c}`]; if (typeof n === 'string') BY_NAME.set(norm(n), c); }

/**
 * Normalises a stored country value to its code: a code stays, old display names (German or English, with or
 * without flag emoji) map to the code. Anything else → `fallback`.
 */
export function countryCode(raw: unknown, fallback = 'DE'): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (isCountryCode(s)) return s;
  if (isCountryCode(s.toUpperCase()) && s.length === 2) return s.toUpperCase();
  const flagLess = s.replace(/^[^\p{L}\p{N}]+/u, '');
  return BY_NAME.get(norm(flagLess)) ?? codeOfFlag(s) ?? fallback;
}
/** Flag only, no name (the flag emoji of an old save): find the code via LEGACY_FLAG_EMOJI. */
function codeOfFlag(s: string): string | undefined {
  const flag = s.split(/\s/)[0];
  return COUNTRY_CODES.find(c => LEGACY_FLAG_EMOJI[c] === flag);
}
