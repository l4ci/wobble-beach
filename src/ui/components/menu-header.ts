import type { TextKey } from '../../i18n';

export interface MenuHeaderOptions {
  /** Id of the Back pill; `screenMeta().backButton` and Esc click it. */
  backId: string;
  /** Id of the title element; the screen sets its text when the title depends on state. Omit it when the card has its own heading (news). */
  titleId?: string;
  /** Static title key. Omit when the screen fills `titleId` itself. */
  title?: TextKey;
  /** Back label; "Back" on every card. */
  back?: TextKey;
}

/** Shared card header: top-left Back pill and a left-aligned title, sticky while the card scrolls. */
export function menuHeader(o: MenuHeaderOptions): string {
  const titleAttr = o.title ? ` data-i18n="${o.title}"` : '';
  const heading = o.titleId ? `<h2 id="${o.titleId}" class="mtitle"${titleAttr}></h2>` : '';
  return `<div class="mhead"><button id="${o.backId}" class="back btn" type="button" data-i18n="${o.back ?? 'screens.common.back'}"></button>${heading}</div>`;
}
