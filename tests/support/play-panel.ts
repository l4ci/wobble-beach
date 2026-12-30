import type { Locator, Page } from '@playwright/test';

/** Any page or preview frame that shows the PLAY panel. */
type Root = Pick<Page, 'locator'>;

/** The one event control in view: the button, or its board of a desktop's signpost (#3083), which only a player with a match has. */
export const EVENT_CONTROL = '#m-event:visible, #m-sign-event:visible';

/**
 * Shows the tab of a tile in the open PLAY panel (#3084) and returns the tile. The panel opens on the tab of the last match,
 * so a test names the tile it wants and never relies on the tab before it.
 */
export async function showTile(root: Root, selector: string): Promise<Locator> {
  const tile = root.locator(`#m-sub [role="tabpanel"] ${selector}`);
  const tab = root.locator(`#${await tile.evaluate(el => el.closest('[role="tabpanel"]')!.getAttribute('aria-labelledby')!)}`);
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
  return tile;
}

/** Presses a tile of the open PLAY panel, whatever its tab. */
export async function clickTile(root: Root, selector: string): Promise<void> {
  await (await showTile(root, selector)).click();
}
