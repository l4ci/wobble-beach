/**
 * The first look in which a card does not scroll (#3260): `looks` go from the roomiest to the tightest, each a list of classes. A card
 * that is too long even for the tightest keeps the roomiest look that scrolls far: a scroll of a few pixels is the fault, a long one is not.
 */
export function fitLooks(el: HTMLElement, looks: readonly (readonly string[])[]): void {
  const all = [...new Set(looks.flat())];
  const apply = (look: readonly string[]): void => { for (const name of all) el.classList.toggle(name, look.includes(name)); };
  let long: readonly string[] | undefined;
  const top = el.scrollTop;   // a tighter look on the way is shorter and would move a player who has scrolled down
  for (const look of looks) {
    apply(look);
    const over = el.scrollHeight - el.clientHeight;
    if (!(over > 0)) { long = undefined; break; }
    if (over >= 20) long ??= look;
  }
  if (long) apply(long);
  el.scrollTop = top;
}
