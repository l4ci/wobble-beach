import { storedDoc, storedCollection } from './stored-save';
import { memoryReplayStore } from './replay-store';
import { memoryBoardEntryStore } from './board-entry-store';
import { memoryMatchStore, type StoredTicket } from './match-store';
import { memoryLedgerStore, postEntries } from './ledger';
import { careerEntriesOf, type CareerBooker } from './career';
import { memoryRatingStore } from './rating';
import { memoryEndingCounts } from './ending-counts';
import { memoryLeaderboardStore } from './leaderboard';
import { memoryQuestStore } from './quest-ledger';
import { memoryShopStore } from './shop';
import { memoryAchievementClaimStore } from './achievement-claims';
import { memoryAchievementProgress, type ProgressCreditor } from './achievement-progress';
import type { HeldSeats } from './ending-counts';
import { memoryBracketBook, memoryTournamentStore } from './tournaments';
import { liveEconomy, memoryEconomyCutover, serverWrittenBases } from './economy-cutover';
import { profileViews } from './economy-fence';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { inWindow, seriesStart, utcDay, type AdminStore, type DeviceDay } from './admin-store';
import { normalizeCollection, type AccountCollection, type AccountSave } from '@wobble/shared';
import { AccountSaveError, adoptAccountBases, fencedNoChange, nextAccountBases, type AccountBases, assertRevision, checkCollectionQuota, type AccountProof } from './account-save-store';
import { wins } from '@wobble/shared';
import { DeletionPendingError, type MemoryDeletionAuth } from './deletion-store';
import type { DeletionIntent } from './deletion-journal';
import { memoryReferralBook, type MemoryReferralBook, type ReferralDeps } from './referral-store';
import { QuotaError, CloudDeletedError, CloudUnavailableError, docBytes, type DocKey, type DocStore, type GrowthBase, type StoreResult, type SyncDoc } from './store';

interface Row { doc: SyncDoc; seq: number; base?: GrowthBase }

/** The memory doc store; `admin.linkedDevices` feeds `memoryAuthStore`, since PostgreSQL joins the count in the page query. */
export type MemoryDocStore = DocStore & { admin: AdminStore & { linkedDevices(accountId:string):number }; referrals: MemoryReferralBook };

/** The memory doc store's options, as `PgStoreOptions`: the invite reward's config and code source (#1703), and the economy switch. */
export interface MemoryStoreOptions {
  referral?: ReferralDeps;
  /** The economy switch from MatchConfig, read on every ask; career gold and referral payout also need an open epoch (`liveEconomy`). */
  economyLive?: boolean;
}

/** `ledger`: tests pass their own to fund balances through `post`. */
export function memoryStore(now:()=>number=Date.now,ledger=memoryLedgerStore(),opts:MemoryStoreOptions={}): MemoryDocStore {
  const deviceLastActive=new Map<string,number>();
  const deviceCreatedAt=new Map<string,number>();
  const devices = new Map<string, string>(); // secretHash -> deviceId
  const rows = new Map<string, Map<DocKey, Row>>(); // deviceId -> key -> row
  let seq = 0;let deviceSerial=0;
  const revokedHashes=new Set<string>();const revokedDevices=new Set<string>();
  // The intents of deletions not yet purged, for `reconcile` to journal again; the fence is `fenced`, never this map.
  const unpurged=new Map<string,DeletionIntent>();let deletionAuth:MemoryDeletionAuth|undefined;
  /** The read-side deletion fence (#1665): the auth store's, bound through `bindAuth`; nothing is fenced before that. */
  const fenced=(accountId:string|undefined):boolean=>accountId!==undefined&&!!deletionAuth?.fenced(accountId);
  const memberships = new Map<string,string>();
  const revisions = new Map<string,number>();
  const collections = new Map<string,AccountSave>();const growthBases = new Map<string,AccountBases>();
  let sessionIsLive = (_hash:string,_accountId:string,_now:number):boolean => false;
  const clone = <T>(value:T):T => JSON.parse(JSON.stringify(value)) as T;
  const saved = (accountId:string):AccountSave|undefined => {const save=collections.get(accountId);return save?{...save,collection:storedCollection(save.collection)}:undefined;};
  // The order of test/store-authorization-contract.ts, as the PostgreSQL store checks it (#1509). A revoked device has
  // no rows and answers `unauthorized`; HTTP answers 410 for it before any store call.
  function authorize(proof:AccountProof, device:string, linked=false):void {
    if(fenced(proof.accountId))throw new CloudUnavailableError();
    if(!sessionIsLive(proof.sessionHash,proof.accountId,proof.now())) throw new AccountSaveError('unauthorized');
    if(!rows.has(device)) throw new AccountSaveError('unauthorized');
    const owner=memberships.get(device);
    if(owner && owner!==proof.accountId) throw new AccountSaveError('account-linked');
    if(linked && !owner) throw new AccountSaveError('device-unlinked');
  }
  function deviceCollection(device:string):AccountCollection {
    const collection=normalizeCollection([...rows.get(device)!.values()].map(r=>r.doc));
    if(!collection)throw new Error('invalid stored device collection');return collection;
  }
  const replays=memoryReplayStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait());
  // `ratings` is declared below; the check reads it only when a publish changes the country.
  const boardEntries=memoryBoardEntryStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait(),id=>ratings.ranked(id));
  const ratings=memoryRatingStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait());
  const endings=memoryEndingCounts();
  const leaderboard=memoryLeaderboardStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait(),{ratings:()=>ratings.all(),entries:()=>boardEntries.entries(),fenced});
  const quests=memoryQuestStore(ledger,accountId=>collections.get(accountId)?.collection,ECONOMY_VERSION,(proof,device)=>authorize(proof,device),()=>deletionAuth?.wait());
  // A ticket issued before the open epoch's opening books `preopen` and counts nothing: no quest credit, no progress (#1530).
  const uncounted=(t:StoredTicket,held:HeldSeats|null):HeldSeats|null=>{const e=ledger.cutover.epoch();return e&&t.issuedAt<e.openedAt?[true,true]:held;};
  // The closing rule orders these independent writes; the cutover excludes preopen seats from both credit stores.
  const questCreditor={credit:(...a:Parameters<typeof quests.credit>)=>quests.credit(a[0],a[1],a[2],uncounted(a[0],a[3]??null))};
  const progress=memoryAchievementProgress();
  const creditor:ProgressCreditor={credit:(t,result,at,idle,gaps,held)=>progress.credit(t,result,at,idle,gaps,uncounted(t,held))};
  const brackets=memoryBracketBook();
  // The one economy-live rule (#1822) that career gold and the invite reward's payout ask.
  const economyOn=():boolean=>liveEconomy(opts.economyLive,()=>ledger.cutover.epoch()!==null);
  // Career gold (#1725): booked only while the economy is live; the receipt pays an opponent once.
  const career:CareerBooker={book:(accountId,profileId,earned,at)=>{
    if(!economyOn())return;
    ledger.post(accountId,profileId,(entries,balance)=>postEntries(undefined,entries,balance,
      careerEntriesOf(accountId,profileId,earned,entries.filter(e=>e.source==='career'&&e.profileId===profileId).map(e=>e.ticketId),at)));
  }};
  const matches=memoryMatchStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait(),accountId=>collections.get(accountId)?.collection,{ledger,ratings,endings,quests:questCreditor,progress:creditor,career},brackets);
  const achievements=memoryAchievementClaimStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait(),accountId=>collections.get(accountId)?.collection,ledger,ECONOMY_VERSION,progress);
  const shop=memoryShopStore((proof,device)=>authorize(proof,device),()=>deletionAuth?.wait(),accountId=>collections.get(accountId)?.collection,ledger,ECONOMY_VERSION);
  const tournaments=memoryTournamentStore(matches,(proof,device)=>authorize(proof,device),()=>deletionAuth?.wait(),accountId=>collections.get(accountId)?.collection,ledger,ECONOMY_VERSION,brackets);
  // The cutover (#1347 T1) opens from every stored account save, as the PostgreSQL store reads `account_collections`.
  const cutover=memoryEconomyCutover(ledger.cutover,()=>[...collections.keys()].map(id=>[id,saved(id)!.collection] as const),(a,p,b)=>progress.freeze(a,p,b),(a,p,c,at)=>quests.closeAtOpening(a,p,c,at),{
    stored:()=>[...collections].map(([id,s])=>[id,clone(s.collection)] as const),
    views:(accountId,ids)=>profileViews({ledger,achievements,matches},accountId,ids),
    issuedAt:id=>matches.issuedAt(id),
    // The rollback's writes (#1532): the next revision, and the written stats documents start new growth bases.
    write:(accountId,collection,keys,at)=>{const save=collections.get(accountId)!;collections.set(accountId,{collection:clone(collection),revision:save.revision+1});growthBases.set(accountId,serverWrittenBases(growthBases.get(accountId)??{},collection,keys,at));},
  });
  // Invite friends (#1703): the binding runs in `select`, the payout right after each ledger booking, never inside it.
  const referrals=memoryReferralBook({
    deviceState:id=>!rows.has(id)?'unknown':memberships.has(id)?'linked':'guest',
    entriesOf:id=>ledger.post(id,'',entries=>({result:entries})),
    post:ledger.post,
    economyLive:economyOn,
    collectionOf:id=>collections.get(id)?.collection,
    boardEntryOf:id=>{for(const [owner,entry]of boardEntries.entries())if(owner===id)return entry;return null;},
    fenced,
  },opts.referral);
  // At the settlement's booking time, as PostgreSQL's after-commit step pays (#1820), not at the store clock.
  ledger.onBooked((ids,at)=>{for(const id of ids)referrals.payoutNow(id,at);});
  /** Removes a device from every per-device map; `revoke` also fences its token and drops its membership (account deletion). */
  function dropDevice(hash:string,id:string,revoke:boolean):void {
    if(revoke){revokedHashes.add(hash);revokedDevices.add(id);memberships.delete(id);}
    devices.delete(hash);rows.delete(id);deviceCreatedAt.delete(id);deviceLastActive.delete(id);revisions.delete(id);referrals.dropDevice(id);
  }
  async function purgeOwned(intent:DeletionIntent):Promise<void> {
    await replays.deleteAllForAccount(intent.accountId);
    await boardEntries.deleteAllForAccount(intent.accountId);
    await matches.deleteAllForAccount(intent.accountId);
    await ledger.deleteAllForAccount(intent.accountId);
    await ratings.deleteAllForAccount(intent.accountId);
    await endings.deleteAllForAccount(intent.accountId);
    await quests.deleteAllForAccount(intent.accountId);
    await progress.deleteAllForAccount(intent.accountId);
    await tournaments.deleteAllForAccount(intent.accountId);
    await referrals.deleteAllForAccount(intent.accountId);
    for(const [hash,id]of devices)if(memberships.get(id)===intent.accountId||intent.deviceHashes.includes(hash)) {
      dropDevice(hash,id,true);
    }
    for(const hash of intent.deviceHashes)revokedHashes.add(hash);
    collections.delete(intent.accountId);growthBases.delete(intent.accountId);unpurged.delete(intent.accountId);
  }
  return {
    replays,
    boardEntries,
    matches,
    ledger,
    ratings,
    endings,
    leaderboard,
    quests,
    shop,
    achievements,
    tournaments,
    cutover,
    referrals,
    admin: {
      linkedDevices:accountId=>[...memberships].filter(([id,owner])=>owner===accountId&&rows.has(id)&&!fenced(accountId)).length,
      async devicesPerDay(at){
        const days=new Map<string,DeviceDay>();
        for(const id of rows.keys()){
          const created=deviceCreatedAt.get(id)!;
          if(fenced(memberships.get(id))||created<seriesStart(at)||created>at)continue;
          const day=utcDay(created),row=days.get(day)??{day,devices:0,guestDevices:0};
          row.devices++;if(!memberships.has(id))row.guestDevices++;days.set(day,row);
        }
        return [...days.values()];
      },
      async stats(at){
        const active=[...rows].filter(([id])=>!fenced(memberships.get(id)));
        const docs=active.flatMap(([,mine])=>[...mine.values()].map(r=>r.doc));
        const accountDocs=[...collections].filter(([id])=>!fenced(id)).flatMap(([,a])=>a.collection);
        return {devices:{guests:active.filter(([id])=>!memberships.has(id)).length,
          new7Days:active.filter(([id])=>inWindow(deviceCreatedAt.get(id)!,at,7)).length,
          new30Days:active.filter(([id])=>inWindow(deviceCreatedAt.get(id)!,at,30)).length},
          storage:{databaseBytes:null,documents:docs.filter(d=>d.body!==null).length,tombstones:docs.filter(d=>d.body===null).length,
          documentBytes:docs.reduce((n,d)=>n+docBytes(d),0),accountDocuments:accountDocs.filter(d=>d.body!==null).length,accountDocumentBytes:[...collections].filter(([id])=>!fenced(id)).reduce((n,[,a])=>n+Buffer.byteLength(JSON.stringify(a.collection)),0)}};
      },
    },
    deletions: {
      bindAuth(auth){deletionAuth=auth;},
      async delete(proof,grantHash,journal,hooks={}){
        if(!deletionAuth)throw new AccountSaveError('unauthorized');let authorized=false;
        try{await deletionAuth.run(proof,grantHash,async()=>{
          const intent={accountId:proof.accountId,deviceHashes:[...devices].filter(([,id])=>memberships.get(id)===proof.accountId).map(([hash])=>hash).sort()};
          unpurged.set(proof.accountId,intent);authorized=true;
          await journal.append(intent);await hooks.beforePurge?.();await hooks.beforePurgeCommit?.();await purgeOwned(intent);
        });await hooks.afterCommit?.();}
        catch(error){if(authorized)throw new DeletionPendingError(error);throw error;}
      },
      async reconcile(journal){
        const wait=deletionAuth?.wait();if(wait)await wait;
        const intents=await journal.read();for(const intent of unpurged.values()){await journal.append(intent);intents.push(intent);}
        for(const intent of intents){await purgeOwned(intent);deletionAuth?.purge(intent.accountId);}
      },
    },
    accounts: {
      bindSessionCheck(check) { sessionIsLive=check; },
      async authorize(proof,device) {
        const wait=deletionAuth?.wait();if(wait)await wait;
        authorize(proof,device);
      },
      async read(proof,device) {
        const wait=deletionAuth?.wait();if(wait)await wait;
        authorize(proof,device);
        return clone({account:saved(proof.accountId)??null,device:{collection:deviceCollection(device),revision:revisions.get(device)??0,linked:memberships.has(device)}});
      },
      async poll(proof,device,known) {
        const wait=deletionAuth?.wait();if(wait)await wait;
        authorize(proof,device);
        const account=collections.get(proof.accountId)?.revision??null,revision=revisions.get(device)??0,linked=memberships.has(device);
        if(account===known.account&&revision===known.device&&linked===known.linked)return {unchanged:true as const};
        return clone({account:saved(proof.accountId)??null,device:{collection:deviceCollection(device),revision,linked}});
      },
      async select(proof,device,selection,limits,fence) {
        const wait=deletionAuth?.wait();if(wait)await wait;
        authorize(proof,device);
        const account=saved(proof.accountId);
        const revision=account?.revision??0;
        assertRevision(revision,selection.accountRevision);assertRevision(revisions.get(device)??0,selection.deviceRevision);
        if(memberships.has(device)&&selection.choice==='local')throw new AccountSaveError('invalid-choice');
        const picked=selection.choice==='local'?selection.local:account?.collection;
        if(!picked)throw new AccountSaveError('invalid-choice');const chosen=fence?fence(picked):picked;checkCollectionQuota(chosen,limits);
        const bases=selection.choice==='local'?adoptAccountBases(chosen,proof.now()):growthBases.get(proof.accountId)??{};
        const result={collection:clone(chosen),revision:revision+1};
        // One online save: the guest docs of the joining device are not kept beside the account, whichever save won.
        referrals.bind(device,proof.accountId,proof.now(),![...memberships.values()].includes(proof.accountId));
        collections.set(proof.accountId,result);growthBases.set(proof.accountId,bases);rows.get(device)!.clear();memberships.set(device,proof.accountId);
        return clone(result);
      },
      async write(proof,device,sent,revision,limits,fence) {
        const wait=deletionAuth?.wait();if(wait)await wait;
        authorize(proof,device,true);const account=saved(proof.accountId);
        if(!account)throw new AccountSaveError('conflict');assertRevision(account.revision,revision);const collection=fence?fence(sent):sent;
        if(fencedNoChange(fence,collection,account.collection))return clone(account);
        checkCollectionQuota(collection,limits);
        const bases=nextAccountBases(growthBases.get(proof.accountId)??{},collection,proof.now());
        const result={collection:clone(collection),revision:revision+1};collections.set(proof.accountId,result);growthBases.set(proof.accountId,bases);return clone(result);
      },
    },
    async createDevice(secretHash, maxDevices, onCount) {
      if(revokedHashes.has(secretHash))throw new CloudDeletedError();
      if (maxDevices !== undefined && devices.size >= maxDevices) throw new QuotaError('device capacity reached');
      const id = `dev-${++deviceSerial}`;
      devices.set(secretHash, id);
      rows.set(id, new Map());
      deviceCreatedAt.set(id,now());deviceLastActive.set(id,now());
      onCount?.(devices.size);
      return id;
    },
    async expireUnusedDevices(inactiveBefore) {
      let n = 0;
      for (const [hash, id] of devices) {
        if (memberships.has(id) || deviceLastActive.get(id)! > inactiveBefore) continue;
        dropDevice(hash,id,false); n++;
      }
      return n;
    },
    async deviceBySecretHash(hash) {
      if(revokedHashes.has(hash))throw new CloudDeletedError();const id=devices.get(hash);
      if(id&&fenced(memberships.get(id)))throw new CloudUnavailableError();
      if(id&&!memberships.has(id))deviceLastActive.set(id,Math.max(deviceLastActive.get(id)!,now()));return id??null;
    },
    async upsert(deviceId, docs, quota, guard): Promise<StoreResult> {
      if(revokedDevices.has(deviceId))throw new CloudDeletedError();
      if(fenced(memberships.get(deviceId)))throw new CloudUnavailableError();
      if(memberships.has(deviceId))throw new AccountSaveError('account-linked');
      const mine = rows.get(deviceId)!;
      const res: StoreResult = { accepted: [], rejected: [] };
      const next = new Map(mine); // applied only if the whole push fits
      let count = mine.size, bytes = [...mine.values()].reduce((n, r) => n + docBytes(r.doc), 0);
      for (const d of docs) {
        const cur = next.get(d.key);
        if (cur && !wins(d, cur.doc)) { res.rejected.push(storedDoc(cur.doc)); continue; }
        const base = guard ? guard(d, cur?.base ?? null) : null;
        if (base === false) continue; // refused by the growth guard: the route reports it
        if (!cur) count++;
        bytes += docBytes(d) - (cur ? docBytes(cur.doc) : 0);
        next.set(d.key, { doc: d, seq: ++seq, ...(base ? { base } : {}) });
        res.accepted.push(d.key);
      }
      if (quota && (count > quota.maxDocs || bytes > quota.maxBytes)) throw new QuotaError('device quota exceeded');
      rows.set(deviceId, next);
      if(res.accepted.length)revisions.set(deviceId,(revisions.get(deviceId)??0)+1);
      return res;
    },
    async current(deviceId, keys) {
      const mine = rows.get(deviceId);
      return keys.flatMap(k => { const r = mine?.get(k); return r ? [storedDoc(r.doc)] : []; });
    },
    async since(deviceId, cursor, limit) {
      if(revokedDevices.has(deviceId))throw new CloudDeletedError();
      if(fenced(memberships.get(deviceId)))throw new CloudUnavailableError();
      if(memberships.has(deviceId))throw new AccountSaveError('account-linked');
      const hits = [...rows.get(deviceId)!.values()].filter(r => r.seq > cursor).sort((a, b) => a.seq - b.seq).slice(0, limit);
      return { docs: hits.map(r => storedDoc(r.doc)), cursor: hits.length ? hits[hits.length - 1]!.seq : cursor };
    },
  };
}
