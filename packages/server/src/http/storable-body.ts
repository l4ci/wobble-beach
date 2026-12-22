import type { FastifyInstance } from 'fastify';

/** Half of a surrogate pair: with the `u` flag a whole pair is one code point and never matches. */
const LONE_SURROGATE = /\p{Cs}/u;
const isStorableText = (s: string): boolean => !s.includes('\0') && !LONE_SURROGATE.test(s);

/**
 * The text limit of the stores (#2781): `jsonb` refuses a NUL and an unpaired surrogate, in a value or a key, although JSON and
 * JavaScript allow both. A `text` column takes them and fails later, when a query casts it. Walks with its own stack, so a deeply
 * nested body cannot overflow the call stack.
 */
export function isStorableJson(value: unknown): boolean {
  const open: unknown[] = [value];
  while (open.length) {
    const v = open.pop();
    if (typeof v === 'string') { if (!isStorableText(v)) return false; }
    else if (v !== null && typeof v === 'object') {
      if (Array.isArray(v)) for (const x of v) open.push(x);
      else for (const [k, x] of Object.entries(v)) open.push(k, x);
    }
  }
  return true;
}

/** Stands for a body the stores cannot keep: JSON that no route's guard accepts. Not a missing body, which `accountDeleteLink` allows. */
export const WITHHELD_BODY = false;

/**
 * Every parsed request body passes here before its route, so the memory and the PostgreSQL stores receive the same text. A body
 * the stores cannot keep is withheld, and the route's own guard refuses it with its own error code. Register it before the routes.
 */
export function withholdUnstorableBodies(app: FastifyInstance): void {
  app.addHook('preValidation', async req => { if (!isStorableJson(req.body)) req.body = WITHHELD_BODY; });
}
