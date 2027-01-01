import { CUSTOM_DEFAULT, CUSTOM_FIELDS, CUSTOM_KEYS, type CustomRules } from './custom-rules';

export interface ChallengeRules { custom: CustomRules; turbo: boolean; setsMode: 1 | 3 | 5 }

const SETS = [1, 3, 5] as const;
// Version 1 fixes the table order and one ASCII digit per choice. Extend with a new version, never truncate indices.
const supported = (): boolean => CUSTOM_KEYS.length === 17 && CUSTOM_KEYS.every(k => CUSTOM_FIELDS[k].choices.length > 0 && CUSTOM_FIELDS[k].choices.length <= 36);
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Validate every choice, then encode it in a compact presence payload. Default scenery retains the original 19-byte encoding. Extra caller metadata is ignored. */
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
  return code.endsWith('00') ? code.slice(0, -2) : '2' + code.slice(1);
}

/** Version 1 has 15 choices. Version 2 appends arena and time of day. */
export function decodeChallengeRules(value: unknown): ChallengeRules | null {
  if (!supported() || typeof value !== 'string' || !/^(?:1[01][012][01][0-9a-z]{15}|2[01][012][01][0-9a-z]{17})$/.test(value)) return null;
  if (value[0] === '2' && value.endsWith('00')) return null;
  const custom: Record<string, unknown> = { ...CUSTOM_DEFAULT, on: value[3] === '1' };
  for (let i = 0; i < value.length - 4; i++) {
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

/** Two against two (#3248): the host's line-up and bot level. The places of host and guest, 0 to 3; the other two are bots. */
export interface TeamChallenge { seats: readonly [number, number]; level: number }

/** Version 3: one digit each for the host's place, the guest's place and the bot level. Team matches have one set of rules, so nothing else goes along. */
export function encodeTeamChallenge({ seats, level }: TeamChallenge): string | null {
  const code = `3${seats[0]}${seats[1]}${level}`;
  return decodeTeamChallenge(code) ? code : null;
}

export function decodeTeamChallenge(value: unknown): TeamChallenge | null {
  if (typeof value !== 'string' || !/^3[0-3][0-3][012]$/.test(value) || value[1] === value[2]) return null;
  return { seats: [Number(value[1]), Number(value[2])], level: Number(value[3]) };
}

/** What a challenge between two friends may carry: versions 1 to 3. Tournaments take versions 1 and 2 only (`isChallengeRulesCode`). */
export const isChallengeSendCode = (value: unknown): value is string => isChallengeRulesCode(value) || decodeTeamChallenge(value) !== null;
