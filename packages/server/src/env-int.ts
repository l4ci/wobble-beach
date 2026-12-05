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
