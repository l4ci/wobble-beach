import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { CATALOGUE_VERSION } from '../../../src/data/items';
import { saleCatalogue } from '../../../src/profile/shop';

// The server refuses a purchase quoted from another catalogue version (#1344), so every change to what the shop sells, at
// what price or in which season, must bump CATALOGUE_VERSION. Each version's table is pinned here by its digest: a change
// without a bump fails. On a bump, add the new version's digest (the failure prints it); never edit an old one.
const PINNED: Readonly<Record<number, string>> = {
  1: 'bab62502f3a22d69bf3d6856afa0fa67d8dd35252cb2792ac1b3b465c23536e3',
};

it('pins the sale table of the current catalogue version', () => {
  const table = saleCatalogue().map(i => [i.id, i.price, 'season' in i ? i.season ?? null : null]);
  const digest = createHash('sha256').update(JSON.stringify(table)).digest('hex');
  expect({ version: CATALOGUE_VERSION, digest }).toEqual({ version: CATALOGUE_VERSION, digest: PINNED[CATALOGUE_VERSION] });
});
