import { appendFileSync, chmodSync, existsSync, readFileSync } from 'node:fs';
import { createVapidKeys } from './web-push';

/** `push:keys <env file>`: appends a new VAPID key pair to the file. The private key is never printed. */
const file = process.argv[2];
if (!file) { console.error('usage: push-keys <env file>'); process.exit(2); }
const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
// A new pair would silently end every stored subscription.
if (/^PUSH_VAPID_(PUBLIC|PRIVATE)_KEY=.+$/m.test(before)) { console.error(`${file} already has push keys; nothing changed.`); process.exit(1); }
const keys = createVapidKeys();
appendFileSync(file, `${before && !before.endsWith('\n') ? '\n' : ''}PUSH_VAPID_PUBLIC_KEY=${keys.publicKey}\nPUSH_VAPID_PRIVATE_KEY=${keys.privateKey}\n`, { mode: 0o600 });
chmodSync(file, 0o600);
console.log(`Push keys written to ${file}. Public key: ${keys.publicKey}`);
