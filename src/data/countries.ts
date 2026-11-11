import { t, type TextKey } from '../i18n';
import { deCountries } from '../i18n/lang/de/countries';
import { enCountries } from '../i18n/lang/en/countries';

/** Länderliste in Anzeigereihenfolge: Code (gespeichert, sprachunabhängig) und Flagge. Der Name steht im Wörterbuch (`country.<Code>`). */
export const COUNTRY_FLAGS: readonly (readonly [code: string, flag: string])[] = [['DE', '🇩🇪'], ['AT', '🇦🇹'], ['CH', '🇨🇭'], ['NL', '🇳🇱'], ['BE', '🇧🇪'], ['FR', '🇫🇷'], ['IT', '🇮🇹'], ['ES', '🇪🇸'], ['PT', '🇵🇹'], ['GB', '🇬🇧'], ['IE', '🇮🇪'], ['DK', '🇩🇰'], ['SE', '🇸🇪'], ['NO', '🇳🇴'], ['FI', '🇫🇮'], ['PL', '🇵🇱'], ['CZ', '🇨🇿'], ['HU', '🇭🇺'], ['GR', '🇬🇷'], ['TR', '🇹🇷'], ['UA', '🇺🇦'], ['US', '🇺🇸'], ['CA', '🇨🇦'], ['MX', '🇲🇽'], ['BR', '🇧🇷'], ['AR', '🇦🇷'], ['JP', '🇯🇵'], ['KR', '🇰🇷'], ['CN', '🇨🇳'], ['IN', '🇮🇳'], ['AU', '🇦🇺'], ['NZ', '🇳🇿'], ['ZA', '🇿🇦'], ['XX', '🏳️']];

const FLAG_OF = new Map(COUNTRY_FLAGS);
const nameKey = (code: string) => `country.${code}` as TextKey;

const isCountryCode = (v: unknown): boolean => typeof v === 'string' && FLAG_OF.has(v);
export const countryFlag = (code: string): string => FLAG_OF.get(code) ?? '🏳️';
/** Name in der aktiven Sprache. */
export const countryName = (code: string): string => t(nameKey(code));
/** Auswahlliste `[code, "🇩🇪 Deutschland"]` in der aktiven Sprache; bei jedem Aufruf neu, nie zwischenspeichern. */
export const countries = (): (readonly [code: string, label: string])[] => COUNTRY_FLAGS.map(([c, f]) => [c, `${f} ${countryName(c)}`] as const);

const norm = (s: string) => s.normalize('NFC').toLowerCase().trim();
const BY_NAME = new Map<string, string>();
for (const [c] of COUNTRY_FLAGS) for (const tbl of [deCountries, enCountries] as Record<string, unknown>[]) { const n = tbl[`country.${c}`]; if (typeof n === 'string') BY_NAME.set(norm(n), c); }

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
/** Nur Flagge ohne Namen ("🇩🇪"): Code über die Flagge finden. */
function codeOfFlag(s: string): string | undefined {
  const flag = s.split(/\s/)[0];
  for (const [c, f] of COUNTRY_FLAGS) if (f === flag) return c;
  return undefined;
}
