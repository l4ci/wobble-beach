import { readFileSync } from 'node:fs';

export function loadGolden<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../../fixtures/golden/${name}`, import.meta.url), 'utf8')) as T;
}

export { configFromRules as cfgFrom } from '../../../src/sim/replay';
