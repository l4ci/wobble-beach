import { clipPlayerName } from '@wobble/shared/protocol';
import { equippedBall } from '../../data/balls';
import { COLOR_NAMES } from '../../data/colors';
import { countryCode } from '../../data/countries';
import { defaultSkinRef } from '../../config/skin';
import { t } from '../../i18n';
import type { HandshakeHost } from '../../net/handshake';
import type { Cosmetics } from '../../net/protocol';
import { levelFor, shownEconomy } from '../../profile/economy';
import type { Rng } from '../../sim/rng';
import type { AppState } from '../../game/state';

/** Invite achievement: the host's token, the guest's own id for hashing, and the host's record of a link-joined guest. */
export interface InviteDeps { token(): string | null; guestId(): string | null; record(hash: string): void }

export interface CosmeticsPorts {
  /** The session `own` reads: the profile, or the typed name and chosen colour of a guest session. Read live. */
  session: Pick<AppState['session'], 'profile' | 'playerNames' | 'playerColor' | 'stats'>;
  /** The one non-simulation random source: a random colour, a seed. */
  rng: Rng;
  invite?: InviteDeps;
  /** The server's booked gold and XP of a profile while its economy is live (#1983): the level sent to the opponent. Absent: local. */
  serverEconomy?(profileId: string): { gold: number; xp: number } | null;
  /** The public profile id of the signed-in account's board profile (#2365): sent only while that profile plays. Absent: none. */
  publicIdOf?(profileId: string): string | null;
}

export interface OnlineCosmetics {
  /** The profile of this device, or the typed name and chosen colour of a guest session. */
  own(): Cosmetics;
  /** The host's invite token, if it has one. */
  inviteOffer(): string | undefined;
  /** The guest's side of the invite: only a guest that came through the room link, and has a profile, answers. */
  linkJoinOf(viaLink: boolean): { profileId: string } | undefined;
  /** The host records the guest that joined through its invite link. */
  countLinkJoin(host: HandshakeHost): void;
  newSeed(): number;
}

export function createCosmetics(ports: CosmeticsPorts): OnlineCosmetics {
  const { session: S, rng, invite } = ports;
  return {
    own() {
      const p = S.profile;
      const name = clipPlayerName(p?.name ?? S.playerNames[0]) || t('menu.player');
      const choice = p?.color ?? S.playerColor;
      const color = choice === 'random' ? COLOR_NAMES[Math.floor(rng.next() * COLOR_NAMES.length)] : choice;
      const skin = p?.skin ?? defaultSkinRef();
      const publicId = p ? ports.publicIdOf?.(p.id) ?? null : null;
      const level = p ? levelFor(shownEconomy(ports.serverEconomy?.(p.id), S.stats[p.id]).xp) : null;
      return { ball: equippedBall(p), name, color, skin: { id: skin.id, parts: [...skin.parts] }, country: p ? countryCode(p.country, 'XX') : 'XX', level, ...(publicId ? { publicId } : {}) };
    },
    inviteOffer: () => invite?.token() ?? undefined,
    linkJoinOf(viaLink) { const id = viaLink ? invite?.guestId() : null; return id ? { profileId: id } : undefined; },
    countLinkJoin(host) { const h = host.linkJoin(); if (h) invite?.record(h); },
    newSeed: () => Math.floor(rng.next() * 0x100000000),
  };
}
