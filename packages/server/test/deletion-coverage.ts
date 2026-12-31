import type pg from 'pg';
import { newReferralCode } from '../src/referral-store';

// Deletion coverage guard (#1512, plan #1347 T3). An account column is any column with a foreign key to accounts, any
// uuid column whose name contains "account", and accounts.id itself. The catalog is read in the session's
// current_schema(), so a throwaway schema (search_path) sees only its own tables.
export interface AccountColumn { table: string; column: string; cascade: boolean }

export async function accountColumns(db: pg.Pool): Promise<AccountColumn[]> {
  const { rows } = await db.query<AccountColumn>(`
    SELECT c.relname AS table, a.attname AS column,
      EXISTS (SELECT 1 FROM pg_constraint f JOIN pg_class r ON r.oid = f.confrelid
        WHERE f.contype = 'f' AND f.conrelid = c.oid AND f.conkey = ARRAY[a.attnum]
          AND r.relname = 'accounts' AND r.relnamespace = c.relnamespace AND f.confdeltype = 'c') AS cascade
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
      AND ((c.relname = 'accounts' AND a.attname = 'id')
        OR (a.atttypid = 'uuid'::regtype AND a.attname LIKE '%account%')
        OR EXISTS (SELECT 1 FROM pg_constraint f JOIN pg_class r ON r.oid = f.confrelid
          WHERE f.contype = 'f' AND f.conrelid = c.oid AND a.attnum = ANY(f.conkey) AND r.relname = 'accounts' AND r.relnamespace = c.relnamespace))
    ORDER BY 1, 2`);
  return rows;
}

const ident = (name: string) => '"' + name.replace(/"/g, '""') + '"';

/** Rows of `accountId` per table that has an account column, counted over all of its account columns. */
export async function accountRows(db: pg.Pool, accountId: string): Promise<Map<string, number>> {
  const byTable = new Map<string, string[]>();
  for (const { table, column } of await accountColumns(db)) byTable.set(table, [...(byTable.get(table) ?? []), column]);
  const counts = new Map<string, number>();
  for (const [table, columns] of byTable) {
    const where = columns.map(c => `${ident(c)} = $1`).join(' OR ');
    counts.set(table, (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${ident(table)} WHERE ${where}`, [accountId])).rows[0]!.n);
  }
  return counts;
}

/** The guard: one line per table that still holds a row of the deleted account. Empty means covered. */
export async function leftoverRows(db: pg.Pool, accountId: string): Promise<string[]> {
  return [...await accountRows(db, accountId)].filter(([, n]) => n > 0)
    .map(([table, n]) => `table ${table} keeps ${n} row${n === 1 ? '' : 's'} of deleted account`);
}

/** Tables with an account column that hold no row of the account. Before a deletion this must be empty, or the guard
 *  proves nothing for them: a new account table needs a seed row here before it can pass. */
export async function unseededTables(db: pg.Pool, accountId: string): Promise<string[]> {
  return [...await accountRows(db, accountId)].filter(([, n]) => n === 0).map(([table]) => `table ${table} holds no row of the account before deletion`);
}

/** Economy and match rows of `accountId`, plus rows of `bystanderId` that touch the account (a shared ticket and a
 *  pair count) and one that does not. Ticket ids carry `prefix`, so a caller that already seeded tickets keeps its own. */
export async function seedEconomyRows(db: pg.Pool, accountId: string, bystanderId: string, prefix = 'cov'): Promise<void> {
  const own = `${prefix}-own`, seat = `${prefix}-seat`, other = `${prefix}-bystander`, cup = `${prefix}-bystander-cup`, pa = `${prefix}-pa`, pb = `${prefix}-pb`;
  const ticket = `INSERT INTO match_tickets(id,account_id,profile_id,opponent_account_id,opponent_profile_id,mode,rules,seed,initial_frame,version,status,issued_at,expires_at,closed_at,declared_loadout,declared_quest_period,opponent_declared_loadout,opponent_declared_quest_period,bracket_id)
    VALUES($1,$2,$3,$4,$5,$6,'{}',1,0,'v','settled',1,2,2,'{"skin":"plain"}','{"daily":"2026-11-19"}',
      CASE WHEN $4::uuid IS NULL THEN NULL ELSE '{"skin":"spiky"}'::jsonb END,CASE WHEN $4::uuid IS NULL THEN NULL ELSE '{"daily":"2026-11-19"}'::jsonb END,$7)`;
  // Server-issued brackets (034): the account's, paid by its final (the paid columns come together), and the bystander's, unpaid.
  const bracket = 'INSERT INTO tournament_brackets(id,account_id,format,players,issued_at,paid_at,paid_profile_id,final_ticket_id) VALUES($1,$2,$3,4,1,$4,$5,$6)';
  await db.query(bracket, [`${prefix}-bracket`, accountId, 'single', 2, pa, own]);
  await db.query(bracket, [`${prefix}-bystander-bracket`, bystanderId, 'double', null, null, null]);
  // A tournament ticket the account issued in its bracket, an online ticket in which it holds the second seat, and the
  // bystander's own: a bot ticket and a tournament ticket in its bracket.
  await db.query(ticket, [own, accountId, pa, accountId, `${pa}2`, 'tournament', `${prefix}-bracket`]);
  await db.query(ticket, [seat, bystanderId, pb, accountId, pa, 'online', null]);
  await db.query(ticket, [other, bystanderId, pb, null, null, 'bot', null]);
  await db.query(ticket, [cup, bystanderId, pb, null, null, 'tournament', `${prefix}-bystander-bracket`]);
  for (const [id, mode] of [[own, 'tournament'], [seat, 'online'], [other, 'bot']] as const)
    await db.query("INSERT INTO match_results(ticket_id,mode,version,winner,result,ticks,checksum,digest,verified_at) VALUES($1,$2,'v',0,'{}',1,1,'\\x00',2)", [id, mode]);
  const entry = 'INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at,request_id,item_id) VALUES($1,$2,$3,$4,$5,$6,1,2,$7,$8)';
  // Every ledger source the account can hold: match, quest claim, achievement claim, held match gold, tournament award, purchase.
  for (const row of [
    [seat, 'match', 5, 10, null, null], [`${prefix}-quest:daily:2026-11-19:win3`, 'quest', 30, 0, `${prefix}-quest-req`, null],
    [`${prefix}-ach:wins:1`, 'achievement', 20, 0, `${prefix}-ach-req`, null], [own, 'held', 7, 14, null, null],
    [own, 'tournament', 50, 0, null, null], [null, 'purchase', -40, 0, `${prefix}-buy-req`, 'hat-straw'],
  ] as const) await db.query(entry, [accountId, pa, ...row]);
  await db.query(entry, [bystanderId, pb, seat, 'match', 5, 10, null, null]);
  for (const [id, profile] of [[accountId, pa], [bystanderId, pb]] as const) {
    await db.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,5,10,5,1,1,2)', [id, profile]);
    await db.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1020,1,2)', [id]);
    // Ranked Turbo (056, #2926): its own rating row, and the mode in the step's row.
    await db.query('INSERT INTO turbo_ratings(account_id,rating,games,updated_at) VALUES($1,1040,2,2)', [id]);
    await db.query('INSERT INTO rating_changes(ticket_id,account_id,rating_before,rating_after,games,created_at) VALUES($1,$2,1000,1020,1,2)', [seat, id]);
    await db.query('INSERT INTO account_endings(account_id,endings,diverged,interrupted,unconfirmed,one_receipt,departure,ranked_results,ranked_suspect,updated_at) VALUES($1,2,0,0,0,0,0,1,0,2)', [id]);
    await db.query(`INSERT INTO economy_report_baselines(account_id,profile_id,gold,xp,inventory,gold_earned,reward_level,quest_receipts,ach_claims,ledger_through,taken_at)
      VALUES($1,$2,5,10,'[]',5,1,'[]','{}',0,1)`, [id, profile]);
  }
  await db.query('INSERT INTO quest_state(account_id,profile_id,state,updated_at) VALUES($1,$2,$3,2)', [accountId, pa, { daily: { period: '2026-11-19', progress: { win3: 3 } } }]);
  await db.query('INSERT INTO achievement_progress(account_id,profile_id,counters,counted_through,counted_through_id,updated_at) VALUES($1,$2,$3,2,$4,2)', [accountId, pa, { wins: 1 }, own]);
  await db.query("INSERT INTO tournament_matches(ticket_id,account_id,receipt,registered_at) VALUES($1,$2,'receipt',2)", [own, accountId]);
  // The public profile (#2325): the row's random public id (049) and the published look (050) go with it.
  await db.query("INSERT INTO board_entries(account_id,profile_id,name,country,chosen,hidden,updated_at,look) VALUES($1,$2,'Ada','DE',true,false,2,$3)", [accountId, pa, { skin: 'spiky', parts: ['antlers'], color: 'Lila', ball: 'ball:swirl' }]);
  // The cutover's openings (037, #1347 T1): the account's and the bystander's, in an epoch the callers' isolated schema or database holds alone.
  await db.query('INSERT INTO economy_epochs(epoch,opened_at,boundary_id) VALUES(1,1,0) ON CONFLICT DO NOTHING');
  for (const [id, profile] of [[accountId, pa], [bystanderId, pb]] as const)
    await db.query(`INSERT INTO economy_openings(account_id,profile_id,epoch,gold,xp,owned,gold_earned,reward_streak,reward_level,provenance,opened_at)
      VALUES($1,$2,1,5,10,'["hat-straw"]',5,0,1,'unverified',1)`, [id, profile]);
  // Invite friends (043, #1703): both codes, a referral of each side as inviter and as invitee.
  for (const id of [accountId, bystanderId]) await db.query('INSERT INTO referral_codes(code,account_id) VALUES($1,$2) ON CONFLICT (account_id) DO NOTHING', [newReferralCode(), id]);
  await db.query('INSERT INTO referrals(inviter_account_id,invitee_account_id,bound_at,paid_at) VALUES($1,$2,1,2),($2,$1,1,NULL) ON CONFLICT (invitee_account_id) DO NOTHING', [accountId, bystanderId]);
  // Who changed the numbers of the playtest (059, #3065): the line stays and loses the account.
  await db.query("INSERT INTO playtest_sets(set_no,numbers,created_at) VALUES(1,'{}',now()) ON CONFLICT DO NOTHING");
  await db.query('INSERT INTO playtest_set_log(set_no,account_id,at) SELECT min(set_no),$1,now() FROM playtest_sets', [accountId]);
  // Feedback (061, #3096): a bug report of each side with its replay, and an anonymous rating nobody owns.
  const report = "INSERT INTO feedback_messages(id,kind,body,account_id,tech,replay,replay_bytes,at) VALUES(gen_random_uuid(),'bug','Stuck',$1,'{}','{\"names\":[\"Ada\"]}',17,now())";
  for (const id of [accountId, bystanderId]) await db.query(report, [id]);
  await db.query("INSERT INTO feedback_messages(id,kind,rating,body,at) VALUES(gen_random_uuid(),'feedback',5,'',now())");
  const [lo, hi] = [accountId, bystanderId].sort();
  await db.query('INSERT INTO pair_endings(account_lo,account_hi,endings,diverged,interrupted,unconfirmed,one_receipt,departure,ranked_results,suspect_lo,suspect_hi,updated_at) VALUES($1,$2,1,0,0,0,0,0,1,0,0,2)', [lo, hi]);
  // Push subscriptions (062, #3210): one device of each side.
  for (const id of [accountId, bystanderId]) await db.query("INSERT INTO push_subscriptions(endpoint,account_id,session_hash,p256dh,auth,time_zone,lang,created_at,used_at) VALUES($1,$2,'s','k','a','UTC','en',1,1)", [`https://fcm.googleapis.com/fcm/send/${prefix}-${id}`, id]);
  // Friends (052, #2326): the pair's friendship, the account's open request to the bystander and the bystander's request the account
  // declined, so both sides of a pair and both columns of a request hold a row of the account.
  await db.query('INSERT INTO friendships(account_lo,account_hi,created_at) VALUES($1,$2,2)', [lo, hi]);
  await db.query("INSERT INTO friend_requests(sender_account_id,receiver_account_id,state,created_at,answered_at) VALUES($1,$2,'open',2,NULL),($2,$1,'declined',1,2)", [accountId, bystanderId]);
}
