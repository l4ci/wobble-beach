import { CUSTOM_DEFAULT, CUSTOM_FIELDS, CUSTOM_KEYS, type CustomRules } from './custom-rules';

export interface ChallengeRules { custom: CustomRules; turbo: boolean; setsMode: 1 | 3 | 5 }

const SETS = [1, 3, 5] as const;
// Version 1 fixes the table order and one ASCII digit per choice. Extend with a new version, never truncate indices.
const supported = (): boolean => CUSTOM_KEYS.length === 15 && CUSTOM_KEYS.every(k => CUSTOM_FIELDS[k].choices.length > 0 && CUSTOM_FIELDS[k].choices.length <= 36);
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Validate every choice, then encode it in a constant 19-byte presence payload. Extra caller metadata is ignored. */
export function encodeChallengeRules(value: unknown): string | null {
  if (!supported() || !record(value) || typeof value.turbo !== 'boolean' || !record(value.custom) || typeof value.custom.on !== 'boolean') return null;
  const custom = value.custom;
  const sets = SETS.findIndex(v => Object.is(v, value.setsMode));
  if (sets < 0) return null;
  let code = `1${value.turbo ? 1 : 0}${sets}${value.custom.on ? 1 : 0}`;
  for (const k of CUSTOM_KEYS) {
    const index = (CUSTOM_FIELDS[k].choices as readonly unknown[]).findIndex(v => Object.is(v, custom[k]));
    if (index < 0) return null;
    code += index.toString(36);
  }
  return code;
}

/** Untrusted codes must be exactly version 1 plus the canonical single-character choice indices. */
export function decodeChallengeRules(value: unknown): ChallengeRules | null {
  if (!supported() || typeof value !== 'string' || value.length !== 19 || !/^1[01][012][01][0-9a-z]{15}$/.test(value)) return null;
  const custom: Record<string, unknown> = { on: value[3] === '1' };
  for (let i = 0; i < CUSTOM_KEYS.length; i++) {
    const k = CUSTOM_KEYS[i]!;
    const choice = CUSTOM_FIELDS[k].choices[parseInt(value[i + 4]!, 36)];
    if (choice === undefined) return null;
    custom[k] = choice;
  }
  return { custom: custom as CustomRules, turbo: value[1] === '1', setsMode: SETS[Number(value[2])]! };
}

export const isChallengeRulesCode = (value: unknown): value is string => decodeChallengeRules(value) !== null;

/** The legacy Standard selection has no rules field, so T1 clients can still exchange it during rollout. */
export const isStandardChallengeRulesCode = (value: unknown): boolean => typeof value === 'string'
  && value === encodeChallengeRules({ custom: CUSTOM_DEFAULT, turbo: false, setsMode: 1 });
