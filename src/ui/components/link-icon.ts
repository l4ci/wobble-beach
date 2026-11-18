/**
 * Link icon for external references in running text (Credits). Line icon in the stroke of the mode icons
 * (24 px grid, `currentColor`, no fills). The anchor carries the accessible name, the drawing is decorative.
 */
const LINK_PATH = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';

/** `label` must say where the link leads; it is escaped here. `href` must be a fixed trusted URL. */
export function linkIcon(href: string, label: string): string {
  const name = label.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<a class="link-icon" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${name}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${LINK_PATH}</svg></a>`;
}
