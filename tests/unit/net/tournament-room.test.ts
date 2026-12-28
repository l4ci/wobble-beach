import { expect, it } from 'vitest';
import { parseTourServerMsg } from '@wobble/shared/protocol';

// What the server adds for live watching (#2895). A client reads the rest of a message as before when that part is missing or broken.
const joined = { t: 'joined', you: 1, seat: 's'.repeat(22), token: 't'.repeat(22), code: 'ABCDEF' }, bracket = { t: 'bracket', seeds: [0, 1, 2], matches: [] };
const watch = [{ match: 1, id: 'm1', sim: 7, full: false }], parse = (m: object) => parseTourServerMsg(JSON.stringify(m));

it('reads the pass and the matches that can be watched', () => {
  expect(parse({ ...joined, watch: 'w'.repeat(22) })).toEqual({ ...joined, watch: 'w'.repeat(22) });
  expect(parse({ ...bracket, watch })).toEqual({ ...bracket, watch });
});
it.each([[undefined], [7], ['<b>']])('joins without a pass when it is %s', pass => { expect(parse({ ...joined, watch: pass })).toEqual(joined); });
it.each([[undefined], ['all'], [[{ ...watch[0], match: 99 }]], [[{ ...watch[0], code: 'ABCD' }]], [Array.from({ length: 17 }, () => watch[0])]])('shows the bracket without matches to watch when they are %j', list => { expect(parse({ ...bracket, watch: list })).toEqual(bracket); });
