import { wins } from '@wobble/shared';
import { QuotaError, docBytes, type DocKey, type DocStore, type PushResult, type SyncDoc } from './store';

interface Row { doc: SyncDoc; seq: number }

export function memoryStore(): DocStore {
  const devices = new Map<string, string>(); // secretHash -> deviceId
  const rows = new Map<string, Map<DocKey, Row>>(); // deviceId -> key -> row
  let seq = 0;
  return {
    async createDevice(secretHash, maxDevices) {
      if (maxDevices !== undefined && devices.size >= maxDevices) throw new QuotaError('device capacity reached');
      const id = `dev-${devices.size + 1}`;
      devices.set(secretHash, id);
      rows.set(id, new Map());
      return id;
    },
    async deviceBySecretHash(hash) { return devices.get(hash) ?? null; },
    async upsert(deviceId, docs, quota): Promise<PushResult> {
      const mine = rows.get(deviceId)!;
      const res: PushResult = { accepted: [], rejected: [] };
      const next = new Map(mine); // applied only if the whole push fits
      let count = mine.size, bytes = [...mine.values()].reduce((n, r) => n + docBytes(r.doc), 0);
      for (const d of docs) {
        const cur = next.get(d.key);
        if (cur && !wins(d, cur.doc)) { res.rejected.push(cur.doc); continue; }
        if (!cur) count++;
        bytes += docBytes(d) - (cur ? docBytes(cur.doc) : 0);
        next.set(d.key, { doc: d, seq: ++seq });
        res.accepted.push(d.key);
      }
      if (quota && (count > quota.maxDocs || bytes > quota.maxBytes)) throw new QuotaError('device quota exceeded');
      rows.set(deviceId, next);
      return res;
    },
    async since(deviceId, cursor, limit) {
      const hits = [...rows.get(deviceId)!.values()].filter(r => r.seq > cursor).sort((a, b) => a.seq - b.seq).slice(0, limit);
      return { docs: hits.map(r => r.doc), cursor: hits.length ? hits[hits.length - 1]!.seq : cursor };
    },
  };
}
