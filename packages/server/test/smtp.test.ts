import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type TLSSocket } from 'node:tls';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadSmtpConfig, smtpMailer, type SmtpConfig } from '../src/mailer';
import { LANGS } from '../../../src/i18n/registry';

/** Read the actual delivered MIME part, independent of Nodemailer's random boundary. */
function mimePart(message: string, type: 'text/plain' | 'text/html'): string | undefined {
  const headers = message.split('\r\n\r\n')[0]!;
  const boundary = /boundary="([^"]+)"/i.exec(headers)?.[1];
  const part = (boundary ? message.split(`--${boundary}`) : [message]).find(part => part.includes(`Content-Type: ${type};`));
  if (!part) return undefined;
  const split = part.indexOf('\r\n\r\n');
  const body = part.slice(split + 4).replace(/\r\n$/, '');
  if (/Content-Transfer-Encoding: base64/i.test(part.slice(0, split))) return Buffer.from(body, 'base64').toString('utf8');
  return Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'binary').toString('utf8');
}

describe('223 production SMTP adapter with actual TLS SMTP receiver',()=>{
  const suffix=process.env.ROTA_DB_SUFFIX ?? 'w2';
  const testPort=Number(process.env.SMTP_TEST_PORT ?? (process.env.ROTA_PORT_BASE ? String(Number(process.env.ROTA_PORT_BASE)+2) : '0'));
  const dir=mkdtempSync(join(tmpdir(),`wobble-smtp-${suffix}-`));
  const sockets=new Set<TLSSocket>(); const messages:string[]=[];
  let config:SmtpConfig; let rejectAuth=false; let rejectSender=false;
  let server:ReturnType<typeof createServer>;
  beforeAll(async()=>{
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem'),'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{stdio:'ignore'});
    const cert=readFileSync(join(dir,'cert.pem'),'utf8');
    config={host:'localhost',port:0,secure:true,user:`test-${suffix}`,pass:`test-${suffix}`,from:'Wobble <noreply@example.com>',ca:cert};
    server=createServer({key:readFileSync(join(dir,'key.pem')),cert},socket=>{
      sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('error',()=>{});
      socket.setEncoding('utf8');socket.write('220 localhost ESMTP w2\r\n');let buffer='';let data=false;let message='';
      socket.on('data',chunk=>{
        buffer+=chunk;
        while(buffer.includes('\r\n')) {
          const i=buffer.indexOf('\r\n');const line=buffer.slice(0,i);buffer=buffer.slice(i+2);
          if(data) { if(line==='.') {data=false;messages.push(message);message='';socket.write('250 queued\r\n');}else message+=line+'\r\n';continue; }
          if(line.startsWith('EHLO')) socket.write('250-localhost\r\n250 AUTH PLAIN\r\n');
          else if(line.startsWith('AUTH')) socket.write(rejectAuth?'535 Authentication failed\r\n':'235 Authentication successful\r\n');
          else if(line.startsWith('MAIL FROM')) socket.write(rejectSender?'550 Sender rejected\r\n':'250 OK\r\n');
          else if(line.startsWith('RCPT TO')) socket.write('250 OK\r\n');
          else if(line==='DATA') {data=true;socket.write('354 Send message\r\n');}
          else if(line==='QUIT') {socket.end('221 Bye\r\n');}
          else socket.write('250 OK\r\n');
        }
      });
    });
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(testPort,resolve);});
    const address=server.address();
    if (!address || typeof address==='string') throw new Error('SMTP TCP address missing');
    config.port=address.port;
  });
  beforeEach(()=>{rejectAuth=false;rejectSender=false;messages.length=0;});
  afterAll(async()=>{for(const s of sockets)s.destroy();await new Promise<void>(r=>server.close(()=>r()));rmSync(dir,{recursive:true,force:true});});
  it('verifies TLS/auth and delivers actual sender, recipient and sign-in link',async()=>{
    const mailer=smtpMailer(config);try{await mailer.verify();await mailer.sendLogin('player@example.com','https://wobble-beach.gg/#account-token=secret-w2');
      expect(messages).toHaveLength(1);expect(messages[0]).toContain('To: player@example.com');expect(messages[0]).toContain('noreply@example.com');
      // Nodemailer may wrap long quoted-printable lines; decode their soft breaks.
      expect(messages[0]!.replace(/=\r\n/g,'').replace(/=3D/g,'=')).toContain('https://wobble-beach.gg/#account-token=secret-w2');
    }finally{mailer.close();}
  });
  it('puts the sign-in code next to the link in both languages, and never in a deletion mail',async()=>{
    const mailer=smtpMailer(config);try{
      await mailer.sendLogin('player@example.com','https://wobble-beach.gg/#account-token=secret-w2','login','048213');
      expect(messages[0]).toContain('Content-Type: multipart/alternative;');
      expect(mimePart(messages[0]!, 'text/plain')).toContain('048213');
      expect(mimePart(messages[0]!, 'text/html')).toContain('Fast am Strand!');
      expect(mimePart(messages[0]!, 'text/html')).toContain('Almost on the beach!');
      const login=messages[0]!.replace(/=\r\n/g,'').replace(/=3D/g,'=');
      expect(login).toContain('/#account-token=secret-w2');expect(login).toContain('048213');expect(login).toContain('Oder gib diesen Code');expect(login).toContain('Or enter this code');
      await mailer.sendLogin('player@example.com','https://wobble-beach.gg/#account-delete-token=secret-w2','delete','048213');
      expect(messages[1]).not.toContain('048213');
      expect(messages[1]).toContain('Content-Type: multipart/alternative;');
      expect(mimePart(messages[1]!, 'text/plain')).toContain('Konto-Löschung bestätigen');
      expect(mimePart(messages[1]!, 'text/html')).toContain('Konto löschen?');
      expect(mimePart(messages[1]!, 'text/html')).toContain('Delete your account?');
    }finally{mailer.close();}
  });
  it('dispatches public locales while preserving the bilingual de/en content', async () => {
    const content = (message: string) => {
      const [headers] = message.split('\r\n\r\n');
      return { subject: headers!.replace(/\r\n[ \t]+/g, ' ').split('\r\n').find(line => line.startsWith('Subject:')),
        text: mimePart(message, 'text/plain') };
    };
    const mailer = smtpMailer(config);
    try {
      const link = 'https://wobble-beach.gg/#account-token=locale-fixture';
      await mailer.sendLogin('player@example.com', link, 'login', '048213');
      const legacy = content(messages[0]!);
      for (const lang of LANGS) {
        await mailer.sendLogin('player@example.com', link, 'login', '048213', lang);
        const localized = content(messages.at(-1)!);
        expect(localized.subject).toBeTruthy();
        expect(localized.text).toContain(link);
        expect(localized.text).toContain('048213');
        if (lang === 'de' || lang === 'en') expect(localized).toEqual(legacy);
      }
    } finally { mailer.close(); }
  });
  it.each([['es', 'Confirma tu inicio'], ['it', 'Conferma il tuo accesso'], ['fr', 'Confirme ta connexion'], ['pl', 'Potwierdź logowanie'], ['tr', 'Girişini onayla'], ['da', 'Bekræft din login']] as const)('has translated login copy ready for unpublished %s', async (lang, phrase) => {
    const mailer = smtpMailer(config);
    try {
      const link = 'https://wobble-beach.gg/#account-token=locale-fixture';
      await mailer.sendLogin('player@example.com', link, 'login', '048213', lang);
      const body = messages[0]!.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/=\r\n/g, '');
      const text = Buffer.from(body.replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'binary').toString('utf8');
      expect(text).toContain(phrase);
      expect(text).toContain(link);
      expect(text).toContain('048213');
      expect(text).not.toContain('Confirm your sign-in');
    } finally { mailer.close(); }
  });
  it('sends purpose-specific deletion confirmation mail without implying that opening the link deletes data',async()=>{
    const mailer=smtpMailer(config);try{await mailer.sendLogin('player@example.com','https://wobble-beach.gg/#account-delete-token=secret-w2','delete');
      const text=messages[0]!.replace(/=\r\n/g,'').replace(/=3D/g,'=');
      expect(text).toContain('/#account-delete-token=secret-w2');expect(text).toContain('Opening the link does not delete anything');expect(text).toContain('Local copies remain');
      const encoded=messages[0]!.split('Subject: ')[1]!.split('\r\nMIME-Version:')[0]!.replace(/\r\n[ \t]+/g,'');
      const subject=encoded.replace(/=\?UTF-8\?([BQ])\?(.+?)\?=/gi,(_all,mode:string,word:string)=>mode.toUpperCase()==='B'?Buffer.from(word,'base64').toString('utf8'):Buffer.from(word.replace(/_/g,' ').replace(/=([0-9A-F]{2})/gi,(_m,hex:string)=>String.fromCharCode(Number.parseInt(hex,16))),'binary').toString('utf8'));
      expect(subject).toContain('Delete account');
    }finally{mailer.close();}
  });
  it('refuses untrusted TLS certificates',async()=>{const mailer=smtpMailer({...config,ca:undefined});try{await expect(mailer.verify()).rejects.toThrow();}finally{mailer.close();}expect(messages).toHaveLength(0);});
  it('surfaces SMTP authentication failure without delivering mail',async()=>{rejectAuth=true;const mailer=smtpMailer(config);try{await expect(mailer.verify()).rejects.toThrow();}finally{mailer.close();}expect(messages).toHaveLength(0);});
  it('verify does not mask sender rejection on actual send',async()=>{rejectSender=true;const mailer=smtpMailer(config);try{await mailer.verify();await expect(mailer.sendLogin('player@example.com','https://wobble-beach.gg/#account-token=secret-w2')).rejects.toThrow();}finally{mailer.close();}expect(messages).toHaveLength(0);});
  it('requires complete bounded SMTP configuration',()=>{
    expect(loadSmtpConfig({})).toBeUndefined();expect(()=>loadSmtpConfig({SMTP_HOST:'localhost'})).toThrow('SMTP_USER');
    expect(()=>loadSmtpConfig({SMTP_HOST:'localhost',SMTP_PORT:'0'})).toThrow('SMTP_PORT');
  });
});
