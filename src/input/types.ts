import type { TouchLayout } from '../config/touch-layout';
import type { ControlHit } from './pointer-model';
import type { DeviceEnv } from './devices';
import type { AttachMoves, MovesInput } from './moves-port';
import type { PadInfo, PadState } from './gamepad';
import type { PadFallbackFacts, PadLossState } from '../profile/player-slots';
import type { TouchJump } from '../config/types';
import type { Bindings } from '../config/bindings';
import type { TeamSeats } from '../config/team';
import type { InputFrame, PerPlace } from '../sim/types';
import type { CreateTeamInput } from './team-port';
import { IDLE } from '../sim/input-frame';

export type TiltPermission = 'needed' | 'granted' | 'denied';

// Mutable collector per player: the listeners write into it, `sample()` turns it into an InputFrame per tick
export type PlayerInput = { -readonly [K in keyof InputFrame]: InputFrame[K] };
export function newPlayerInput(): PlayerInput { return { ...IDLE }; }

export type InputSource = 'wasd' | 'arrows' | 'mouse' | 'gamepad' | 'touch' | 'tilt';
export type MenuAction = 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back' | 'pause';
export type SourceInputs = Record<InputSource, [PlayerInput, PlayerInput]>;
export function newSourceInputs(): SourceInputs {
  return Object.fromEntries(['wasd', 'arrows', 'mouse', 'gamepad', 'touch', 'tilt'].map(source => [source, [newPlayerInput(), newPlayerInput()]])) as SourceInputs;
}
export function sourceInputs(core: { sources: SourceInputs }, source: InputSource): [PlayerInput, PlayerInput] {
  return core.sources[source];
}
export function clearInput(input: PlayerInput): void { Object.assign(input, newPlayerInput()); }

/**
 * Per player: the reaction menu's input. Parallel to `sources`, never part of `PlayerInput`/`InputFrame`:
 * the sim, lockstep and replays do not know it. `aim` is a unit-range vector (screen axes, y down), `pick` a direct slot (touch).
 * Releasing (`held` false) with a slot sends it; `cancelReaction` clears the aim first, so the release sends nothing.
 */
export interface ReactionIntent { held: boolean; aim: { x: number; y: number }; pick: number | null; /** Set by a release; the app consumes it. Keeps a press and release between two frames from getting lost. */ released: boolean }
export type ReactionIntents = [ReactionIntent, ReactionIntent];
export function newReactionIntent(): ReactionIntent { return { held: false, aim: { x: 0, y: 0 }, pick: null, released: false }; }
export function cancelReaction(r: ReactionIntent): void { r.aim.x = 0; r.aim.y = 0; r.pick = null; r.held = false; r.released = false; }
export function openReaction(r: ReactionIntent): void { r.aim.x = 0; r.aim.y = 0; r.pick = null; r.held = true; r.released = false; }
/** The trigger is let go: the aim stays for the app, which sends the slot it points at. */
export function releaseReaction(r: ReactionIntent): void { if (r.held) { r.held = false; r.released = true; } }

// Everything the input layer needs from the game app
export interface InputHost {
  env: DeviceEnv;
  /** Touch jump (#131): extra button or stick up; read live */
  touchJump(): TouchJump;
  /** Touch layout (#344): fixed stick / auto-hide; read live */
  touchLayout(): { fixed: boolean; autoHide: boolean };
  /** Own places of the controls on this device; absent: the standard places. */
  touchPlaces?(): TouchLayout;
  /** Device-wide tilt sensitivity, read live on every poll. */
  tiltSensitivity(): number;
  /** Rebound controls (#838); read live on every key event and pad poll. */
  bindings(): Readonly<Bindings>;
  /** Saved pad side claim (#2571): the pad model name per side; absent until the first claim. */
  padClaims?(): readonly [string, string] | undefined;
  /** The jump button of a gamepad went down in a menu (1 = the first one); true = the press is used up (#3000). */
  padJump?(pad: number): boolean;
  /** A claimed pad was lost, came back or could not be matched in a local match (#2573): the pause screen redraws its pad line. */
  padLostChanged?(): void;
  canvas: HTMLCanvasElement;
  menuOpen(): boolean;
  tourHidden(): boolean;
  phase(): string;
  mode(): string;
  blobX(i: number): number;
  /** Wobble size factor of the match (#1693); omitted is 1. */
  blobSize?(): number;
  startOrRestart(): void;
  escape(): void;                       // Escape key (menu: one level back, else pause)
  menuKey(e: KeyboardEvent): void;      // keyboard navigation in the menu
  menuAction?(action: MenuAction): void;
  /** A result board over the court takes the pad (#3259): whether one is on top, and with an action, runs it there. */
  resultBoard?(action?: MenuAction): boolean;
  pauseGame(): void;
  /** Explicit standard-pad Start press; other pause causes retain their input modality. */
  padPause?(): void;
  /** Any fresh button press of any pad, before and besides its own job (#2300: it skips the result board's XP bar). */
  padPress?(): void;
  autoPause(): void;                    // window/tab loses focus: pauses if the game is running
  /** Purist mode turns the reaction triggers off; read live. Absent = on. */
  reactionsOn?(): boolean;
  gamepadActive?(active: boolean): void;   // a gamepad steers a side (or no longer does): switch the controls hint
  tiltPermission?(state: TiltPermission): void;   // tilt permission changed (iOS: granted/denied)
  /** One click into the scene, in canvas-local CSS pixels: secrets, Random rerolls and click effects in a single call. */
  sceneClick(x: number, y: number, click: SceneClick): (() => void) | void;
}

/** How a scene click came in. */
export interface SceneClick {
  /** Sand and water may react (puffs, splashes). */
  ground: boolean;
  pointerType?: string;
  /** The press may turn out to be a tap on the figure of the arena (#2943): `sceneClick` then returns its answer, to be called at the end of the tap. */
  figure?: boolean;
  /** Free main menu (#577): a click on the menu ball or blob 0 rerolls a Random pick; no secrets count. */
  menu?: boolean;
}

export interface Side {
  /** The held control is the cross (#3247), at size `k`, with these arrows up or down. */
  cross?: boolean; k?: number; down?: boolean;
  /** Counts the presses of the down arrow that may dive, so one more than before is a new one. */
  downs?: number;
  stickId: number | null; ox: number; oy: number; jumpArmed: boolean; stickHeld: boolean; extra: Set<number | string>; downT: number; downX: number; downY: number; moved: boolean; dragId: number | null }
export function mkSide(): Side { return { stickId: null, ox: 0, oy: 0, jumpArmed: true, stickHeld: false, extra: new Set(), downT: 0, downX: 0, downY: 0, moved: false, dragId: null }; }

/** Where a tap counts and where the controls stand (#3247), see `touch-places.ts`. */
export type TouchOwner = 'move' | 'jump' | 'crouch' | 'react';
export interface TouchPlaces {
  /** Only a control itself takes a tap. */
  active(): boolean;
  /** The control at a point in client px; undefined while the wide areas apply. */
  hit(x: number, y: number): ControlHit | undefined;
  /** The same with Crouch and Reactions: the control a tap belongs to. */
  owner(x: number, y: number): TouchOwner | null | undefined;
  /** Puts the saved places on the controls; cheap when nothing changed. */
  sync(): void;
}
// Shared state of the input modules
export interface InputCore {
  host: InputHost;
  /** Per source and player: what each device writes; `sample()` merges them. */
  sources: SourceInputs;
  resetSource: Partial<Record<InputSource, () => void>>;
  resetAll?(): void;
  /** Reaction menu input per player; absent in test fakes. */
  reactions?: ReactionIntents;
  sides: [Side, Side];
  sticks: [HTMLElement, HTMLElement];
  knobs: [HTMLElement, HTMLElement];
  /** Purely visual jump button (#344); absent in test fakes. */
  jumpBtn?: HTMLElement | null;
  /** Controls of the playtest moves (#2982), once a playtest installed them. */
  moves?: MovesInput;
  /** Absent in test fakes. */
  places?: TouchPlaces;
}

export interface InputApi {
  /** Once per tick: snapshot of both sides, or of four places in a team match (#3000); resets the `jumpPressed` edge. */
  sample(): Readonly<PerPlace<InputFrame>>;
  /** Installs the controls of the playtest moves (#2982), once. */
  installMoves(attach: AttachMoves, on: () => boolean): void;
  /** Installs the input of four places (#3000), once. */
  installTeam(create: CreateTeamInput, seats: () => TeamSeats | null, moves: () => boolean): void;
  look: { x: number; y: number };
  /** The reaction menu input per local player; the app turns it into sends. */
  reactions: ReactionIntents;
  poll(): void;
  resetAll(): void;
  tilt: TiltControl;
  /** Gamepad rebinding (#838): capture the next fresh standard-pad press; `state` tells the UI whether a pad can be bound. */
  pad: {
    /** Menu actions only, without live input sampling or tilt polling. */
    pollMenu(): void;
    capture(onButton: (index: number) => void, onCancel: () => void): () => void;
    /** Side claim (#2571), see `PadAdapter.claim` and `assign`. */
    claim(onPad: (pad: PadInfo) => void, onCancel: () => void, live?: () => boolean): () => void;
    assign(side: 0 | 1, index: number): void;
    /** Match start (#2572), see `PadAdapter.fallback`. */
    fallback(): PadFallbackFacts | null;
    /** Pad lost in a local match (#2573), see `PadAdapter.lost`. */
    lost(): readonly [PadLossState | null, PadLossState | null];
    state(): PadState;
  };
}

/** Narrow view of the UI wiring onto the tilt adapter. */
export interface TiltControl {
  /** A human side is steered by tilt (permission possibly still pending). */
  wanted(): boolean;
  permission(): TiltPermission;
  /** Call from a click handler (iOS requires a user gesture). */
  request(): Promise<boolean>;
  recalibrate(): void;
}
