import type { DeviceEnv } from './devices';
import type { TouchJump } from '../config/types';
import type { InputFrame } from '../sim/types';

export type TiltPermission = 'needed' | 'granted' | 'denied';

// Mutierbarer Sammler je Spieler: die Listener schreiben hinein, `sample()` macht daraus pro Tick einen InputFrame
export type PlayerInput = { -readonly [K in keyof InputFrame]: InputFrame[K] };
export function newPlayerInput(): PlayerInput { return { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null }; }

export type InputSource = 'wasd' | 'arrows' | 'mouse' | 'gamepad' | 'touch' | 'tilt';
export type SourceInputs = Record<InputSource, [PlayerInput, PlayerInput]>;
export function newSourceInputs(): SourceInputs {
  return Object.fromEntries(['wasd', 'arrows', 'mouse', 'gamepad', 'touch', 'tilt'].map(source => [source, [newPlayerInput(), newPlayerInput()]])) as SourceInputs;
}
export function sourceInputs(core: { inputs: [PlayerInput, PlayerInput]; sources?: SourceInputs }, source: InputSource): [PlayerInput, PlayerInput] {
  return core.sources?.[source] ?? core.inputs;
}
export function clearInput(input: PlayerInput): void { Object.assign(input, newPlayerInput()); }

// Alles, was die Eingabeschicht von der Spiel-App braucht
export interface InputHost {
  env: DeviceEnv;
  /** Sprung per Touch (#131): Extra-Taste oder Stick nach oben; live gelesen */
  touchJump(): TouchJump;
  /** Touch-Layout (#344): fester Stick / Auto-Ausblenden; live gelesen */
  touchLayout(): { fixed: boolean; autoHide: boolean };
  /** Gerätweite Neigungssensibilität, bei jedem Poll live gelesen. */
  tiltSensitivity(): number;
  canvas: HTMLCanvasElement;
  menuOpen(): boolean;
  tourHidden(): boolean;
  phase(): string;
  mode(): string;
  blobX(i: number): number;
  startOrRestart(): void;
  escape(): void;                       // Escape-Taste (Menü: eine Ebene zurück, sonst Pause)
  menuKey(e: KeyboardEvent): void;      // Tastaturnavigation im Menü
  pauseGame(): void;
  autoPause(): void;                    // Fenster/Tab verliert Fokus: pausiert, falls das Spiel läuft
  gamepadActive?(active: boolean): void;   // ein Gamepad steuert (oder nicht mehr) eine Seite: Steuerungs-Hinweis umschalten
  tiltPermission?(state: TiltPermission): void;   // Neigungs-Berechtigung hat sich geändert (iOS: erteilt/verweigert)
  /** Scene callbacks receive canvas-local CSS pixels. */
  sceneClick(x: number, y: number): void;
  sceneFxAt(x: number, y: number, ground: boolean, pointerType?: string): void;
  /** Free main menu: click on the menu ball or blob 0 (Random reroll, #577). */
  menuSceneClick?(x: number, y: number): void;
}

export interface Side { stickId: number | null; ox: number; oy: number; jumpArmed: boolean; stickHeld: boolean; extra: Set<number | string>; downT: number; downX: number; moved: boolean; dragId: number | null }
export function mkSide(): Side { return { stickId: null, ox: 0, oy: 0, jumpArmed: true, stickHeld: false, extra: new Set(), downT: 0, downX: 0, moved: false, dragId: null }; }

// Geteilter Zustand der Eingabemodule
export interface InputCore {
  host: InputHost;
  sources?: SourceInputs;
  resetSource?: Partial<Record<InputSource, () => void>>;
  resetAll?(): void;
  inputs: [PlayerInput, PlayerInput];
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
  poll(): void;
  resetAll(): void;
  tilt: TiltControl;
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
