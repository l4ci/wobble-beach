import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSmtpConfig, smtpMailer } from '../src/mailer';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn(async (_message: { text: string; html?: string }) => ({ accepted: ['player@example.com'] })) }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail, close() {} }) } }));
const config = { host: 'smtp.example.com', port: 465, secure: true, user: 'user', pass: 'pass', from: 'beach@example.com' };

describe('branded bilingual mail', () => {
  beforeEach(() => sendMail.mockClear());

  it('adds the approved HTML login card and keeps the existing text byte-identical', async () => {
    const mailer = smtpMailer(config);
    const link = 'https://wobble-beach.gg/#account-token=example&lang=de';
    await mailer.sendLogin('player@example.com', link, 'login', '048213');
    const message = sendMail.mock.calls[0]![0];
    expect(message.text).toBe('Bestätige deine Anmeldung / Confirm your sign-in:\nhttps://wobble-beach.gg/#account-token=example&lang=de\n\nOder gib diesen Code im Browser ein, in dem du die Anmeldung angefordert hast / Or enter this code in the browser where you requested the sign-in:\n048213\n\nWenn du dies nicht angefordert hast, ignoriere diese Nachricht. / Ignore this message if you did not request it.');
    expect(message.html).toContain('Fast am Strand!');
    expect(message.html).toContain('Almost on the beach!');
    expect(message.html).toContain('href="https://wobble-beach.gg/#account-token=example&amp;lang=de"');
    expect(message.html).toContain('048213');
    expect(message.html).toContain('src="https://wobble-beach.gg/og-image.png"');
    expect(message.html).toContain('alt="Wobble Beach"');
    expect(message.html).toContain('Impact');
    expect(message.html).toContain('Trebuchet MS');
    expect(message.html).not.toMatch(/<style|<link|<script|<div|<hr|class=|https:\/\/fonts\./i);
    mailer.close();
  });

  it('adds the deletion card with the configured public logo, escaped link, and unchanged text', async () => {
    const smtpConfig = loadSmtpConfig({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'user', SMTP_PASS: 'pass', SMTP_FROM: 'beach@example.com', PUBLIC_ORIGIN: 'https://beach.example' })!;
    const mailer = smtpMailer(smtpConfig);
    const link = 'https://beach.example/#account-delete-token=<a>&"x\'y';
    await mailer.sendLogin('player@example.com', link, 'delete', '048213');
    const message = sendMail.mock.calls[0]![0];
    expect(message.text).toBe('Konto-Löschung bestätigen / Confirm account deletion:\nhttps://beach.example/#account-delete-token=<a>&"x\'y\n\nDer Link öffnet nur die Bestätigung. Erst die ausdrückliche Bestätigung löscht dein Konto und verknüpfte Anwendungs-Cloud-Sicherungen. Lokale Kopien bleiben. / Opening the link does not delete anything. Explicit confirmation deletes your account and linked application cloud saves. Local copies remain.\n\nNicht angefordert? Ignoriere diese Nachricht. / Ignore if not requested.');
    expect(message.html).toContain('Konto löschen?');
    expect(message.html).toContain('Delete your account?');
    expect(message.html).toContain('Erst die ausdrückliche Bestätigung');
    expect(message.html).toContain('Only your explicit confirmation');
    expect(message.html).toContain('Lokale Kopien bleiben.');
    expect(message.html).toContain('Local copies remain.');
    expect(message.html).toContain('href="https://beach.example/#account-delete-token=&lt;a&gt;&amp;&quot;x&#39;y"');
    expect(message.html).toContain('src="https://beach.example/og-image.png"');
    expect(message.html).not.toContain('048213');
    expect(message.html).not.toContain('account-token=');
    mailer.close();
  });

  it('escapes code content and omits the optional code instructions when absent', async () => {
    const mailer = smtpMailer(config);
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-token=example', 'login', '<b>"&\'');
    const html = sendMail.mock.calls[0]![0].html;
    expect(html).toContain('&lt;b&gt;&quot;&amp;&#39;');
    expect(html).not.toContain('<b>');
    await mailer.sendLogin('player@example.com', 'https://wobble-beach.gg/#account-token=example');
    const withoutCode = sendMail.mock.calls[1]![0];
    expect(withoutCode.html).not.toContain('Oder gib diesen Code');
    expect(withoutCode.html).not.toContain('Or enter this code');
    expect(withoutCode.text).toBe('Bestätige deine Anmeldung / Confirm your sign-in:\nhttps://wobble-beach.gg/#account-token=example\n\nWenn du dies nicht angefordert hast, ignoriere diese Nachricht. / Ignore this message if you did not request it.');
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
