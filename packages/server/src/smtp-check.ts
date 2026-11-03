import { loadSmtpConfig, smtpMailer } from './mailer';
import { loadAuthPolicy } from './auth-config';
const config=loadSmtpConfig(process.env);
if (!config) throw new Error('SMTP configuration is required');
const [recipient,...extra]=process.argv.slice(2);
if (extra.length || (recipient && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient))) throw new Error('Usage: pnpm -F @wobble/server mail:check [controlled-test-recipient]');
const mailer=smtpMailer(config);
try {
  await mailer.verify(); console.log('SMTP TLS and authentication verified.');
  if(recipient) { await mailer.sendLogin(recipient,loadAuthPolicy(process.env).origin+'/#account-mail-test');console.log('Controlled test message accepted by SMTP server; confirm delivery in the recipient inbox.'); }
} catch { console.error('SMTP verification or test send failed. Check configured transport, credentials and sender.'); process.exitCode=1; }
finally { mailer.close(); }
