import { wins } from '@wobble/shared';
import type { DocKey, DocStore, PushResult, SyncDoc } from './store';

interface Row { doc: SyncDoc; seq: number }

export function memoryStore(): DocStore {
  const devices = new Map<string, string>(); // secretHash -> deviceId
  const rows = new Map<string, Map<DocKey, Row>>(); // deviceId -> key -> row
  let seq = 0;
  return {
    async createDevice(secretHash) {
      const id = `dev-${devices.size + 1}`;
      devices.set(secretHash, id);
      rows.set(id, new Map());
      return id;
    },
    async deviceBySecretHash(hash) { return devices.get(hash) ?? null; },
    async upsert(deviceId, docs): Promise<PushResult> {
      const mine = rows.get(deviceId)!;
      const res: PushResult = { accepted: [], rejected: [] };
      for (const d of docs) {
        const cur = mine.get(d.key);
        if (cur && !wins(d, cur.doc)) { res.rejected.push(cur.doc); continue; }
        mine.set(d.key, { doc: d, seq: ++seq });
        res.accepted.push(d.key);
      }
      return res;
    },
    async since(deviceId, cursor, limit) {
      const hits = [...rows.get(deviceId)!.values()].filter(r => r.seq > cursor).sort((a, b) => a.seq - b.seq).slice(0, limit);
      return { docs: hits.map(r => r.doc), cursor: hits.length ? hits[hits.length - 1]!.seq : cursor };
    },
  };
}
