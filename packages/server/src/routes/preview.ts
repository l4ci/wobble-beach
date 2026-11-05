import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@wobble/shared';
import type { FastifyInstance } from 'fastify';
import { previewCopy } from '../preview-copy';
import type { Rooms } from '../rooms';

const ORIGIN = 'https://wobble-beach.gg';
const CODE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

/**
 * `GET /preview?room=CODE`: a minimal HTML page with only the Open Graph and Twitter tags, for link-preview crawlers
 * (the web container's Caddy routes them here). Names the host of a live code room; anything else gets the generic challenge.
 */
export function previewRoutes(app: FastifyInstance, rooms: Rooms): void {
  app.get('/preview', async (req, reply) => {
    const raw = (req.query as { room?: unknown }).room;
    const code = typeof raw === 'string' ? raw.toUpperCase() : '';
    const valid = CODE.test(code);
    const copy = previewCopy(valid ? rooms.card(code) : null);
    const title = escapeHtml(copy.title);
    const description = escapeHtml(copy.description);
    const url = `${ORIGIN}/${valid ? `?room=${code}` : ''}`;
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:locale" content="${copy.locale}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${ORIGIN}/og-image.png">
</head><body></body></html>
`;
    return reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(html);
  });
}
