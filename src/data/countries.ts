import { t, type TextKey } from '../i18n';
import { deCountries } from '../i18n/lang/de/countries';
import { enCountries } from '../i18n/lang/en/countries';

/** Länderliste in Anzeigereihenfolge: Code (gespeichert, sprachunabhängig). Der Name steht im Wörterbuch (`country.<Code>`), die Flagge ist eine Zeichnung (`flag:<Code>`). `XX` ist die neutrale Flagge. */
export const COUNTRY_CODES = ['DE', 'AT', 'CH', 'NL', 'BE', 'FR', 'IT', 'ES', 'PT', 'GB', 'IE', 'DK', 'SE', 'NO', 'FI', 'PL', 'CZ', 'HU', 'GR', 'TR', 'UA', 'US', 'CA', 'MX', 'BR', 'AR', 'JP', 'KR', 'CN', 'IN', 'AU', 'NZ', 'ZA', 'XX'] as const;
export type CountryCode = typeof COUNTRY_CODES[number];

/** Nur zum Lesen alter Spielstände: dort steht die Flagge als Emoji, allein oder vor dem Namen. Nie anzeigen. */
const LEGACY_FLAG_EMOJI: Readonly<Record<CountryCode, string>> = { DE: '🇩🇪', AT: '🇦🇹', CH: '🇨🇭', NL: '🇳🇱', BE: '🇧🇪', FR: '🇫🇷', IT: '🇮🇹', ES: '🇪🇸', PT: '🇵🇹', GB: '🇬🇧', IE: '🇮🇪', DK: '🇩🇰', SE: '🇸🇪', NO: '🇳🇴', FI: '🇫🇮', PL: '🇵🇱', CZ: '🇨🇿', HU: '🇭🇺', GR: '🇬🇷', TR: '🇹🇷', UA: '🇺🇦', US: '🇺🇸', CA: '🇨🇦', MX: '🇲🇽', BR: '🇧🇷', AR: '🇦🇷', JP: '🇯🇵', KR: '🇰🇷', CN: '🇨🇳', IN: '🇮🇳', AU: '🇦🇺', NZ: '🇳🇿', ZA: '🇿🇦', XX: '🏳️' };

const CODES: ReadonlySet<string> = new Set(COUNTRY_CODES);
const nameKey = (code: string) => `country.${code}` as TextKey;

const isCountryCode = (v: unknown): v is CountryCode => typeof v === 'string' && CODES.has(v);
/** Code der zu zeichnenden Flagge; Unbekanntes bekommt die neutrale Flagge. */
export const flagCode = (code: string): CountryCode => isCountryCode(code) ? code : 'XX';
/** Name in der aktiven Sprache. */
export const countryName = (code: string): string => t(nameKey(code));
/** Auswahlliste `[code, "Deutschland"]` in der aktiven Sprache (native Optionen; die Flagge zeigt die Vorschau daneben); bei jedem Aufruf neu, nie zwischenspeichern. */
export const countries = (): (readonly [code: CountryCode, label: string])[] => COUNTRY_CODES.map(c => [c, countryName(c)] as const);

const norm = (s: string) => s.normalize('NFC').toLowerCase().trim();
const BY_NAME = new Map<string, string>();
for (const c of COUNTRY_CODES) for (const tbl of [deCountries, enCountries] as Record<string, unknown>[]) { const n = tbl[`country.${c}`]; if (typeof n === 'string') BY_NAME.set(norm(n), c); }

/**
 * Normalisiert einen gespeicherten Länderwert zum Code: Code bleibt, alte Anzeigenamen (deutsch oder englisch, mit oder
 * ohne Flaggen-Emoji) werden auf den Code abgebildet. Alles andere → `fallback`.
 */
export function countryCode(raw: unknown, fallback = 'DE'): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  if (isCountryCode(s)) return s;
  if (isCountryCode(s.toUpperCase()) && s.length === 2) return s.toUpperCase();
  const flagLess = s.replace(/^[^\p{L}\p{N}]+/u, '');
  return BY_NAME.get(norm(flagLess)) ?? codeOfFlag(s) ?? fallback;
}
/** Nur Flagge ohne Namen (das Flaggen-Emoji eines alten Spielstands): Code über LEGACY_FLAG_EMOJI finden. */
function codeOfFlag(s: string): string | undefined {
  const flag = s.split(/\s/)[0];
  return COUNTRY_CODES.find(c => LEGACY_FLAG_EMOJI[c] === flag);
}
