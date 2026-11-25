import { expect } from 'vitest';
import { ROUTES } from '@wobble/shared/protocol';
import type { buildApp } from '../src/app';
import { login, type Account } from './match-http';

/** Signs `name` in and stores its collection with the live profiles `ids` (default `p1`), as the client's first save would. */
export async function heldAccount(app: Awaited<ReturnType<typeof buildApp>>, store: { createDevice(secretHash: string): Promise<unknown> }, token: () => string, name: string, ids: string[], now: number): Promise<Account & { id: string }> {
  const a = await login(app, store, token, name);
  const id = ((await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers: a.headers })).json() as { accountId: string }).accountId;
  const read = await app.inject({ method: 'GET', url: ROUTES.accountSavesRead.path, headers: a.headers });
  const docs = (ids.length ? ids : ['p1']).map(p => ({ key: `profile:${p}`, body: { id: p, name: 'A', color: 'Orange', ball: 'standard', ballEquipmentVersion: 2, country: '', skin: {}, inventory: [] }, updatedAt: now }));
  const res = await app.inject({ method: 'POST', url: ROUTES.accountSavesSelect.path, headers: { ...a.headers, 'content-type': 'application/json' },
    payload: JSON.stringify({ local: docs, accountRevision: 0, deviceRevision: (read.json() as { device: { revision: number } }).device.revision, choice: 'local' }) });
  expect(res.statusCode).toBe(200);
  return { ...a, id };
}
