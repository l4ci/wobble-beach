import nodemailer from 'nodemailer';
import { FALLBACK_LANG, fallbackValue, type Lang } from '@wobble/shared/languages';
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

/** `code` is the 6-digit sign-in code that goes next to the link; deletion mails never carry one. */
export interface Mailer { sendLogin(email: string, link: string, purpose?: 'login' | 'delete', code?: string, lang?: Lang): Promise<void> }
export interface SmtpConfig { host: string; port: number; secure: boolean; user: string; pass: string; from: string; /** Optional trusted CA for private SMTP infrastructure; never disables verification. */ ca?: string }
export function loadSmtpConfig(env: Readonly<Record<string, string | undefined>>): SmtpConfig | undefined {
  if (!env.SMTP_HOST) return undefined;
  const port = Number(env.SMTP_PORT || '465');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SMTP_PORT must be in 1..65535');
  if (env.SMTP_SECURE && !['0','1'].includes(env.SMTP_SECURE)) throw new Error('SMTP_SECURE must be 0 or 1');
  for (const name of ['SMTP_USER','SMTP_PASS','SMTP_FROM']) if (!env[name]) throw new Error(`${name} is required`);
  if (/[\r\n]/.test(env.SMTP_FROM!)) throw new Error('SMTP_FROM must not contain newlines');
  return { host: env.SMTP_HOST, port, secure: env.SMTP_SECURE !== '0', user: env.SMTP_USER!, pass: env.SMTP_PASS!, from: env.SMTP_FROM! };
}
/** Certificate validation and encrypted transport are mandatory, including STARTTLS on port 587. */
export function smtpMailer(config: SmtpConfig): Mailer & { verify(): Promise<void>; close(): void } {
  const transport = nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure,
    requireTLS: true, auth: { user: config.user, pass: config.pass }, tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', ...(config.ca ? { ca: config.ca } : {}) },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, logger: false, debug: false });
  return {
    async verify() { await transport.verify(); },
    async sendLogin(email, link, purpose = 'login', code, lang = FALLBACK_LANG) {
      const loginCopy = fallbackValue(lang, code => LOGIN_COPIES[code as Lang])!;
      const info = await transport.sendMail({ from: config.from, to: email, subject: purpose==='delete'?'Wobble Beach – Konto löschen / Delete account':loginCopy.subject,
        text: purpose==='delete' ? `Konto-Löschung bestätigen / Confirm account deletion:\n${link}\n\nDer Link öffnet nur die Bestätigung. Erst die ausdrückliche Bestätigung löscht dein Konto und verknüpfte Anwendungs-Cloud-Sicherungen. Lokale Kopien bleiben. / Opening the link does not delete anything. Explicit confirmation deletes your account and linked application cloud saves. Local copies remain.\n\nNicht angefordert? Ignoriere diese Nachricht. / Ignore if not requested.` : loginCopy.text(link, code) });
      if (info.rejected?.length || !info.accepted?.length) throw new Error('SMTP recipient rejected');
    },
    close() { transport.close(); },
  };
}
