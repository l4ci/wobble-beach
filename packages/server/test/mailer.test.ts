import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGS } from '@wobble/shared/languages';
import { loadSmtpConfig, smtpMailer } from '../src/mailer';
import { describeMailError } from '../src/error-log';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn(async (_message: { subject: string; text: string; html?: string }) => ({ accepted: ['player@example.com'] })) }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail, close() {} }) } }));
const config = { host: 'smtp.example.com', port: 465, secure: true, user: 'user', pass: 'pass', from: 'beach@example.com' };

// Hand-written markers per language, independent of the copy table: a mail in one language holds none of the others.
const MARKERS = {
  de: { login: 'Fast am Strand!', delete: 'Konto löschen?', signOut: 'Andere Geräte abmelden?', subject: { login: 'Anmeldung', delete: 'Konto löschen', signOut: 'Andere Geräte abmelden' } },
  en: { login: 'Almost on the beach!', delete: 'Delete your account?', signOut: 'Sign out other devices?', subject: { login: 'Sign in', delete: 'Delete account', signOut: 'Sign out devices' } },
  es: { login: '¡Ya casi estás en la playa!', delete: '¿Eliminar tu cuenta?', signOut: '¿Cerrar otras sesiones?', subject: { login: 'Iniciar sesión', delete: 'Eliminar cuenta', signOut: 'Cerrar otras sesiones' } },
  it: { login: 'Quasi in spiaggia!', delete: 'Eliminare il tuo account?', signOut: 'Disconnettere gli altri?', subject: { login: 'Accedi', delete: 'Elimina account', signOut: 'Disconnetti dispositivi' } },
  fr: { login: 'Presque sur la plage !', delete: 'Supprimer ton compte ?', signOut: 'Déconnecter les autres ?', subject: { login: 'Connexion', delete: 'Supprimer le compte', signOut: 'Déconnecter les appareils' } },
  pl: { login: 'Prawie na plaży!', delete: 'Usunąć konto?', signOut: 'Wylogować inne urządzenia?', subject: { login: 'Logowanie', delete: 'Usuń konto', signOut: 'Wyloguj urządzenia' } },
  tr: { login: 'Plaja az kaldı!', delete: 'Hesabın silinsin mi?', signOut: 'Diğer cihazlardan çıkış?', subject: { login: 'Giriş', delete: 'Hesabı sil', signOut: 'Diğer cihazlardan çıkış' } },
  da: { login: 'Næsten på stranden!', delete: 'Slet din konto?', signOut: 'Log andre enheder ud?', subject: { login: 'Log ind', delete: 'Slet konto', signOut: 'Log enheder ud' } },
} as const;
const lastMail = () => sendMail.mock.calls.at(-1)![0];
const expectOnly = (lang: keyof typeof MARKERS, purpose: 'login' | 'delete' | 'signOut') => {
  const { subject, text, html } = lastMail();
  expect(subject).toBe(`Wobble Beach – ${MARKERS[lang].subject[purpose]}`);
  expect(html).toContain(MARKERS[lang][purpose]);
  expect(html).toContain(`<html lang="${lang}">`);
  expect(new Set([...html!.matchAll(/ lang="([a-z]+)"/g)].map(match => match[1]))).toEqual(new Set([lang]));
  for (const other of LANGS.filter(code => code !== lang)) {
    for (const marker of [MARKERS[other].login, MARKERS[other].delete, MARKERS[other].signOut]) {
      expect(html).not.toContain(marker);
      expect(text).not.toContain(marker);
    }
  }
  return { subject, text, html: html! };
};

describe('branded single-language mail', () => {
  beforeEach(() => sendMail.mockClear());

  it.each(LANGS)('sends the %s sign-in mail with subject, HTML card and text in that language only', async lang => {
    const mailer = smtpMailer(config);
    const link = 'https://wobble-beach.gg/#account-token=example&lang=x';
    await mailer.sendLogin('player@example.com', link, 'login', '048213', lang);
    const { text, html } = expectOnly(lang, 'login');
    expect(text).toContain(link);
    expect(text).toContain('048213');
    expect(html).toContain('href="https://wobble-beach.gg/#account-token=example&amp;lang=x"');
    expect(html).toContain('048213');
    expect(html).toContain('src="https://wobble-beach.gg/og-image.png"');
    expect(html).toContain('alt="Wobble Beach"');
    expect(html).toContain('Impact');
    expect(html).toContain('Trebuchet MS');
    expect(html).not.toMatch(/<style|<link|<script|<div|<hr|class=|https:\/\/fonts\./i);
    mailer.close();
  });

  it.each(LANGS)('sends the %s deletion mail in that language with the warning and no code', async lang => {
    const smtpConfig = loadSmtpConfig({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'user', SMTP_PASS: 'pass', SMTP_FROM: 'beach@example.com', PUBLIC_ORIGIN: 'https://beach.example' })!;
    const mailer = smtpMailer(smtpConfig);
    const link = 'https://beach.example/#account-delete-token=<a>&"x\'y';
    await mailer.sendLogin('player@example.com', link, 'delete', '048213', lang);
    const { text, html } = expectOnly(lang, 'delete');
    expect(text).toContain(link);
    expect(html).toContain('href="https://beach.example/#account-delete-token=&lt;a&gt;&amp;&quot;x&#39;y"');
    expect(html).toContain('src="https://beach.example/og-image.png"');
    expect(html).toContain('background:#a82615');
    expect(text).not.toContain('048213');
    expect(html).not.toContain('048213');
    expect(html).not.toContain('account-token=');
    mailer.close();
  });

  it.each(LANGS)('sends the %s code for signing out other devices in that language, without a link that acts', async lang => {
    const mailer = smtpMailer(config);
    await mailer.sendSignOutCode('player@example.com', '048213', lang);
    const { text, html } = expectOnly(lang, 'signOut');
    expect(text).toContain('048213');
    expect(html).toContain('048213');
    expect(text).not.toMatch(/https?:/);
    expect([...html.matchAll(/href="([^"]*)"/g)].map(m => m[1])).toEqual(['https://wobble-beach.gg']);
    mailer.close();
  });

  it('escapes the sign-out code and falls back to English', async () => {
    const mailer = smtpMailer(config);
    await mailer.sendSignOutCode('player@example.com', '<b>');
    expect(expectOnly('en', 'signOut').html).toContain('&lt;b&gt;');
    expect(lastMail().html).not.toContain('<b>');
    mailer.close();
  });

  it('keeps the deletion warning in text and HTML', async () => {
    const mailer = smtpMailer(config);
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-delete-token=t', 'delete', undefined, 'de');
    expect(lastMail().text).toContain('Erst die ausdrückliche Bestätigung löscht dein Konto');
    expect(lastMail().html).toContain('Erst die ausdrückliche Bestätigung löscht dein Konto');
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-delete-token=t', 'delete', undefined, 'en');
    expect(lastMail().text).toContain('Only your explicit confirmation deletes your account');
    expect(lastMail().html).toContain('Local copies remain.');
    mailer.close();
  });

  it('falls back to English for a mail without a language', async () => {
    const mailer = smtpMailer(config);
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-token=example', 'login', '048213');
    expectOnly('en', 'login');
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-delete-token=example', 'delete');
    expectOnly('en', 'delete');
    mailer.close();
  });

  it('escapes code content and omits the optional code instructions when absent', async () => {
    const mailer = smtpMailer(config);
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-token=example', 'login', '<b>"&\'', 'en');
    const html = sendMail.mock.calls[0]![0].html;
    expect(html).toContain('&lt;b&gt;&quot;&amp;&#39;');
    expect(html).not.toContain('<b>');
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-token=example', 'login', undefined, 'en');
    const withoutCode = sendMail.mock.calls[1]![0];
    expect(withoutCode.html).not.toContain('Or enter this code');
    expect(withoutCode.text).toBe('Confirm your sign-in to Wobble Beach:\nhttps://wobble-beach.gg/#account-token=example\n\nDidn\'t ask for this? Just ignore this email.');
    mailer.close();
  });

  it('uses the existing HTTPS origin policy for mail assets', () => {
    const env = { SMTP_HOST: 'smtp.example.com', SMTP_USER: 'user', SMTP_PASS: 'pass', SMTP_FROM: 'beach@example.com' };
    expect(loadSmtpConfig(env)).toMatchObject({ publicOrigin: 'https://wobble-beach.gg' });
    for (const publicOrigin of ['http://beach.example', 'https://beach.example/path', 'https://beach.example/?token=secret', 'javascript:alert(1)']) {
      expect(() => loadSmtpConfig({ ...env, PUBLIC_ORIGIN: publicOrigin })).toThrow('PUBLIC_ORIGIN');
      expect(() => smtpMailer({ ...config, publicOrigin })).toThrow('PUBLIC_ORIGIN');
    }
  });
});

it('3155 describes a mail fault by class, code, SMTP status and command only', () => {
  const fault = Object.assign(new Error('550 <p@example.com>'), { code: 'EENVELOPE', responseCode: 550, command: 'RCPT TO', response: 'p@example.com' });
  expect(describeMailError(fault)).toBe('Error [EENVELOPE] smtp=550 command=RCPT TO');
  expect(describeMailError(Object.assign(new Error('x'), { code: 'p@example.com', command: 'p@example.com' }))).toBe('Error');
  expect(describeMailError('p@example.com')).toBe('non-error value thrown');
});
