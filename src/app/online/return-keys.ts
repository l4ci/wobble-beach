/** What proves to the other player that a page is the one that left: kept in the browser's own store, unreadable for scripts, and gone with the match (#2964). */
export interface ReturnKeys {
  put(c: RTCCertificate): Promise<boolean>;
  get(): Promise<RTCCertificate | null>;
  drop(): void;
}
/** One page at a time plays a match or takes one up again. `run` gets the lock at once or not at all. */
export interface ReturnLock {
  /** Null when another page holds it, or when the browser has no locks: then no match can be taken up again. */
  take(): Promise<(() => void) | null>;
  free(): Promise<boolean>;
}

const DB = 'wb-online', STORE = 'page', KEY = 'certificate';

export function browserReturnKeys(idb: IDBFactory | undefined = globalThis.indexedDB): ReturnKeys {
  const run = <T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => {
    if (!idb) { reject(new Error('no store')); return; }
    const open = idb.open(DB, 1);
    open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
    open.onerror = () => reject(open.error ?? new Error('store'));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(STORE, mode), req = ask(tx.objectStore(STORE));
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error('store')); };
      } catch (e) { db.close(); reject(e instanceof Error ? e : new Error('store')); }   // a browser that cannot keep a certificate
    };
  });
  return {
    put: c => run('readwrite', s => s.put(c, KEY)).then(() => true, () => false),
    get: () => run<RTCCertificate | undefined>('readonly', s => s.get(KEY)).then(c => (c && c.expires > Date.now() ? c : null), () => null),
    drop: () => { void run('readwrite', s => s.delete(KEY)).catch(() => {}); },
  };
}

const LOCK = 'wb.online-match';
export function browserReturnLock(locks: LockManager | undefined = globalThis.navigator?.locks): ReturnLock {
  return {
    take: () => new Promise(resolve => {
      if (!locks) { resolve(null); return; }
      locks.request(LOCK, { ifAvailable: true }, lock => {
        if (!lock) { resolve(null); return undefined; }
        return new Promise<void>(release => { resolve(release); });
      }).catch(() => resolve(null));
    }),
    free: async () => { try { return !!locks && !(await locks.query()).held?.some(l => l.name === LOCK); } catch { return false; } },
  };
}
