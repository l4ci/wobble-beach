import { raritiesOpened } from '../profile/settle';
import type { Rarity } from '../data/rarity';
import type { AchievementUnlock } from '../profile/achievements';
import type { RecentUnlocks } from '../profile/recent-unlocks';
import { levelFor } from '../profile/economy';
import { visibleFeatures } from '../profile/features';
import type { Profile } from '../config/types';
import type { AchievementIconId } from '../data/achievements';
import type { toast, GainIconId } from '../ui/components/toast';
import type { updateProfileButton } from '../ui/screens/profile';
import { SETS_ICON, categoryIcon } from '../ui/cosmetic-tiles';
import { itemLabel } from '../ui/item-label';
import { cosmeticSetKey } from '../ui/text-keys';
import { categoryOfItem } from '../profile/categories';
import { cosmeticById } from '../data/items';
import { unlockToastNote } from '../ui/labels';
import { t, withLateTexts } from '../i18n';
import { refusalMessage } from './purchase-refusal';
import type { BuyOutcome, NotBooked } from './economy-port';
import { uiSound } from '../audio/ui-sounds';

/**
 * What the player reads and hears after a profile action (toasts and their sounds), apart from the profile logic that decides
 * the outcome. The profile service passes outcomes in; nothing here changes the profile.
 */
/** The DOM-bound leaves the feedback reaches; wiring passes the real ones, tests pass fakes. */
export interface FeedbackPorts {
  toast: typeof toast;
  /** Redraws the profile button (level and progress bar); null xp hides the level. */
  profileButton: typeof updateProfileButton;
  /** The result of a finished match could not be saved. */
  resultNotSaved: () => void;
}

export function createProfileFeedback(S: Parameters<typeof visibleFeatures>[0], recentUnlocks: Pick<RecentUnlocks, 'record'>, ports: FeedbackPorts,
  /** The gold a reached tier really pays the profile (`EconomyPort.unlockGold`). */
  unlockGold: (profileId: string, u: AchievementUnlock) => number = (_, u) => u.gold) {
  const { toast } = ports;
  /** Purist mode: achievements still count, only the toast is dropped; the display (`show`) decides whether it appears. */
  function announceUnlocks(profileId: string, unlocks: readonly AchievementUnlock[]): void {
    recentUnlocks.record(profileId, unlocks.map(u => u.id));
    const show = () => visibleFeatures(S).achievements;
    // A paying tier names its reward (#1406); the text is read when the toast fires, so purist mode drops it then.
    for (const u of unlocks) {
      // Read now: the booking of the match that reached the tier drops the server's reply before the toast fires.
      const gold = unlockGold(profileId, u);
      const say = (title: string, sub: string): void => { toast({ gain: u.icon, title, sub, note: unlockToastNote(visibleFeatures(S).progression ? gold : 0), show, merge: { kind: `achievement-unlock:${profileId}` } }); };
      // The names are late texts (#3122), and the home screen can unlock one before they are there. Without them the toast says "Goals".
      setTimeout(() => { withLateTexts(() => { say(u.title, u.sub); }, () => { say(t('quests.title'), ''); }); }, 600);
    }
  }

  function announceRaritiesOpened(profileId: string, rarities: readonly Rarity[]): void {
    const show = () => visibleFeatures(S).progression;
    for (const rarity of rarities) setTimeout(() => toast({
      gain: SETS_ICON, title: t('rarity.unlocked', { name: t(`rarity.${rarity}`) }), sub: '', show,
      merge: { kind: `rarity-unlock:${profileId}:${rarity}` },
    }), 600);
  }
  /** A confirmed server match booking: its cached economy, never the frozen local XP. */
  function announceBookedRarities(profileId: string, xpBefore: number, xpAfter: number): void {
    announceRaritiesOpened(profileId, raritiesOpened(levelFor(xpBefore), levelFor(xpAfter)));
  }

  /** A command the server did not book, as the player reads it. Gold stays as it was. */
  function notBooked(sub: string, title = t('screens.shop.notBooked')): void {
    toast({ notice: 'mark:warning', title, sub, show: () => visibleFeatures(S).inventory });
  }
  const needsConnection = (sub = ''): void => notBooked(sub, t('screens.shop.needsConnection'));

  /** The confirmation of an achievement claim that paid `gold`; the icon is the achievement's. */
  function achievementClaimed(profileId: string, icon: AchievementIconId, name: string, gold: number): void {
    toast({ gain: icon, title: t('screens.ach.claimedTitle', { gold }), sub: name, show: () => visibleFeatures(S).achievements, sound: 'gold', merge: { kind: `gold-credit:${profileId}`, amount: gold, title: gold => t('screens.ach.claimedTitle', { gold }) } });
  }

  /**
   * The text of a refused quest claim (#1549 AC-3): each refusal says why; `unfinished` and an ended period are facts, so neither
   * asks to try again. An unknown answer reads as `other`, which may.
   */
  const questRefusal = (error: string) =>
    error === 'unfinished' ? 'quests.refused.unfinished' : error === 'unknown-quest' ? 'quests.refused.ended'
      : error === 'unknown-profile' ? 'quests.refused.profile' : 'quests.refused.other';
  /** The server did not book a quest claim: offline needs a connection, a refusal says why, anything else reads as not booked. */
  function questNotBooked(res: NotBooked): void {
    if (res.kind === 'offline') needsConnection(); else if (res.kind === 'refused') notBooked('', t(questRefusal(res.error))); else notBooked('');
  }

  /**
   * The message of a purchase that did not happen, the same for an item and a set (#1523): a refusal of the local check (`buy`/`buySet`
   * would throw there) and one of the server read alike (#1987); offline needs a connection, any other unbooked answer reads as not booked.
   */
  function shopNotBooked(res: NotBooked, sub: string): void {
    if (res.kind === 'offline') needsConnection(sub);
    else notBooked(sub, refusalMessage(res.kind === 'refused' ? res.error : '', res.kind === 'refused' ? res.level : undefined));
  }
  /** The player's feedback of a purchase, the same for an item and a set: tiers the write crossed, then the refusal or the confirmation with the icon of what was bought (`gain`, #1715). */
  function purchaseFeedback(p: Profile, out: BuyOutcome, sub: string, gain: GainIconId, bought?: () => void): boolean {
    if (out.kind === 'offline') { needsConnection(sub); return false; }
    announceUnlocks(p.id, out.unlocks);
    if (out.kind === 'refused') { notBooked(sub, refusalMessage(out.status.kind, out.status.kind === 'level' ? out.status.level : undefined)); return false; }
    if (out.kind === 'not-booked') { shopNotBooked(out.result, sub); return false; }
    bought?.();
    uiSound('purchase');   // refusals above sound through their warning toast (#2299)
    toast({ gain, title: t('screens.shop.toastBought'), sub, show: () => visibleFeatures(S).inventory, merge: { kind: `purchase:${p.id}` } });
    return true;
  }

  /** Purchase feedback for a shop item: the label and the icon of its category (#1715), read when the purchase starts. */
  function itemPurchase(id: string, item: NonNullable<ReturnType<typeof cosmeticById>>) {
    const sub = itemLabel(id), gain = categoryIcon(categoryOfItem(item));
    return (p: Profile, out: BuyOutcome, bought?: () => void): boolean => purchaseFeedback(p, out, sub, gain, bought);
  }
  /** Purchase feedback for a set: its name and the sets icon, read when the purchase starts. */
  function setPurchase(id: string) {
    const name = t(cosmeticSetKey(id));
    return (p: Profile, out: BuyOutcome): boolean => purchaseFeedback(p, out, name, SETS_ICON);
  }

  return { itemPurchase, setPurchase, profileButton: ports.profileButton, resultNotSaved: ports.resultNotSaved, announceUnlocks, announceRaritiesOpened, announceBookedRarities, notBooked, needsConnection, achievementClaimed, questNotBooked, purchaseFeedback };
}

export type ProfileFeedback = ReturnType<typeof createProfileFeedback>;
