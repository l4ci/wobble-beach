import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FILES = ['deploy/Caddyfile', 'deploy/caddy/wobble-beach.fun.caddy'];
const header = (file: string, name: string) =>
  new RegExp(`${name}\\s+"([^"]+)"`).exec(readFileSync(file, 'utf8'))?.[1];
const policy = (file: string) => header(file, 'Content-Security-Policy');
const hashOfInlineScript = (file: string) => {
  const body = /<script>([\s\S]*?)<\/script>/.exec(readFileSync(file, 'utf8'))?.[1];
  return `'sha256-${createHash('sha256').update(body!).digest('base64')}'`;
};

describe('enforced Content-Security-Policy', () => {
  const web = policy(FILES[0]);
  const edge = policy(FILES[1]);
  const dirs = Object.fromEntries(web!.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

  it('is set by the web container and the edge snippet with the same value', () => {
    expect(web).toBeTruthy();
    expect(edge).toBe(web);
  });

  it('is enforced, not report-only', () => {
    for (const f of FILES) expect(readFileSync(f, 'utf8')).not.toMatch(/Report-Only/);
  });

  it('allows only what the page loads: own scripts, Google Fonts, data: images, own origin and wss', () => {
    expect(dirs['style-src']).toEqual(["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']);
    expect(dirs['font-src']).toEqual(['https://fonts.gstatic.com']);
    expect(dirs['img-src']).toEqual(["'self'", 'data:']);
    expect(dirs['connect-src']).toEqual(["'self'", 'wss://wobble-beach.gg']);
    expect(dirs['frame-ancestors']).toEqual(["'none'"]);
  });

  it('allows scripts only from self and the hashes of the inline scripts in index.html and 404.html', () => {
    expect(dirs['script-src']).toEqual(["'self'", hashOfInlineScript('index.html'), hashOfInlineScript('public/404.html')]);
  });

  it('sets the extra security headers in both files', () => {
    for (const f of FILES) {
      expect(header(f, 'Permissions-Policy')).toMatch(/camera=\(\), microphone=\(\), geolocation=\(\)/);
      expect(readFileSync(f, 'utf8')).toMatch(/Cross-Origin-Opener-Policy\s+same-origin/);
    }
  });
});

describe('edge snippet request limits', () => {
  const snippet = readFileSync(FILES[1], 'utf8');
  const apiBlock = /handle_path \/api\/\* \{([\s\S]*?)\n\t\}/.exec(snippet)?.[1] ?? '';

  it('caps API request bodies at the proxy above the largest API body (3 MiB)', () => {
    expect(apiBlock).toMatch(/request_body\s*\{\s*max_size 4MB\s*\}/);
  });

  it('bounds dial and response header time but sets no read or write timeout that would cut a WebSocket', () => {
    expect(apiBlock).toMatch(/dial_timeout 5s/);
    expect(apiBlock).toMatch(/response_header_timeout 30s/);
    expect(apiBlock).not.toMatch(/\b(read_timeout|write_timeout|stream_timeout)\b/);
  });
});
