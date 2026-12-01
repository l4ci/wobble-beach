import type pg from 'pg';
import type { AccountCollection } from '@wobble/shared';
import { ACH_TIERS, achTierGold, levelFor, levelRewards, parseQuestState, type QuestState } from '@wobble/shared/match';
import { SERVER_ONLY_SOURCES, type LedgerSource } from './ledger';
import { liveAccount } from './pg-read-fence';

/**
 * The reconciliation report before the cutover (#1513, task T4 of the #1347 plan). `takeBaseline` stores each synced profile's
 * client values once (`economy_report_baselines`, migration 035); `reconcile` compares each profile's change in the save since
 * then with the ledger rows booked after the baseline and returns one row per field that differs. It only reads.
 *
 * The shadow balance a settlement books on started at zero (024), so its `level` rows pay the levels of its own XP curve, not
 * the client's. The report therefore leaves `level` rows out and puts the level gold of the server's XP into the client's frame:
 * the levels from the baseline's `rewardLevel` up to the level of the baseline XP plus the server's XP (`levelRewards`).
 */

export const RECON_FIELDS = ['gold', 'xp', 'inventory', 'goldEarned', 'rewardLevel'] as const;
export type ReconField = typeof RECON_FIELDS[number];
/**
 * Why a row differs. quest-gap: quests claimed in the save since the baseline that the server holds finished and unclaimed
 * (their gold); achievement-gap: tiers claimed in the save since the baseline without a server claim (their gold). Both stay
 * open until the switch: the client sends claims only while live. quest-settled: quest rows booked at settlement, before #1501
 * (no request id; their gold, part of the server's sum). held: held gold or XP (#1445). Not in the shadow balance, but part of
 * the server's sum here, because the client pays held matches locally; the label only names the amount on a row that differs.
 * late: rows booked after a rollback (T6; never set before the cutover exists). unexplained: what no label explains.
 */
export const RECON_LABELS = ['quest-gap', 'achievement-gap', 'quest-settled', 'held', 'late', 'unexplained'] as const;
export type ReconLabel = typeof RECON_LABELS[number];
/** One field of one profile whose change since the baseline differs: in the save (`client`) and in the ledger (`server`). */
export interface ReconRow {
  accountId: string; profileId: string; field: ReconField; client: number; server: number; diff: number;
  labels: ReconLabel[]; amounts: Partial<Record<ReconLabel, number>>;
}
export interface ReconSummary {
  /** Profiles with a baseline and a stats document in the save. */
  profiles: number; differing: number; rows: number;
  /** Rows per label. */
  labelled: Partial<Record<ReconLabel, number>>;
  /** Profiles in the saves without a baseline (first seen after it), and baselines whose profile the save no longer holds. */
  noBaseline: number; noProfile: number;
  /** The oldest baseline's time (epoch ms); null without any. */
  since: number | null;
}
export interface ReconReport { summary: ReconSummary; rows: ReconRow[] }

/** One profile's economy in the save, as the baseline stores it; `claimedQuests` maps each claimed quest instance to its gold. */
export interface ClientValues {
  gold: number; xp: number; inventory: string[]; goldEarned: number; rewardLevel: number;
  achClaims: Record<string, number>; claimedQuests: Record<string, number>;
}
export interface Baseline extends Omit<ClientValues, 'claimedQuests'> { questReceipts: string[]; ledgerThrough: number; takenAt: number }
export interface ServerRow { source: LedgerSource; gold: number; xp: number; itemId: string | null; requestId: string | null }
export interface ProfileFacts {
  accountId: string; profileId: string; baseline: Baseline; client: ClientValues;
  /** The profile's ledger rows booked after the baseline, in booking order. */
  rows: readonly ServerRow[];
  /** Every quest and achievement receipt the ledger holds for the profile, whenever booked. */
  receipts: ReadonlySet<string>;
  /** The server's quest state of the profile (026), null without one. */
  quests: QuestState | null;
}

const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number): number => typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const sum = (rows: readonly ServerRow[], f: (r: ServerRow) => number): number => rows.reduce((n, r) => n + f(r), 0);
const periodsOf = (s: QuestState) => [s.daily, s.weekly, ...s.archived];

/** The profile ids of a collection: every `stats:<id>` document (gold and XP live there). */
export const profileIdsOf = (collection: AccountCollection): string[] =>
  collection.flatMap(d => typeof d.key === 'string' && d.key.startsWith('stats:') ? [d.key.slice('stats:'.length)] : []);

/** The save's economy of `profileId` as stored (absent fields read as the client's defaults); null without a stats document. */
export function clientValuesOf(collection: AccountCollection, profileId: string): ClientValues | null {
  const body = (key: string): unknown => collection.find(d => d.key === key)?.body;
  const stats = body(`stats:${profileId}`), profile = body(`profile:${profileId}`);
  if (!record(stats)) return null;
  const inventory = record(profile) && Array.isArray(profile.inventory) ? [...new Set(profile.inventory.filter((i): i is string => typeof i === 'string'))] : [];
  const achClaims: Record<string, number> = {};
  if (record(stats.achClaims)) for (const [id, tier] of Object.entries(stats.achClaims)) if (Number.isInteger(tier) && (tier as number) > 0) achClaims[id] = tier as number;
  const claimedQuests: Record<string, number> = {}, quests = parseQuestState(stats.quests);
  if (quests) for (const p of periodsOf(quests)) for (const q of p.quests) if (q.receipt) claimedQuests[q.id] = q.gold;
  return {
    gold: num(stats.gold, 0), xp: num(stats.xp, 0), inventory, goldEarned: num(stats.goldEarned, 0), rewardLevel: Math.max(1, num(stats.rewardLevel, 1)),
    achClaims, claimedQuests,
  };
}

/** The rows of one profile, in `RECON_FIELDS` order; none when every change matches. */
export function reconcileProfile(f: ProfileFacts): ReconRow[] {
  const b = f.baseline, c = f.client;
  // Held rows are not in the shadow balance, but the client knows nothing of held tickets and pays every match award locally
  // (`applyAward`), so they count as expected change. Shadow `level` rows are in the shadow's own frame and are left out.
  // Server-only rows (`referral`, #1703) never reach the save before the cutover, so they are no expected change either.
  const rows = f.rows.filter(r => !SERVER_ONLY_SOURCES.includes(r.source));
  const counted = rows.filter(r => r.source !== 'held'), held = rows.filter(r => r.source === 'held');
  const plain = rows.filter(r => r.source !== 'level');
  const xp = sum(counted, r => r.xp) + sum(held, r => r.xp);
  const from = Math.max(1, b.rewardLevel), to = Math.max(from, levelFor(b.xp + xp));
  const { gold: levelGold, items: levelItems } = levelRewards(from, to);
  const client: Record<ReconField, number> = {
    gold: c.gold - b.gold, xp: c.xp - b.xp, goldEarned: c.goldEarned - b.goldEarned, rewardLevel: c.rewardLevel - from,
    inventory: c.inventory.filter(i => !b.inventory.includes(i)).length,
  };
  const server: Record<ReconField, number> = {
    gold: sum(plain, r => r.gold) + levelGold, xp, goldEarned: sum(plain, r => Math.max(0, r.gold)) + levelGold, rewardLevel: to - from,
    // Purchases plus the milestone items of the levels reached: the client grants those itself (#1529, option b).
    inventory: new Set([...plain.filter(r => r.source === 'purchase' && r.itemId !== null).map(r => r.itemId!), ...levelItems].filter(i => !b.inventory.includes(i))).size,
  };

  const serverQuest = new Map((f.quests ? periodsOf(f.quests) : []).flatMap(p => p.quests).map(q => [q.id, q] as const));
  let questGap = 0, achievementGap = 0;
  for (const [id, gold] of Object.entries(c.claimedQuests)) {
    if (b.questReceipts.includes(id) || f.receipts.has(`quest:${id}`)) continue;
    const q = serverQuest.get(id);
    if (q && q.progress >= q.target && !q.receipt) questGap += gold;
  }
  for (const [id, tier] of Object.entries(c.achClaims)) {
    const def = ACH_TIERS.find(a => a.id === id);
    if (def) for (let t = (b.achClaims[id] ?? 0) + 1; t <= tier; t++) if (!f.receipts.has(`achievement:${id}:${t}`)) achievementGap += achTierGold(def, t);
  }
  const questSettled = sum(counted, r => r.source === 'quest' && r.requestId === null ? r.gold : 0);
  const goldLabels = { explained: { 'quest-gap': questGap, 'achievement-gap': achievementGap }, notes: { 'quest-settled': questSettled, held: sum(held, r => r.gold) } };
  const labelsOf: Record<ReconField, { explained: Partial<Record<ReconLabel, number>>; notes: Partial<Record<ReconLabel, number>> }> = {
    gold: goldLabels, goldEarned: goldLabels, xp: { explained: {}, notes: { held: sum(held, r => r.xp) } },
    inventory: { explained: {}, notes: {} }, rewardLevel: { explained: {}, notes: {} },
  };

  const out: ReconRow[] = [];
  for (const field of RECON_FIELDS) {
    const diff = client[field] - server[field];
    if (diff === 0) continue;
    const { explained, notes } = labelsOf[field];
    const amounts: Partial<Record<ReconLabel, number>> = {};
    for (const [label, n] of Object.entries({ ...explained, ...notes }) as [ReconLabel, number][]) if (n !== 0) amounts[label] = n;
    const rest = diff - Object.values(explained).reduce((n, v) => n + (v ?? 0), 0);
    if (rest !== 0) amounts.unexplained = rest;
    out.push({ accountId: f.accountId, profileId: f.profileId, field, client: client[field], server: server[field], diff, labels: RECON_LABELS.filter(l => l in amounts), amounts });
  }
  return out;
}

/** One transaction on one snapshot of the database: the baseline reads the saves and the ledger at the same moment. */
async function inSnapshot<T>(db: pg.Pool, readOnly: boolean, run: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query(`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ${readOnly ? ' READ ONLY' : ''}`);
    const out = await run(c);
    await c.query('COMMIT');
    return out;
  } catch (e) { await c.query('ROLLBACK').catch(() => undefined); throw e; } finally { c.release(); }
}

/** The saves of every account that is not being deleted, parsed; an unreadable body reads as empty. */
async function collections(c: pg.PoolClient): Promise<{ accountId: string; collection: AccountCollection }[]> {
  const rows = (await c.query<{ account_id: string; body: string }>(
    `SELECT account_id, body FROM account_collections c WHERE ${liveAccount('c.account_id')} ORDER BY account_id`)).rows;
  return rows.map(r => {
    let collection: AccountCollection = [];
    try { const v: unknown = JSON.parse(r.body); if (Array.isArray(v)) collection = (v as unknown[]).filter(record) as unknown as AccountCollection; } catch { /* unreadable: no profiles */ }
    return { accountId: r.account_id, collection };
  });
}

/**
 * Stores the client values of every synced profile that has no baseline yet, with the ledger's highest entry id, in one
 * snapshot. A second run keeps every stored row (the comparison window starts at the first run) and adds new profiles only.
 */
export async function takeBaseline(db: pg.Pool, at: number): Promise<{ stored: number; kept: number }> {
  return inSnapshot(db, false, async c => {
    const through = Number((await c.query<{ n: string }>('SELECT COALESCE(max(id), 0) AS n FROM ledger_entries')).rows[0]!.n);
    let stored = 0, kept = 0;
    for (const { accountId, collection } of await collections(c)) for (const profileId of profileIdsOf(collection)) {
      const v = clientValuesOf(collection, profileId);
      if (!v) continue;
      const r = await c.query(
        `INSERT INTO economy_report_baselines(account_id,profile_id,gold,xp,inventory,gold_earned,reward_level,quest_receipts,ach_claims,ledger_through,taken_at)
         VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb,$9::jsonb,$10,$11) ON CONFLICT DO NOTHING`,
        [accountId, profileId, v.gold, v.xp, JSON.stringify(v.inventory), v.goldEarned, v.rewardLevel, JSON.stringify(Object.keys(v.claimedQuests)), JSON.stringify(v.achClaims), through, at]);
      if (r.rowCount) stored++; else kept++;
    }
    return { stored, kept };
  });
}

interface BaselineRow { account_id: string; profile_id: string; gold: string; xp: string; inventory: string[]; gold_earned: string; reward_level: number; quest_receipts: string[]; ach_claims: Record<string, number>; ledger_through: string; taken_at: string }
interface EntryRow { account_id: string; profile_id: string; source: LedgerSource; gold: string; xp: string; item_id: string | null; request_id: string | null }
const pairKey = (accountId: string, profileId: string) => `${accountId}\u0000${profileId}`;

/** The whole report in one read-only snapshot: the rows of every profile with a baseline, and the summary. */
export async function reconcileReport(db: pg.Pool): Promise<ReconReport> {
  return inSnapshot(db, true, async c => {
    const baselines = new Map((await c.query<BaselineRow>('SELECT * FROM economy_report_baselines')).rows.map(r => [pairKey(r.account_id, r.profile_id), {
      gold: Number(r.gold), xp: Number(r.xp), inventory: r.inventory, goldEarned: Number(r.gold_earned), rewardLevel: r.reward_level,
      questReceipts: r.quest_receipts, achClaims: r.ach_claims, ledgerThrough: Number(r.ledger_through), takenAt: Number(r.taken_at),
    } satisfies Baseline]));
    const after = new Map<string, ServerRow[]>();
    for (const r of (await c.query<EntryRow>(`SELECT e.account_id, e.profile_id, e.source, e.gold, e.xp, e.item_id, e.request_id FROM ledger_entries e
      JOIN economy_report_baselines b ON b.account_id=e.account_id AND b.profile_id=e.profile_id WHERE e.id > b.ledger_through ORDER BY e.id`)).rows) {
      const k = pairKey(r.account_id, r.profile_id);
      after.set(k, [...after.get(k) ?? [], { source: r.source, gold: Number(r.gold), xp: Number(r.xp), itemId: r.item_id, requestId: r.request_id }]);
    }
    const receipts = new Map<string, Set<string>>();
    for (const r of (await c.query<{ account_id: string; profile_id: string; ticket_id: string }>(
      "SELECT account_id, profile_id, ticket_id FROM ledger_entries WHERE source IN ('quest','achievement')")).rows) {
      const k = pairKey(r.account_id, r.profile_id);
      receipts.set(k, (receipts.get(k) ?? new Set()).add(r.ticket_id));
    }
    const quests = new Map((await c.query<{ account_id: string; profile_id: string; state: unknown }>('SELECT account_id, profile_id, state FROM quest_state')).rows
      .map(r => [pairKey(r.account_id, r.profile_id), parseQuestState(r.state)] as const));

    const rows: ReconRow[] = [], seen = new Set<string>();
    let profiles = 0, differing = 0, noBaseline = 0;
    for (const { accountId, collection } of await collections(c)) for (const profileId of profileIdsOf(collection)) {
      const k = pairKey(accountId, profileId), baseline = baselines.get(k), client = clientValuesOf(collection, profileId);
      if (!client) continue;
      if (!baseline) { noBaseline++; continue; }
      seen.add(k); profiles++;
      const own = reconcileProfile({ accountId, profileId, baseline, client, rows: after.get(k) ?? [], receipts: receipts.get(k) ?? new Set(), quests: quests.get(k) ?? null });
      if (own.length) differing++;
      rows.push(...own);
    }
    const labelled: Partial<Record<ReconLabel, number>> = {};
    for (const r of rows) for (const l of r.labels) labelled[l] = (labelled[l] ?? 0) + 1;
    const since = baselines.size ? Math.min(...[...baselines.values()].map(b => b.takenAt)) : null;
    return { summary: { profiles, differing, rows: rows.length, labelled, noBaseline, noProfile: [...baselines.keys()].filter(k => !seen.has(k)).length, since }, rows };
  });
}

/** The rows of `reconcileReport`, in account, profile and field order. */
export async function reconcile(db: pg.Pool): Promise<ReconRow[]> { return (await reconcileReport(db)).rows; }

const signed = (n: number): string => n > 0 ? `+${n}` : String(n);
/** One line per row and a summary; account ids only, never an email. */
export function formatReport({ summary: s, rows }: ReconReport): string {
  if (s.since === null) return 'economy-report: no baseline yet. Run `economy-report --baseline` first.';
  const lines = rows.map(r => [r.accountId, r.profileId, r.field, `client ${signed(r.client)}`, `server ${signed(r.server)}`, `diff ${signed(r.diff)}`,
    ...r.labels.map(l => `${l} ${r.amounts[l]}`)].join('  '));
  const labels = RECON_LABELS.filter(l => s.labelled[l]).map(l => `${l} ${s.labelled[l]}`).join(', ') || 'none';
  lines.push(
    `economy-report: ${s.profiles} profiles compared since ${new Date(s.since).toISOString()}; ${s.differing} differ in ${s.rows} rows (labels: ${labels}).`,
    `quest-gap and achievement-gap close only after the switch (no claims while ECONOMY_LIVE is unset); judge the unexplained rows.`,
    `${s.noBaseline} profiles without a baseline (first synced after it), ${s.noProfile} baselines without their profile in the save.`);
  return lines.join('\n');
}
