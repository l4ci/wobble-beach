import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import { clientKey } from '../client-ip';
import { previewCopy } from '../preview-copy';
import type { Limits } from '../config';
import type { Rooms } from '../rooms';

const ORIGIN = 'https://wobble-beach.gg';
const CODE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/**
 * `GET /preview?room=CODE`: a minimal HTML page with only the Open Graph and Twitter tags, for link-preview crawlers
 * (the web container's Caddy routes them here). Names the host of a live code room; anything else gets the generic challenge.
 */
export function previewRoutes(app: FastifyInstance, rooms: Rooms, limits: Limits): void {
  // The schema declares the query but must never reject it: a crawler always gets tags. `room` therefore also admits an
  // array (`?room=a&room=b`), which the handler's `typeof` check sends to the generic page.
  const schema = { querystring: { type: 'object', properties: { room: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] } }, additionalProperties: true } };
  // Keyed by client address alone (an IPv6 /64 counts as one), so a crawler cannot be told apart from a guesser; the cap is far above real link-unfurl traffic.
  const config = { rateLimit: { max: limits.previewPerMinutePerIp, timeWindow: '1 minute', keyGenerator: (req: { ip: string }) => `preview:${clientKey(req.ip)}` } };
  app.get('/preview', { schema, config }, async (req, reply) => {
    const query = req.query as { room?: unknown; path?: unknown };
    const raw = query.room;
    // Never reflect arbitrary query input into a public URL.
    const path = query.path === '/de/' || query.path === '/en/' ? query.path : '/';
    const code = typeof raw === 'string' ? raw.toUpperCase() : '';
    const valid = CODE.test(code);
    const copy = previewCopy(valid ? rooms.card(code) : null);
    const title = escapeHtml(copy.title);
    const description = escapeHtml(copy.description);
    const url = escapeHtml(`${ORIGIN}${path}${valid ? `?room=${code}` : ''}`);
    const locale = escapeHtml(copy.locale);
    const image = escapeHtml(`${ORIGIN}/og-image.png`);
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:locale" content="${locale}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${image}">
</head><body></body></html>
`;
    return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(html);
  });
}
