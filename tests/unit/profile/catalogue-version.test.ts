import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { CATALOGUE_VERSION } from '../../../src/data/items';
import { COSMETIC_SETS, SET_DISCOUNT_PERCENT } from '../../../src/data/cosmetic-sets';
import { saleCatalogue } from '../../../src/profile/shop';

// The server refuses a purchase quoted from another catalogue version (#1344), so every change to what the shop sells, at
// what price or in which season, must bump CATALOGUE_VERSION. That includes the cosmetic sets and their discount (#1433).
// Each version's table is pinned here by its digest: a change without a bump fails. On a bump, add the new version's digest
// (the failure prints it); never edit an old one.
const PINNED: Readonly<Record<number, string>> = {
  1: 'bab62502f3a22d69bf3d6856afa0fa67d8dd35252cb2792ac1b3b465c23536e3',
  2: '6826c9dcd6471221e014c258d21320e06bc0a2a460f3c723739c79657b43c858',
  3: '8c77982467ae000bf5f7092f3ee1351d920a1cb395526a41fd009a3de2613b13',
  4: 'a2147faffc2eb8f5516f5c34f6a949c0432dd3dbd9d93812da31c757c69a6368',
  5: 'fbb249136baf841bba7990ad89a6a9ca4e9180ad335c7ef4a9aa9820e58b2489',
  6: 'fa3a829527d9d927f59e087d75e641a9e1773c275327cced718a11d50c3d8b61',
  7: '00de960292d8e7c9a886142e6997cb471fee905851786598acbdfe6e9e0ff6ff',
  8: '655896f6028e390d8db04e5ec904c25e38c655ee2a357e417538d037568040bf',
  9: '729ab7ce8c4d7fdf79ddc79525d44d9a8df6751fb077a4d4d78a02f6e427af13',
  10: 'ade9eda95928216b83173389f538b12e0357bf41cadebde098f81a2216f7f668',
  11: '34fc8e078e2d213b3e5b0929d184389911eb4dc5ca41c85c5d6681e9dd438dea',
  12: '7091101c70844c4cdc204b860708f6885f91f50e4da650b31206419452e5e23d',
  13: 'b8735ff08e63f5cda74503578a21efe07e7cbac946aef8442cd84756f8c1572e',
  14: '89754357bd0d6d9e7b266305dd9374d6dfa5d0cb53ab48ad78a1b1964d4768cf',
  15: 'c661476adf58fc3fb3e64d4597c4661e955c79ff2d92ce4b403371e0ff004b67',
};

it('pins the sale table of the current catalogue version', () => {
  const items = saleCatalogue().map(i => [i.id, i.price, 'season' in i ? i.season ?? null : null]);
  const sets = COSMETIC_SETS.map(s => [s.id, s.items]);
  const digest = createHash('sha256').update(JSON.stringify({ items, sets, setDiscountPercent: SET_DISCOUNT_PERCENT })).digest('hex');
  expect({ version: CATALOGUE_VERSION, digest }).toEqual({ version: CATALOGUE_VERSION, digest: PINNED[CATALOGUE_VERSION] });
});
