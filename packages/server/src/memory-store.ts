import type { AdminAccountName } from './admin-accounts';
import type { MemoryAuthState } from './auth-store';
import type { MatchConfig } from './config';
import type { MemoryAccountGuard } from './memory-account-guard';
import { storedDoc, storedCollection } from './stored-save';
import { memoryReplayStore } from './replay-store';
import { memoryBoardEntryStore } from './board-entry-store';
import { memoryMatchStore } from './match-store';
import { memoryLedgerStore, postEntries, firstWinImports } from './ledger';
import { careerEntriesOf, type CareerBooker } from './career';
import { memoryRatingStore } from './rating';
import { memoryEndingCounts } from './ending-counts';
import { memoryLeaderboardStore } from './leaderboard';
import { memoryPublicProfileStore } from './public-profile';
import { memoryFriendsStore } from './friends';
import { memoryFeedbackStore } from './feedback-store';
import { memoryPushStore } from './push-store';
import { memoryQuestStore } from './quest-ledger';
import { memoryShopStore } from './shop';
import { memoryAchievementClaimStore } from './achievement-claims';
import { memoryAchievementProgress } from './achievement-progress';
import { memoryBracketBook, memoryTournamentStore } from './tournaments';
import { liveEconomy, memoryEconomyCutover } from './economy-cutover';
import { ECONOMY_VERSION } from '@wobble/shared/match';
import { inWindow, seriesStart, utcDay, type AdminStore, type DeviceDay } from './admin-store';
import { carryOutfits, normalizeCollection, type AccountCollection, type AccountSave } from '@wobble/shared';
import { AccountSaveError, adoptAccountBases, fencedNoChange, nextAccountBases, type AccountBases, assertRevision, checkCollectionQuota } from './account-save-store';
import { planPush } from './doc-push';
import { DeletionPendingError } from './deletion-store';
import type { DeletionIntent } from './deletion-journal';
import { memoryReferralBook, type MemoryReferralBook, type ReferralDeps } from './referral-store';
import { ACCOUNT_OWNED, type AccountOwnedStore } from './account-owned';
import { QuotaError, CloudDeletedError, CloudUnavailableError, docBytes, type DocKey, type DocStore, type GrowthBase, type StoreResult, type SyncDoc } from './store';

interface Row { doc: SyncDoc; seq: number; base?: GrowthBase }

/** The memory doc store supplies account-page device counts and published names to the auth store, like PostgreSQL joins. */
export type MemoryDocStore = DocStore & { admin: AdminStore & { linkedDevices(accountId:string):number; publishedName(accountId:string):AdminAccountName }; referrals: MemoryReferralBook };

/** The memory doc store's options: the invite reward's config and code source (#1703). */
export interface MemoryStoreOptions {
  referral?: ReferralDeps;
  /** When the start mark came to this store (`neverPlayable`); absent: it always had it, as no ticket here is older than this process. */
  startMarkSince?: number;
}

/** `ledger`: tests fund balances through `post`. `config`: the match config shared by all economy consumers; kept by reference. */
export function memoryStore(now:()=>number=Date.now,ledger=memoryLedgerStore(),opts:MemoryStoreOptions={},config:Pick<MatchConfig,'economyLive'>={economyLive:false},auth?:Pick<MemoryAuthState,'isSessionLive'|'deletion'|'numberOf'>): MemoryDocStore {
  if('economyLive' in opts)throw new Error('memoryStore: pass the match config separately; economyLive is no longer an adapter option');
  const deviceLastActive=new Map<string,number>();
  const deviceCreatedAt=new Map<string,number>();
  const devices = new Map<string, string>(); // secretHash -> deviceId
  const rows = new Map<string, Map<DocKey, Row>>(); // deviceId -> key -> row
  let seq = 0;let deviceSerial=0;
  const revokedHashes=new Set<string>();const revokedDevices=new Set<string>();
  // The intents of deletions not yet purged, for `reconcile` to journal again; the fence is `fenced`, never this map.
  const unpurged=new Map<string,DeletionIntent>();const deletionAuth=auth?.deletion;
  /** The read-side deletion fence (#1665), shared at construction by `memoryWorld()`. */
  const fenced=(accountId:string|undefined):boolean=>accountId!==undefined&&!!deletionAuth?.fenced(accountId);
  const memberships = new Map<string,string>();
  const revisions = new Map<string,number>();
  const collections = new Map<string,AccountSave>();const growthBases = new Map<string,AccountBases>();
  const sessionIsLive = auth?.isSessionLive ?? (() => false);
  const clone = <T>(value:T):T => JSON.parse(JSON.stringify(value)) as T;
  const saved = (accountId:string):AccountSave|undefined => {const save=collections.get(accountId);return save?{...save,collection:storedCollection(save.collection)}:undefined;};
  // The order of test/store-authorization-contract.ts, as the PostgreSQL store checks it (#1509). A revoked device has
  // no rows and answers `unauthorized`; HTTP answers 410 for it before any store call.
  // Start the operation in the same synchronous step as authorization after any deletion wait.
  const guard:MemoryAccountGuard=async(proof,device,run,linked=false)=>{
    // Queue reentrant calls behind the current operation, even when no deletion is running.
    await deletionAuth?.wait();
    if(fenced(proof.accountId))throw new CloudUnavailableError();
    if(!sessionIsLive(proof.sessionHash,proof.accountId,proof.now())) throw new AccountSaveError('unauthorized');
    if(!rows.has(device)) throw new AccountSaveError('unauthorized');
    const owner=memberships.get(device);
    if(owner && owner!==proof.accountId) throw new AccountSaveError('account-linked');
    if(linked && !owner) throw new AccountSaveError('device-unlinked');
    return run();
  };
  function deviceCollection(device:string):AccountCollection {
    const collection=normalizeCollection([...rows.get(device)!.values()].map(r=>r.doc));
    if(!collection)throw new Error('invalid stored device collection');return collection;
  }
  const replays=memoryReplayStore(guard);
  // `ratings` is declared below; the check reads it only when a publish changes the country.
  const boardEntries=memoryBoardEntryStore(guard,id=>ratings.ranked(id));
  const ratings=memoryRatingStore(guard);
  const endings=memoryEndingCounts();
  const leaderboard=memoryLeaderboardStore(guard,{ratings:mode=>ratings.all(mode),entries:()=>boardEntries.entries(),fenced});
  // `progress` is declared below; the source reads it only when a profile is read.
  const publicProfiles=memoryPublicProfileStore({entries:()=>boardEntries.entries(),ratings:mode=>ratings.all(mode),balance:(a,p)=>ledger.balance(a,p),progress:(a,p)=>progress.read(a,p),fenced});
  // `matches` is declared below; the source reads it only when a list or relation is read.
  const friends=memoryFriendsStore({entries:()=>boardEntries.entries(),balance:(a,p)=>ledger.balance(a,p),fenced,number:id=>auth?.numberOf(id)??null,headToHead:(a,others)=>matches.headToHead(a,others)});
  const quests=memoryQuestStore(ledger,accountId=>collections.get(accountId)?.collection,ECONOMY_VERSION,guard);
  const progress=memoryAchievementProgress(opts.startMarkSince);
  ledger.bindFirstWinReceipt((a,p)=>progress.read(a,p).baseline?.stats.firstWinGold===true);
  const brackets=memoryBracketBook();
  // The one economy-live rule (#1822) that career gold and the invite reward's payout ask.
  const economyOn=():boolean=>liveEconomy(config.economyLive,()=>ledger.cutover.epoch()!==null);
  // Career gold (#1725): booked only while the economy is live; the receipt pays an opponent once.
  const career:CareerBooker={book:(accountId,profileId,earned,at)=>{
    if(!economyOn())return;
    ledger.post(accountId,profileId,(entries,balance)=>postEntries(undefined,entries,balance,
      careerEntriesOf(accountId,profileId,earned,entries.filter(e=>e.source==='career'&&e.profileId===profileId).map(e=>e.ticketId),at)));
  }};
  const matches=memoryMatchStore(guard,accountId=>collections.get(accountId)?.collection,{ledger,ratings,endings,quests,progress,career,
    // At the settlement's booking time, as PostgreSQL's after-commit step pays (#1820), not at the store clock.
    referral:(ids,at)=>{for(const id of ids)referrals.payoutNow(id,at);}},brackets,fenced);
  const achievements=memoryAchievementClaimStore(guard,accountId=>collections.get(accountId)?.collection,ledger,ECONOMY_VERSION,progress,
    // `referrals` is declared below; read only when a claim or the reward view asks.
    (a,p)=>({tours:brackets.wonBy(a,p),invites:referrals.invited(a),rematch:matches.rematched(a)?1:0}));
  const shop=memoryShopStore(guard,accountId=>collections.get(accountId)?.collection,ledger,ECONOMY_VERSION);
  const tournaments=memoryTournamentStore(matches,guard,accountId=>collections.get(accountId)?.collection,ledger,ECONOMY_VERSION,brackets,{live:economyOn,fenced},opts.startMarkSince);
  // The cutover (#1347 T1) opens from every stored account save, as the PostgreSQL store reads `account_collections`.
  const cutover=memoryEconomyCutover(ledger.cutover,()=>[...collections.keys()].map(id=>[id,saved(id)!.collection] as const),(a,p,b)=>progress.freeze(a,p,b),(a,p,c,at)=>quests.closeAtOpening(a,p,c,at));
  // Invite friends (#1703): the binding runs in `select`, the payout as the closing's last effect (`referral`, #2239).
  const referrals=memoryReferralBook({
    deviceState:id=>!rows.has(id)?'unknown':memberships.has(id)?'linked':'guest',
    entriesOf:id=>ledger.post(id,'',entries=>({result:entries})),
    post:ledger.post,
    economyLive:economyOn,
    collectionOf:id=>collections.get(id)?.collection,
    boardEntryOf:id=>{for(const [owner,entry]of boardEntries.entries())if(owner===id)return entry;return null;},
    fenced,
  },opts.referral);
  const feedback=memoryFeedbackStore(id=>{for(const [owner,entry]of boardEntries.entries())if(owner===id)return entry.name;return null;});
  const push=memoryPushStore();
  /** Removes a device from every per-device map; `revoke` also fences its token and drops its membership (account deletion). */
  function dropDevice(hash:string,id:string,revoke:boolean):void {
    if(revoke){revokedHashes.add(hash);revokedDevices.add(id);memberships.delete(id);}
    devices.delete(hash);rows.delete(id);deviceCreatedAt.delete(id);deviceLastActive.delete(id);revisions.delete(id);referrals.dropDevice(id);
  }
  // Every store of the one purge registry (#2003); the type keeps this map and ACCOUNT_OWNED in step.
  const owned:Record<AccountOwnedStore,{deleteAllForAccount(accountId:string):Promise<void>|void}>={replays,boardEntries,matches,ledger,ratings,endings,quests,progress,tournaments,referrals,friends,feedback,push};
  async function purgeOwned(intent:DeletionIntent):Promise<void> {
    for(const {store}of ACCOUNT_OWNED)await owned[store].deleteAllForAccount(intent.accountId);
    for(const [hash,id]of devices)if(memberships.get(id)===intent.accountId||intent.deviceHashes.includes(hash)) {
      dropDevice(hash,id,true);
    }
    for(const hash of intent.deviceHashes)revokedHashes.add(hash);
    collections.delete(intent.accountId);growthBases.delete(intent.accountId);unpurged.delete(intent.accountId);
  }
  return {
    economy:config,
    replays,
    boardEntries,
    matches,
    ledger,
    ratings,
    endings,
    leaderboard,
    publicProfiles,
    quests,
    shop,
    achievements,
    tournaments,
    cutover,
    referrals,
    friends,
    feedback,
    push,
    admin: {
      publishedName:accountId=>{
        if(fenced(accountId))return {};
        for(const [id,entry,,publicId] of boardEntries.entries())if(id===accountId&&entry.name!==null)return {name:entry.name,publicId,hidden:entry.hidden};
        return {};
      },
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
      botMatchesPerDay: at => matches.botMatchesPerDay(at),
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
      async authorize(proof,device) {
        return guard(proof,device,()=>{});
      },
      async read(proof,device) {
        return guard(proof,device,()=>{
          return clone({account:saved(proof.accountId)??null,device:{collection:deviceCollection(device),revision:revisions.get(device)??0,linked:memberships.has(device)}});
        });
      },
      async poll(proof,device,known) {
        return guard(proof,device,()=>{
          const account=collections.get(proof.accountId)?.revision??null,revision=revisions.get(device)??0,linked=memberships.has(device);
          if(account===known.account&&revision===known.device&&linked===known.linked)return {unchanged:true as const};
          return clone({account:saved(proof.accountId)??null,device:{collection:deviceCollection(device),revision,linked}});
        });
      },
      async select(proof,device,selection,limits,fence) {
        return guard(proof,device,()=>{
          const account=saved(proof.accountId);
          const revision=account?.revision??0;
          assertRevision(revision,selection.accountRevision);assertRevision(revisions.get(device)??0,selection.deviceRevision);
          if(memberships.has(device)&&selection.choice==='local')throw new AccountSaveError('invalid-choice');
          const picked=selection.choice==='local'?carryOutfits(selection.local,account?.collection??[]):account?.collection;
          if(!picked)throw new AccountSaveError('invalid-choice');const chosen=fence?fence(picked):picked;checkCollectionQuota(chosen,limits);
          const bases=selection.choice==='local'?adoptAccountBases(chosen,proof.now()):growthBases.get(proof.accountId)??{};
          const result={collection:clone(chosen),revision:revision+1};
          // One online save: the guest docs of the joining device are not kept beside the account, whichever save won.
          // Only a guest/local selection imports a receipt; ordinary shadow writes can precede their verified result.
          if(selection.choice==='local')for(const e of firstWinImports(proof.accountId,chosen,proof.now())) {
            ledger.post(proof.accountId,e.profileId,entries=>({result:undefined,...(entries.some(r=>r.profileId===e.profileId&&r.source==='first-win')?{}:{entries:[e]})}));
          }
          referrals.bind(device,proof.accountId,proof.now(),![...memberships.values()].includes(proof.accountId));
          collections.set(proof.accountId,result);growthBases.set(proof.accountId,bases);rows.get(device)!.clear();memberships.set(device,proof.accountId);
          return clone(result);
        });
      },
      async write(proof,device,sent,revision,limits,fence) {
        return guard(proof,device,()=>{
          const account=saved(proof.accountId);
          if(!account)throw new AccountSaveError('conflict');assertRevision(account.revision,revision);const known=carryOutfits(sent,account.collection),collection=fence?fence(known):known;
          if(fencedNoChange(fence,collection,account.collection))return clone(account);
          checkCollectionQuota(collection,limits);
          const bases=nextAccountBases(growthBases.get(proof.accountId)??{},collection,proof.now());
          const result={collection:clone(collection),revision:revision+1};collections.set(proof.accountId,result);growthBases.set(proof.accountId,bases);return clone(result);
        },true);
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
      // A device expired after this request authenticated is gone, as in Postgres: 410, not a TypeError (500).
      const mine = rows.get(deviceId);
      if(!mine)throw new CloudDeletedError();
      const limits = quota && { limits: quota, totals: { count: mine.size, bytes: [...mine.values()].reduce((n, r) => n + docBytes(r.doc), 0) } };
      // Throws QuotaError before any write, so a refused push stores none of it.
      const { result, writes } = planPush(docs, k => { const r = mine.get(k); return r && { doc: r.doc, base: r.base ?? null }; }, limits, guard);
      for (const [k, w] of writes) mine.set(k, { doc: w.doc, seq: ++seq, ...(w.base ? { base: w.base } : {}) });
      if(result.accepted.length)revisions.set(deviceId,(revisions.get(deviceId)??0)+1);
      return result;
    },
    async current(deviceId, keys) {
      const mine = rows.get(deviceId);
      return keys.flatMap(k => { const r = mine?.get(k); return r ? [storedDoc(r.doc)] : []; });
    },
    async since(deviceId, cursor, limit) {
      if(revokedDevices.has(deviceId))throw new CloudDeletedError();
      if(fenced(memberships.get(deviceId)))throw new CloudUnavailableError();
      if(memberships.has(deviceId))throw new AccountSaveError('account-linked');
      const mine = rows.get(deviceId);
      if(!mine)throw new CloudDeletedError();
      const hits = [...mine.values()].filter(r => r.seq > cursor).sort((a, b) => a.seq - b.seq).slice(0, limit);
      return { docs: hits.map(r => storedDoc(r.doc)), cursor: hits.length ? hits[hits.length - 1]!.seq : cursor };
    },
  };
}
