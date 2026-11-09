/**
 * A slot for a collaborator that bootstrap builds later than its first user. `ref` forwards every property read
 * and call to the bound value; using it before `bind` throws, so a wrong construction order fails at startup
 * instead of silently skipping the call (what `let x | undefined` plus `x?.` did).
 */
export function late<T extends object>(name: string): { readonly ref: T; readonly bound: boolean; bind(value: T): T } {
  let value: T | undefined;
  const get = (): T => { if (value === undefined) throw new Error(`${name} was used before bootstrap built it`); return value; };
  // A function target keeps `apply` available for slots that hold callables (the proxy is never invoked unless T is one).
  const ref = new Proxy((() => {}) as unknown as T, {
    get: (_, key) => Reflect.get(get(), key),
    set: (_, key, v) => Reflect.set(get(), key, v),
    apply: (_, self, args) => Reflect.apply(get() as unknown as (...a: unknown[]) => unknown, self, args),
  });
  return { ref, get bound() { return value !== undefined; }, bind(v) { value = v; return v; } };
}
