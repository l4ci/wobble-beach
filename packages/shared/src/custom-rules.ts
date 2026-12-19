/**
 * The Custom-mode rule fields (#1948): each field's allowed values and default, once for the client, the wire contract and the
 * server. A new field is one row here; the handshake, the ticket route, the shape checks and the defaults read it from this table.
 * `on` is not a row: it is the switch, any boolean, default off.
 */

/** Sentinel of the touch limit: this many touches count as unlimited. */
export const TOUCHES_UNLIMITED = 99;

/** `late`: a field added with #1691 to #1698. Rules recorded before it (replays, tickets, old clients) lack it; it plays as the default. */
const field = <const C extends readonly (number | boolean)[], const D extends C[number]>(choices: C, def: D, late = false) => ({ choices, def, late });

export const CUSTOM_FIELDS = {
  speed: field([0.75, 1, 1.25, 1.5], 1),
  sets: field([1, 3, 5], 1),
  points: field([5, 10, 15, 21, 25], 15),
  deuce: field([true, false], true),
  gravity: field([1, 0.7, 1.4], 1),
  ball: field([1, 1.6, 0.7], 1),
  touches: field([1, 2, 3, TOUCHES_UNLIMITED], 3),
  /** Factors on the net height (#1691), the speed the ball keeps at a contact (#1692) and the wobble size (#1693). */
  net: field([1, 0.7, 1.3], 1, true),
  bounce: field([1, 0.8, 1.2], 1, true),
  blob: field([1, 0.75, 1.35], 1, true),
  /** One point decides a set (#1694); seconds of play per set, 0 = no limit (#1695); the leader runs slower (#1696). */
  golden: field([false, true], false, true),
  time: field([0, 60, 90, 120], 0, true),
  catchup: field([false, true], false, true),
  /** Each touch of a rally speeds the ball up (#1697); factor on the take-off speed of a jump (#1698). */
  speedup: field([false, true], false, true),
  jump: field([1, 0.75, 1.25], 1, true),
  // Append-only indices into ARENAS (9 = choose once per match) and DAYTIMES (0 = automatic).
  arena: field([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 0, true),
  daytime: field([0, 1, 2, 3, 4, 5, 6], 0, true),
};

export type CustomField = keyof typeof CUSTOM_FIELDS;
type Widen<T> = T extends boolean ? boolean : number;
/** A Custom-mode rule set: the switch plus one value per field. */
export type CustomRules = { on: boolean } & { [K in CustomField]: Widen<(typeof CUSTOM_FIELDS)[K]['def']> };

/** The fields in table order. */
export const CUSTOM_KEYS = Object.keys(CUSTOM_FIELDS) as CustomField[];

const fromTable = <T>(pick: (k: CustomField) => unknown): T => Object.fromEntries(CUSTOM_KEYS.map(k => [k, pick(k)])) as T;

/** Allowed values per field (the UI only adds labels). */
export const CUSTOM_CHOICES: { readonly [K in CustomField]: (typeof CUSTOM_FIELDS)[K]['choices'] } = fromTable(k => CUSTOM_FIELDS[k].choices);

/** Each field's default, typed as its literal value (the weekly events narrow their rules to these). */
export const CUSTOM_FIELD_DEFAULTS: { readonly [K in CustomField]: (typeof CUSTOM_FIELDS)[K]['def'] } = fromTable(k => CUSTOM_FIELDS[k].def);

/** The default rule set: Custom off, every field its default. */
export const CUSTOM_DEFAULT: CustomRules = { on: false, ...CUSTOM_FIELD_DEFAULTS };

/** True when `v` is one of the allowed values of field `k` (`includes`: -0 counts as 0). */
export const isCustomChoice = (k: CustomField, v: unknown): boolean => (CUSTOM_FIELDS[k].choices as readonly unknown[]).includes(v);

/**
 * Choices an earlier release offered and a later one replaced (#2492: the Moon gravity 0.55 became 0.7), as `[old, current]`.
 * Data written by that release can still hold the old value. A reader of stored data maps it with `readCustomChoice`; the
 * server accepts it from a released client as it is, because that client simulated the old value.
 */
const RETIRED_CHOICES: { readonly [K in CustomField]?: readonly (readonly [number, number])[] } = { gravity: [[0.55, 0.7]] };

const retiredEntry = (k: CustomField, v: unknown) => RETIRED_CHOICES[k]?.find(([old]) => Object.is(old, v));

/** True when `v` is a retired choice of field `k`. */
export const isRetiredCustomChoice = (k: CustomField, v: unknown): boolean => retiredEntry(k, v) !== undefined;

/** The current choice that replaced `v` when it is a retired one of field `k`, else `v` itself. For stored data, never for the wire. */
export const readCustomChoice = (k: CustomField, v: unknown): unknown => retiredEntry(k, v)?.[1] ?? v;

/**
 * The custom rules in `c` when `on` is a boolean and every field holds one of its allowed values, else null. Copies only the
 * known fields (unknown keys are dropped). `fillLate`: a late field that is absent reads as its default (a server ticket from a
 * client before #1691 to #1698); without it an absent field refuses (the online handshake, where both builds are current).
 * `keepRetired`: a retired choice passes as it is (the server's ticket for a released client, which played that value).
 */
export function pickCustomRules(c: Readonly<Record<string, unknown>>, fillLate: boolean, keepRetired = false): CustomRules | null {
  if (typeof c.on !== 'boolean') return null;
  const out: Record<string, unknown> = { on: c.on };
  for (const k of CUSTOM_KEYS) {
    const v = c[k] === undefined && fillLate && CUSTOM_FIELDS[k].late ? CUSTOM_FIELDS[k].def : c[k];
    if (!isCustomChoice(k, v) && !(keepRetired && isRetiredCustomChoice(k, v))) return null;
    out[k] = v;
  }
  return out as CustomRules;
}

/**
 * Shape check only, no allowed-value check: `on` and every boolean field a boolean, every number field a number `num` accepts;
 * a late field may be absent.
 */
export function isCustomShape(c: unknown, num: (v: number, k: CustomField) => boolean): boolean {
  if (c === null || typeof c !== 'object' || Array.isArray(c)) return false;
  const r = c as Record<string, unknown>;
  return typeof r.on === 'boolean' && CUSTOM_KEYS.every(k => {
    const v = r[k], def = CUSTOM_FIELDS[k].def;
    if (v === undefined) return CUSTOM_FIELDS[k].late;
    return typeof def === 'boolean' ? typeof v === 'boolean' : typeof v === 'number' && num(v, k);
  });
}
