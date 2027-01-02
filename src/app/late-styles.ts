import { createCodeLoader } from '../ui/late-code';

/**
 * The styles of the late screens (#3046), as text: Vite's own loader does not ask again for a stylesheet that failed once, so a
 * retry would open the screen without them. A failed `import()` is asked for again by the next call.
 */
function styleSheet(text: () => Promise<string>): () => Promise<void> {
  const sheet = createCodeLoader(async () => {
    const css = await text(), style = document.createElement('style');
    style.textContent = css;
    document.head.append(style);
  });
  return () => sheet.load();
}

// Two files, so each stays under the size limit of a later part; one element, so their order is fixed.
export const loadLateStyles = styleSheet(async () => {
  const [{ default: collection }, { default: css }] = await Promise.all([import('../styles/late-collection.css?inline'), import('../styles/late.css?inline')]);
  return `${collection}\n${css}`;
});

/** The styles of the two result boards (#3259), loaded like the sheet above and asked for with the game view, before every match. */
export const loadResultStyles = styleSheet(async () => (await import('../styles/result.css?inline')).default);
