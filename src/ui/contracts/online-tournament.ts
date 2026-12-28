import type { TourEnd, TourHow, TourPlaces, TourRoomRow, WatchLook } from '@wobble/shared/protocol';
import type { ChallengeRules } from '@wobble/shared/protocol';
import type { Tournament } from '../../tournament/model';

/** `new`: no room yet. `ended`: this player is out of the room, `reason` says why. */
export type CupPhase = 'new' | 'connecting' | 'room' | 'running' | 'over' | 'ended';
export interface CupPlayer { readonly id: number; readonly look: WatchLook; readonly guest: boolean; /** The connection stands. */ readonly on: boolean; readonly host: boolean; readonly me: boolean }
export interface CupSettings { readonly places: TourPlaces; readonly rules: ChallengeRules; /** Anybody finds the room in the list; absent: a private room. */ readonly open?: boolean }
/** What of it is on screen before the start: the open rooms, the form of a new one, or the room of this player. */
export type CupPage = 'list' | 'form' | 'room';
/** A room of others that waits for players. */
export type CupRoom = Readonly<Omit<TourRoomRow, 'rules'>> & { readonly rules: ChallengeRules };
export interface CupList {
  readonly state: 'loading' | 'ready' | 'failed';
  /** After a failed read still those of the last answer. */
  readonly rooms: readonly CupRoom[];
  /** This player may ask for a public room: signed in, on a server that has them, and not known to lack a profile there. */
  readonly canOpen: boolean;
  /** Whether the server has a profile it can show in the list; null for a guest and while the answer is missing. */
  readonly profile: boolean | null;
  /** Whether friends of this player find a private room in their list; null while the answer is missing. */
  readonly friendsSee: boolean | null;
}
export interface CupMatch {
  readonly st: 'wait' | 'ready' | 'live' | 'done';
  readonly ready: readonly [boolean, boolean];
  /** When a player who is not ready or not there loses it, on the clock of `now()`. */
  readonly until: number;
  readonly score: readonly [number, number];
  readonly sets: readonly [number, number];
  readonly how: TourHow | null;
  /** The repeat of a match without a clear result. */
  readonly again: boolean;
  /** This running match can be watched (#2895), or has no place left; absent for every other one. */
  readonly watch?: 'open' | 'full';
}
export interface CupView {
  readonly phase: CupPhase;
  /** `room` from the start on. */
  readonly page: CupPage;
  /** False while a lost connection is being restored. */
  readonly linked: boolean;
  /** `offline`: the server did not answer. */
  readonly reason: TourEnd | 'offline' | null;
  /** The part of the link that names the room. */
  readonly token: string | null;
  readonly settings: CupSettings;
  /** The player who opened the tournament, also after the start; null when this page never heard of one. */
  readonly owner: CupPlayer | null;
  readonly players: readonly CupPlayer[];
  /** Null before the start; `matches` has the order of `tour.order`. */
  readonly tour: Tournament | null;
  readonly matches: readonly CupMatch[];
  /** This page plays the running match of this player. */
  readonly playing: boolean;
  /** This player's match is over and its result waits for the server. */
  readonly told: boolean;
  /** Gold the server booked for this player's first place; null until it says so. */
  readonly prize: number | null;
  /** The players of this tournament can watch its matches (#2895); false where the server does not offer it. */
  readonly watchable: boolean;
}

/** A tournament between devices (#2892). One at a time; it lives on while the player looks at other screens. */
export interface CupUi {
  view(): CupView;
  now(): number;
  list(): CupList;
  /** Reads the list again when it is old; `force`: now, because the player asked. */
  refresh(force?: boolean): void;
  /** Shows the list or the form; a room this player holds stays. Without effect once the tournament runs. */
  go(page: 'list' | 'form'): void;
  create(settings: CupSettings): void;
  /** Goes to the room a link names; the room this page is in already stays. */
  join(token: string): void;
  change(settings: CupSettings): void;
  kick(id: number): void;
  ban(id: number): void;
  start(): void;
  ready(match: number): void;
  /** Watches a running match of the others; its close button leads back to the bracket. */
  watch(match: number): void;
  /** Before the start: gives the place back. While it runs: gives up for good. After it: forgets it. */
  leave(): void;
  retry(): void;
  /** From the end of a match back to the bracket. */
  back(): void;
  open(): void;
}
