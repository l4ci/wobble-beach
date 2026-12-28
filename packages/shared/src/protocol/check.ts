/**
 * Hand-written structural checks for untrusted wire data: a `Check<T>` is a type guard, the combinators build bigger ones. Nothing is
 * copied. `obj` allows extra keys (replies, so an older client reads a newer server); `exact` refuses them (request bodies, #2475).
 * `@__NO_SIDE_EFFECTS__` lets the client's build drop the checks it does not use, such as those of messages only the server reads.
 */
export type Check<T> = (v: unknown) => v is T;

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export const bool: Check<boolean> = (v): v is boolean => typeof v === 'boolean';
/* @__NO_SIDE_EFFECTS__ */ export const int = (min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): Check<number> =>
  (v): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
/** A finite number: NaN and the infinities never pass. */
/* @__NO_SIDE_EFFECTS__ */ export const num = (min = -Infinity, max = Infinity): Check<number> =>
  (v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
/* @__NO_SIDE_EFFECTS__ */ export const str = (min = 0, max = Infinity): Check<string> =>
  (v): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
/** A string that matches `re` (anchor it). */
/* @__NO_SIDE_EFFECTS__ */ export const pattern = (re: RegExp): Check<string> => (v): v is string => typeof v === 'string' && re.test(v);
/** A wire id: 1 to 64 letters, digits, `_` or `-` (profile ids, request ids). */
export const wireId: Check<string> = pattern(/^[A-Za-z0-9_-]{1,64}$/);
/* @__NO_SIDE_EFFECTS__ */ export const lit = <T extends string | number | boolean>(...vals: readonly T[]): Check<T> => (v): v is T => vals.includes(v as T);
/* @__NO_SIDE_EFFECTS__ */ export const nullable = <T>(c: Check<T>): Check<T | null> => (v): v is T | null => v === null || c(v);
/* @__NO_SIDE_EFFECTS__ */ export const opt = <T>(c: Check<T>): Check<T | undefined> => (v): v is T | undefined => v === undefined || c(v);
/* @__NO_SIDE_EFFECTS__ */ export const list = <T>(c: Check<T>, max = Infinity): Check<T[]> => (v): v is T[] => Array.isArray(v) && v.length <= max && v.every(c);
/* @__NO_SIDE_EFFECTS__ */ export const pair = <T>(c: Check<T>): Check<[T, T]> => (v): v is [T, T] => Array.isArray(v) && v.length === 2 && c(v[0]) && c(v[1]);
/** An object whose every listed key passes its check; a missing key reads as `undefined`, so `opt` makes it optional. */
/* @__NO_SIDE_EFFECTS__ */ export const obj = <T extends object>(shape: { [K in keyof T]-?: Check<T[K]> }): Check<T> =>
  (v): v is T => isObj(v) && (Object.keys(shape) as (keyof T & string)[]).every(k => shape[k](v[k]));
/**
 * `obj` that also refuses every key the shape does not list: the check of a request body. The server then never ignores a field
 * a client sends, so a new optional field needs the server first (#2475).
 */
/* @__NO_SIDE_EFFECTS__ */
export function exact<T extends object>(shape: { [K in keyof T]-?: Check<T[K]> }): Check<T> {
  const fields = obj<T>(shape);
  const known = new Set(Object.keys(shape));
  return (v): v is T => fields(v) && Object.keys(v).every(k => known.has(k));
};
/** Only that it is an object: for payloads whose deeper checks belong to a later step with its own answer (the handshake's `reject`). */
/* @__NO_SIDE_EFFECTS__ */ export const loose = <T extends object>(): Check<T> => (v): v is T => isObj(v);
/** Accepts anything: the field is validated by a later step that has its own answer. */
/* @__NO_SIDE_EFFECTS__ */ export const unchecked = <T>(): Check<T> => (_v): _v is T => true;

/** One check per variant of a union that is told apart by `key`. A variant without an entry does not compile. */
/* @__NO_SIDE_EFFECTS__ */ export const tagged = <T extends Record<K, string>, K extends string>(
  key: K, table: { [V in T[K]]: Check<Extract<T, Record<K, V>>> },
): Check<T> => (v): v is T => isObj(v) && typeof v[key] === 'string' && Object.hasOwn(table, v[key]) && (table[v[key] as T[K]] as Check<unknown>)(v);
/** The fields of one variant: the tag is checked by `tagged`, so the shape leaves it out. */
export const variant = <T extends { t: string }>(shape: { [K in Exclude<keyof T, 't'>]-?: Check<T[K]> }): Check<T> =>
  obj<T>(shape as { [K in keyof T]-?: Check<T[K]> });
