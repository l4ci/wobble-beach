import type { DeviceEnv } from './devices';
import type { TouchJump } from '../config/types';
import type { Bindings } from '../config/bindings';
import type { InputFrame } from '../sim/types';
import { IDLE } from '../sim/input-frame';

export type TiltPermission = 'needed' | 'granted' | 'denied';

// Mutierbarer Sammler je Spieler: die Listener schreiben hinein, `sample()` macht daraus pro Tick einen InputFrame
export type PlayerInput = { -readonly [K in keyof InputFrame]: InputFrame[K] };
export function newPlayerInput(): PlayerInput { return { ...IDLE }; }

export type InputSource = 'wasd' | 'arrows' | 'mouse' | 'gamepad' | 'touch' | 'tilt';
export type MenuAction = 'left' | 'right' | 'up' | 'down' | 'confirm' | 'back' | 'pause';
export type SourceInputs = Record<InputSource, [PlayerInput, PlayerInput]>;
export function newSourceInputs(): SourceInputs {
  return Object.fromEntries(['wasd', 'arrows', 'mouse', 'gamepad', 'touch', 'tilt'].map(source => [source, [newPlayerInput(), newPlayerInput()]])) as SourceInputs;
}
export function sourceInputs(core: { inputs: [PlayerInput, PlayerInput]; sources?: SourceInputs }, source: InputSource): [PlayerInput, PlayerInput] {
  return core.sources?.[source] ?? core.inputs;
}
export function clearInput(input: PlayerInput): void { Object.assign(input, newPlayerInput()); }

/**
 * Per player: the reaction menu's input. Parallel to `inputs`, never part of `PlayerInput`/`InputFrame`:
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

// Alles, was die Eingabeschicht von der Spiel-App braucht
export interface InputHost {
  env: DeviceEnv;
  /** Sprung per Touch (#131): Extra-Taste oder Stick nach oben; live gelesen */
  touchJump(): TouchJump;
  /** Touch-Layout (#344): fester Stick / Auto-Ausblenden; live gelesen */
  touchLayout(): { fixed: boolean; autoHide: boolean };
  /** Gerätweite Neigungssensibilität, bei jedem Poll live gelesen. */
  tiltSensitivity(): number;
  /** Rebound controls (#838); read live on every key event and pad poll. */
  bindings(): Readonly<Bindings>;
  canvas: HTMLCanvasElement;
  menuOpen(): boolean;
  tourHidden(): boolean;
  phase(): string;
  mode(): string;
  blobX(i: number): number;
  /** Wobble size factor of the match (#1693); omitted is 1. */
  blobSize?(): number;
  startOrRestart(): void;
  escape(): void;                       // Escape-Taste (Menü: eine Ebene zurück, sonst Pause)
  menuKey(e: KeyboardEvent): void;      // Tastaturnavigation im Menü
  menuAction?(action: MenuAction): void;
  pauseGame(): void;
  /** Explicit standard-pad Start press; other pause causes retain their input modality. */
  padPause?(): void;
  autoPause(): void;                    // Fenster/Tab verliert Fokus: pausiert, falls das Spiel läuft
  /** Purist mode turns the reaction triggers off; read live. Absent = on. */
  reactionsOn?(): boolean;
  gamepadActive?(active: boolean): void;   // ein Gamepad steuert (oder nicht mehr) eine Seite: Steuerungs-Hinweis umschalten
  tiltPermission?(state: TiltPermission): void;   // Neigungs-Berechtigung hat sich geändert (iOS: erteilt/verweigert)
  /** Scene callbacks receive canvas-local CSS pixels. */
  sceneClick(x: number, y: number): void;
  sceneFxAt(x: number, y: number, ground: boolean, pointerType?: string): void;
  /** Free main menu: click on the menu ball or blob 0 (Random reroll, #577). */
  menuSceneClick?(x: number, y: number): void;
}

export interface Side { stickId: number | null; ox: number; oy: number; jumpArmed: boolean; stickHeld: boolean; extra: Set<number | string>; downT: number; downX: number; downY: number; moved: boolean; dragId: number | null }
export function mkSide(): Side { return { stickId: null, ox: 0, oy: 0, jumpArmed: true, stickHeld: false, extra: new Set(), downT: 0, downX: 0, downY: 0, moved: false, dragId: null }; }

// Geteilter Zustand der Eingabemodule
export interface InputCore {
  host: InputHost;
  sources?: SourceInputs;
  resetSource?: Partial<Record<InputSource, () => void>>;
  resetAll?(): void;
  inputs: [PlayerInput, PlayerInput];
  /** Reaction menu input per player; absent in test fakes. */
  reactions?: ReactionIntents;
  sides: [Side, Side];
  sticks: [HTMLElement, HTMLElement];
  knobs: [HTMLElement, HTMLElement];
  /** Rein visueller Sprungknopf (#344); fehlt in Test-Fakes. */
  jumpBtn?: HTMLElement | null;
}

export interface InputApi {
  /** Einmal pro Tick: Snapshot beider Seiten, setzt die Flanke `jumpPressed` zurück. */
  sample(): readonly [InputFrame, InputFrame];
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
    state(): { connected: boolean; standard: boolean };
  };
}

/** Schmale Sicht der UI-Verdrahtung auf den Neigungs-Adapter. */
export interface TiltControl {
  /** Eine menschliche Seite wird per Neigung gesteuert (Berechtigung ggf. noch offen). */
  wanted(): boolean;
  permission(): TiltPermission;
  /** Aus einem Klick-Handler aufrufen (iOS verlangt eine Nutzergeste). */
  request(): Promise<boolean>;
  recalibrate(): void;
}
