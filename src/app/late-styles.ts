/**
 * The styles of the late screens (#3046), as text: Vite's own loader does not ask again for a stylesheet that failed once, so a
 * retry would open the screen without them. A failed `import()` is asked for again by the next call.
 */
let sheet: HTMLStyleElement | undefined;
export async function loadLateStyles(): Promise<void> {
  if (sheet) return;
  const { default: css } = await import('../styles/late.css?inline');
  if (sheet) return;
  sheet = document.createElement('style');
  sheet.textContent = css;
  document.head.append(sheet);
}

/** The styles of the two result boards (#3259), loaded like the sheet above and asked for with the game view, before every match. */
let resultSheet: HTMLStyleElement | undefined;
export async function loadResultStyles(): Promise<void> {
  if (resultSheet) return;
  const { default: css } = await import('../styles/result.css?inline');
  if (resultSheet) return;
  resultSheet = document.createElement('style');
  resultSheet.textContent = css;
  document.head.append(resultSheet);
}
