import nodemailer from 'nodemailer';
import { FALLBACK_LANG, fallbackValue, type Lang } from '@wobble/shared/languages';
import { loadAuthPolicy } from './auth-config';
interface LoginCopy { subject: string; text(link: string, code?: string): string }
const BILINGUAL_LOGIN: LoginCopy = { subject: 'Wobble Beach – Anmeldung / Sign in', text: (link, code) => `Bestätige deine Anmeldung / Confirm your sign-in:\n${link}\n${code ? `\nOder gib diesen Code im Browser ein, in dem du die Anmeldung angefordert hast / Or enter this code in the browser where you requested the sign-in:\n${code}\n` : ''}\nWenn du dies nicht angefordert hast, ignoriere diese Nachricht. / Ignore this message if you did not request it.` };
// Keep the existing bilingual content byte-identical; complete unpublished catalogues are ready for the fit/publish pass.
const LOGIN_COPIES = {
  de: BILINGUAL_LOGIN,
  en: BILINGUAL_LOGIN,
  es: { subject: 'Wobble Beach – Iniciar sesión', text: (link, code) => `Confirma tu inicio de sesión:\n${link}\n${code ? `\nO introduce este código en el navegador desde el que has solicitado iniciar sesión:\n${code}\n` : ''}\nSi no has solicitado esto, ignora este mensaje.` },
  it: { subject: 'Wobble Beach – Accedi', text: (link, code) => `Conferma il tuo accesso:\n${link}\n${code ? `\nOppure inserisci questo codice nel browser da cui hai richiesto l’accesso:\n${code}\n` : ''}\nSe non hai richiesto l’accesso, ignora questo messaggio.` },
  fr: { subject: 'Wobble Beach – Connexion', text: (link, code) => `Confirme ta connexion :\n${link}\n${code ? `\nOu saisis ce code dans le navigateur où tu as demandé la connexion :\n${code}\n` : ''}\nSi tu n’as pas demandé cette connexion, ignore ce message.` },
  pl: { subject: 'Wobble Beach – Logowanie', text: (link, code) => `Potwierdź logowanie:\n${link}\n${code ? `\nLub wpisz ten kod w przeglądarce, w której prosisz o zalogowanie:\n${code}\n` : ''}\nJeśli to nie twoja prośba o logowanie, zignoruj tę wiadomość.` },
  tr: { subject: 'Wobble Beach – Giriş', text: (link, code) => `Girişini onayla:\n${link}\n${code ? `\nYa da giriş istediğin tarayıcıya şu kodu gir:\n${code}\n` : ''}\nBunu sen istemediysen bu iletiyi yok say.` },
  da: { subject: 'Wobble Beach – Log ind', text: (link, code) => `Bekræft din login:\n${link}\n${code ? `\nEller skriv denne kode i den browser, hvor du bad om at logge ind:\n${code}\n` : ''}\nHvis du ikke har bedt om det, så ignorer denne besked.` },
} satisfies Record<Lang, LoginCopy>;

// Every dynamic value is escaped for both text and double-quoted HTML attributes.
function escapeHtml(value: string): string {
  const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, char => entities[char]!);
}
const BODY_FONT = "'Trebuchet MS',Verdana,Arial,sans-serif";
const TITLE_FONT = "Impact,'Arial Black',sans-serif";
const COPY_STYLE = `font:16px/1.5 ${BODY_FONT};color:#1d2340;text-align:center`;
function accountHtml(origin: string, link: string, purpose: 'login' | 'delete', code?: string): string {
  const href = escapeHtml(link);
  const deleting = purpose === 'delete';
  const section = (lang: 'de' | 'en') => {
    const de = lang === 'de';
    return `<p lang="${lang}" style="margin:0 0 2px;font:600 11px/1 ${BODY_FONT};letter-spacing:2px;color:#5e6b87;text-align:center">${de ? 'DE' : 'EN'}</p>
<h1 lang="${lang}" style="margin:4px 0 10px;font:26px/1.15 ${TITLE_FONT};color:#1d2340;text-align:center;letter-spacing:.5px">${de ? (deleting ? 'Konto löschen?' : 'Fast am Strand!') : (deleting ? 'Delete your account?' : 'Almost on the beach!')}</h1>
<p lang="${lang}" style="margin:0;${COPY_STYLE}">${de ? (deleting ? 'Du hast die Löschung deines Wobble-Beach-Kontos angefordert.' : 'Bestätige deine Anmeldung bei Wobble Beach:') : (deleting ? 'You asked to delete your Wobble Beach account.' : 'Confirm your sign-in to Wobble Beach:')}</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:18px auto"><tr><td style="background:${deleting ? '#a82615' : '#2f8cff'};border:3px solid #1d2340;border-radius:14px;box-shadow:0 4px 0 #1d2340"><a lang="${lang}" href="${href}" style="display:inline-block;padding:13px 30px;font:600 18px/1 ${BODY_FONT};color:#fff;text-decoration:none">${de ? (deleting ? 'Löschung prüfen' : 'Anmelden') : (deleting ? 'Review deletion' : 'Sign in')}</a></td></tr></table>
${deleting ? `<p lang="${lang}" style="margin:10px 0 0;font:14px/1.5 ${BODY_FONT};color:#1d2340;text-align:center;background:#fff7e0;border-radius:10px;padding:10px 12px">${de ? 'Der Link öffnet nur die Bestätigung. Erst die ausdrückliche Bestätigung löscht dein Konto und verknüpfte Cloud-Sicherungen. Lokale Kopien bleiben.' : 'Opening the link deletes nothing. Only your explicit confirmation deletes your account and linked cloud saves. Local copies remain.'}</p>` : code ? `<p lang="${lang}" style="margin:14px 0 4px;font:15px/1.5 ${BODY_FONT};color:#1d2340;text-align:center">${de ? 'Oder gib diesen Code im Browser ein, in dem du die Anmeldung angefordert hast:' : 'Or enter this code in the browser where you requested the sign-in:'}</p><table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:6px auto 4px"><tr><td style="background:#fff;border:3px dashed #1d2340;border-radius:12px;padding:10px 22px;font:28px/1 ${TITLE_FONT};letter-spacing:6px;color:#1d2340;overflow-wrap:anywhere">${escapeHtml(code)}</td></tr></table>` : ''}
<p lang="${lang}" style="margin:14px 0 0;font:13px/1.5 ${BODY_FONT};color:#5e6b87;text-align:center">${de ? (deleting ? 'Nicht angefordert? Ignoriere diese Mail, dein Konto bleibt.' : 'Nicht angefordert? Dann ignoriere diese Mail einfach.') : (deleting ? "Didn't ask for this? Ignore this email; your account stays." : "Didn't ask for this? Just ignore this email.")}</p>`;
  };
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f4d58a;padding:24px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:4px solid #1d2340;border-radius:22px;overflow:hidden">
<tr><td style="padding:0;line-height:0"><img src="${escapeHtml(origin)}/og-image.png" width="560" alt="Wobble Beach" style="display:block;width:100%;height:auto;border-bottom:4px solid #1d2340;font:24px/1.5 ${TITLE_FONT};color:#1d2340"></td></tr>
<tr><td style="padding:26px 26px 22px">${section('de')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px dashed #e9d09a;margin:26px 0"><tr><td></td></tr></table>${section('en')}</td></tr>
<tr><td style="background:#1d2340;padding:14px;font:13px/1.4 ${BODY_FONT};color:#fff;text-align:center">Wobble Beach · Beach-Volleyball im Browser · <a href="${escapeHtml(origin)}" style="color:#ffd21f">${escapeHtml(new URL(origin).host)}</a></td></tr>
</table></td></tr></table></body></html>`;
}

/** `code` is the 6-digit sign-in code that goes next to the link; deletion mails never carry one. */
export interface Mailer { sendLogin(email: string, link: string, purpose?: 'login' | 'delete', code?: string, lang?: Lang): Promise<void> }
export interface SmtpConfig { host: string; port: number; secure: boolean; user: string; pass: string; from: string; /** Validated PUBLIC_ORIGIN for the public mail image and footer. */ publicOrigin?: string; /** Optional trusted CA for private SMTP infrastructure; never disables verification. */ ca?: string }
export function loadSmtpConfig(env: Readonly<Record<string, string | undefined>>): SmtpConfig | undefined {
  if (!env.SMTP_HOST) return undefined;
  const port = Number(env.SMTP_PORT || '465');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be in 1..65535');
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
      const loginCopy = fallbackValue(lang, code => LOGIN_COPIES[code as Lang])!;
      const info = await transport.sendMail({ from: config.from, to: email, subject: purpose==='delete'?'Wobble Beach – Konto löschen / Delete account':loginCopy.subject,
        ...(purpose === 'delete' || loginCopy === BILINGUAL_LOGIN ? { html: accountHtml(origin, link, purpose, code) } : {}),
        text: purpose==='delete' ? `Konto-Löschung bestätigen / Confirm account deletion:\n${link}\n\nDer Link öffnet nur die Bestätigung. Erst die ausdrückliche Bestätigung löscht dein Konto und verknüpfte Anwendungs-Cloud-Sicherungen. Lokale Kopien bleiben. / Opening the link does not delete anything. Explicit confirmation deletes your account and linked application cloud saves. Local copies remain.\n\nNicht angefordert? Ignoriere diese Nachricht. / Ignore if not requested.` : loginCopy.text(link, code) });
      if (info.rejected?.length || !info.accepted?.length) throw new Error('SMTP recipient rejected');
    },
    close() { transport.close(); },
  };
}
