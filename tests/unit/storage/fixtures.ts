import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** Tiny in-memory Storage for node tests. */
export class FakeStorage implements Storage {
  private m = new Map<string, string>();
  get length(): number { return this.m.size; }
  getItem(k: string): string | null { return this.m.get(k) ?? null; }
  setItem(k: string, v: string): void { this.m.set(k, String(v)); }
  removeItem(k: string): void { this.m.delete(k); }
  clear(): void { this.m.clear(); }
  key(i: number): string | null { return [...this.m.keys()][i] ?? null; }
  dump(): Record<string, string> { return Object.fromEntries(this.m); }
  [name: string]: any;
}
