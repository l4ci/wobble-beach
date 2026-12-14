/** Decimal-only integer settings; empty values keep the caller's default. Errors never echo the value. */
export function envInt(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  { min, max, fallback }: { min: number; max: number; fallback: number },
): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isInteger(n) || n < min || n > max) {
    const range = max === Infinity ? `>= ${min}` : `in ${min}..${max}`;
    throw new Error(`${name} must be an integer ${range}`);
  }
  return n;
}

/** One `envInt` per key of `defaults`, read from that key's env name in `names`, in `names` order, with that key's range. */
export function envInts<K extends string>(
  env: Readonly<Record<string, string | undefined>>,
  names: Readonly<Record<K, string>>,
  defaults: Readonly<Record<K, number>>,
  range: (key: K) => { min: number; max: number },
): Record<K, number> {
  const out = { ...defaults } as Record<K, number>;
  for (const key of Object.keys(names) as K[]) out[key] = envInt(env, names[key], { ...range(key), fallback: defaults[key] });
  return out;
}
