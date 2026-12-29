/**
 * Chromium on Linux rounds each letter to whole pixels, which makes Fredoka up to 15 % wider than on a Mac. Without that
 * rounding the letter widths of the second gate machine (`pnpm gate --remote`) fit the layout checks. Empty elsewhere.
 */
export const LINUX_FONT_ARGS = process.platform === 'linux' ? ['--font-render-hinting=none'] : [];
