/**
 * Translation context (tool and test code only, never in the game bundle): one file per namespace, carrying the same
 * keys as `lang/de/<name>.ts`. The value tells a translator in one sentence: where the text appears,
 * which control it is, what it does and how long it may be at most.
 * `satisfies Record<keyof typeof deX, string>` makes the typecheck report missing and extra keys;
 * families with the same role (countries, colours, achievement tiers) use `family` and are checked by the unit test.
 */

/** Like `family` for all keys with a prefix, but typed: `satisfies Record<keyof typeof deX, string>` sees the keys. */
export function prefixed<T extends object, P extends string>(src: T, prefix: P, text: string): Record<Extract<keyof T, `${P}${string}`>, string> {
  return family(src, k => k.startsWith(prefix), text) as Record<Extract<keyof T, `${P}${string}`>, string>;
}

/** One context text for all keys of a family (countries, colours, achievement tiers) that share a role. */
export function family(src: object, match: (key: string) => boolean, text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(src)) if (match(k)) out[k] = text;
  return out;
}
