const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escapes `& < > " '` so a value can go into HTML text or a quoted attribute. */
export const escapeHtml = (value: unknown): string => String(value).replace(/[&<>"']/g, ch => ESC[ch] ?? ch);
