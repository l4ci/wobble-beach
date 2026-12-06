import nodemailer from 'nodemailer';
import { detectLang, FALLBACK_LANG, type Lang } from '@wobble/shared/languages';
import { MAIL_COPIES, type MailCopy } from './mail-copy';
import { loadAuthPolicy } from './auth-config';
import { envInt } from './env-int';
// Every dynamic value is escaped for both text and double-quoted HTML attributes.
function escapeHtml(value: string): string {
  const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, char => entities[char]!);
}
const BODY_FONT = "'Trebuchet MS',Verdana,Arial,sans-serif";
const TITLE_FONT = "Impact,'Arial Black',sans-serif";
const COPY_STYLE = `font:16px/1.5 ${BODY_FONT};color:#1d2340;text-align:center`;
function accountHtml(origin: string, link: string, purpose: 'login' | 'delete', copy: MailCopy, lang: Lang, code?: string): string {
  const href = escapeHtml(link);
  const deleting = purpose === 'delete';
  const words = copy[purpose];
  const say = (text: string) => escapeHtml(text);
  const details = deleting
    ? `<p style="margin:10px 0 0;font:14px/1.5 ${BODY_FONT};color:#1d2340;text-align:center;background:#fff7e0;border-radius:10px;padding:10px 12px">${say(copy.delete.warning)}</p>`
    : code ? `<p style="margin:14px 0 4px;font:15px/1.5 ${BODY_FONT};color:#1d2340;text-align:center">${say(copy.login.codePrompt)}</p><table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:6px auto 4px"><tr><td style="background:#fff;border:3px dashed #1d2340;border-radius:12px;padding:10px 22px;font:28px/1 ${TITLE_FONT};letter-spacing:6px;color:#1d2340;overflow-wrap:anywhere">${escapeHtml(code)}</td></tr></table>` : '';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f4d58a;padding:24px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:4px solid #1d2340;border-radius:22px;overflow:hidden">
<tr><td style="padding:0;line-height:0"><img src="${escapeHtml(origin)}/og-image.png" width="560" alt="Wobble Beach" style="display:block;width:100%;height:auto;border-bottom:4px solid #1d2340;font:24px/1.5 ${TITLE_FONT};color:#1d2340"></td></tr>
<tr><td style="padding:26px 26px 22px"><h1 style="margin:4px 0 10px;font:26px/1.15 ${TITLE_FONT};color:#1d2340;text-align:center;letter-spacing:.5px">${say(words.heading)}</h1>
<p style="margin:0;${COPY_STYLE}">${say(words.lead)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:18px auto"><tr><td style="background:${deleting ? '#a82615' : '#2f8cff'};border:3px solid #1d2340;border-radius:14px;box-shadow:0 4px 0 #1d2340"><a href="${href}" style="display:inline-block;padding:13px 30px;font:600 18px/1 ${BODY_FONT};color:#fff;text-decoration:none">${say(words.button)}</a></td></tr></table>
${details}
<p style="margin:14px 0 0;font:13px/1.5 ${BODY_FONT};color:#5e6b87;text-align:center">${say(words.ignore)}</p></td></tr>
<tr><td style="background:#1d2340;padding:14px;font:13px/1.4 ${BODY_FONT};color:#fff;text-align:center">Wobble Beach · ${say(copy.tagline)} · <a href="${escapeHtml(origin)}" style="color:#ffd21f">${escapeHtml(new URL(origin).host)}</a></td></tr>
</table></td></tr></table></body></html>`;
}

/** The plain-text part repeats the card's lines in the same language; the link stays unescaped. */
function accountText(link: string, purpose: 'login' | 'delete', copy: MailCopy, code?: string): string {
  if (purpose === 'delete') return `${copy.delete.lead}\n${link}\n\n${copy.delete.warning}\n\n${copy.delete.ignore}`;
  return `${copy.login.lead}\n${link}\n${code ? `\n${copy.login.codePrompt}\n${code}\n` : ''}\n${copy.login.ignore}`;
}

/** The mail language from a request body: absent stays absent (the mailer falls back); anything else maps to a public language. */
export function requestedMailLang(raw: unknown): Lang | undefined {
  if (raw === undefined) return undefined;
  return detectLang(typeof raw === 'string' && raw.length <= 64 ? raw : undefined);
}

/** `code` is the 6-digit sign-in code that goes next to the link; deletion mails never carry one.
 * `lang` is the language the game showed; without one the mail is in the fallback language (no account stores one). */
export interface Mailer { sendLogin(email: string, link: string, purpose?: 'login' | 'delete', code?: string, lang?: Lang): Promise<void> }
export interface SmtpConfig { host: string; port: number; secure: boolean; user: string; pass: string; from: string; /** Validated PUBLIC_ORIGIN for the public mail image and footer. */ publicOrigin?: string; /** Optional trusted CA for private SMTP infrastructure; never disables verification. */ ca?: string }
export function loadSmtpConfig(env: Readonly<Record<string, string | undefined>>): SmtpConfig | undefined {
  if (!env.SMTP_HOST) return undefined;
  const port = envInt(env, 'SMTP_PORT', { min: 1, max: 65535, fallback: 465 });
  if (env.SMTP_SECURE && !['0','1'].includes(env.SMTP_SECURE)) throw new Error('SMTP_SECURE must be 0 or 1');
  for (const name of ['SMTP_USER','SMTP_PASS','SMTP_FROM']) if (!env[name]) throw new Error(`${name} is required`);
  if (/[\r\n]/.test(env.SMTP_FROM!)) throw new Error('SMTP_FROM must not contain newlines');
  return { host: env.SMTP_HOST, port, secure: env.SMTP_SECURE !== '0', user: env.SMTP_USER!, pass: env.SMTP_PASS!, from: env.SMTP_FROM!, publicOrigin: loadAuthPolicy({ PUBLIC_ORIGIN: env.PUBLIC_ORIGIN }).origin };
}
/** Certificate validation and encrypted transport are mandatory, including STARTTLS on port 587. */
export function smtpMailer(config: SmtpConfig): Mailer & { verify(): Promise<void>; close(): void } {
  const origin = loadAuthPolicy({ PUBLIC_ORIGIN: config.publicOrigin }).origin;
  const transport = nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure,
    requireTLS: true, auth: { user: config.user, pass: config.pass }, tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(config.ca ? { ca: config.ca } : {}) },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, logger: false, debug: false });
  return {
    async verify() { await transport.verify(); },
    async sendLogin(email, link, purpose = 'login', code, lang = FALLBACK_LANG) {
      const copy = MAIL_COPIES[lang];
      const info = await transport.sendMail({ from: config.from, to: email, subject: copy[purpose].subject,
        html: accountHtml(origin, link, purpose, copy, lang, purpose === 'login' ? code : undefined), text: accountText(link, purpose, copy, purpose === 'login' ? code : undefined) });
      if (info.rejected?.length || !info.accepted?.length) throw new Error('SMTP recipient rejected');
    },
    close() { transport.close(); },
  };
}
