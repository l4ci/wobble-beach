import { memoryWorld } from '../src/memory-world';
import { accountHarness } from './account-saves-contract';
import { it, expect } from 'vitest';
import { localSidesContract, tournamentContract } from './tournament-contract';
import { limits, ticket } from './ledger-contract';
import { withDocs } from './achievement-claims-contract';

// Local tickets with a profile on side 1 and the tournament podium (#1346 slice 3) on the memory store.
const make = (startMarkSince?: number) => { const { store, auth } = memoryWorld(undefined, undefined, { startMarkSince }); return accountHarness(store, auth); };
localSidesContract('memory', make);
tournamentContract('memory', make);

it('1497 memory: the purge of an account drops its brackets', async () => {
  const f = await make(), t = f.store.tournaments;
  await withDocs(f);
  await t.openBracket(f.proof, f.device, { id: 'gone', format: 'single', players: 4, at: 1_000 });
  await t.deleteAllForAccount(f.proof.accountId);
  expect(await f.store.matches.issue(f.proof, f.device, { ...ticket('x1', 'tournament', 'p1'), bracketId: 'gone' }, limits)).toEqual({ kind: 'unknown-bracket' });
});
