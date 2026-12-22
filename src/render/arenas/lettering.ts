/** Whether the display font can paint now. Pictures that are painted once with lettering ask, so they can be painted again when it arrives. */
export function labelFontReady(): boolean {
  if (typeof document === 'undefined' || !document.fonts) return true;
  // WebKit answers `check` with true while a `font-display: swap` font still loads, so a loaded face must exist too.
  // The family has two files; only the one whose range starts at U+0 has the basic Latin letters, and a name with "Ł" can load latin-ext first.
  for (const face of document.fonts)
    if (face.status === 'loaded' && face.family.replace(/["']/g, '') === 'Luckiest Guy' && /U\+0+-/i.test(face.unicodeRange)) return document.fonts.check('16px "Luckiest Guy"');
  return false;
}
