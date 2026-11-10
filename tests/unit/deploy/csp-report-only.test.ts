import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FILES = ['deploy/Caddyfile', 'deploy/caddy/wobble-beach.fun.caddy'];
const HEADER = /Content-Security-Policy-Report-Only\s+"([^"]+)"/;
const policy = (file: string) => HEADER.exec(readFileSync(file, 'utf8'))?.[1];

describe('report-only Content-Security-Policy', () => {
  const web = policy(FILES[0]);
  const edge = policy(FILES[1]);

  it('is set by the web container and the edge snippet with the same value', () => {
    expect(web).toBeTruthy();
    expect(edge).toBe(web);
  });

  it('never ships as an enforcing header', () => {
    for (const f of FILES) {
      expect(readFileSync(f, 'utf8')).not.toMatch(/Content-Security-Policy\s+"(?![^"]*frame-ancestors)/);
    }
  });

  it('allows only what the page loads: own scripts, Google Fonts, data: images, own origin and wss', () => {
    const dirs = Object.fromEntries(web!.split(';').map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
    expect(dirs['script-src']).toEqual(["'self'"]);
    expect(dirs['style-src']).toEqual(["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']);
    expect(dirs['font-src']).toEqual(['https://fonts.gstatic.com']);
    expect(dirs['img-src']).toEqual(["'self'", 'data:']);
    expect(dirs['connect-src']).toEqual(["'self'", 'wss://wobble-beach.gg']);
  });
});
