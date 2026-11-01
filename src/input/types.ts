import type { DeviceEnv } from './devices';
import type { InputFrame } from '../sim/types';

// Mutierbarer Sammler je Spieler: die Listener schreiben hinein, `sample()` macht daraus pro Tick einen InputFrame
export type PlayerInput = { -readonly [K in keyof InputFrame]: InputFrame[K] };
export function newPlayerInput(): PlayerInput { return { left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null }; }

// Alles, was die Eingabeschicht von der Spiel-App braucht
export interface InputHost {
  env: DeviceEnv;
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
  sceneClick(x: number, y: number): void;
  sceneFxAt(x: number, y: number, ground: boolean): void;
}

export interface Side { stickId: number | null; ox: number; extra: Set<number | string>; downT: number; downX: number; moved: boolean; dragId: number | null }
export function mkSide(): Side { return { stickId: null, ox: 0, extra: new Set(), downT: 0, downX: 0, moved: false, dragId: null }; }

// Geteilter Zustand der Eingabemodule
export interface InputCore {
  host: InputHost;
  inputs: [PlayerInput, PlayerInput];
  sides: [Side, Side];
  sticks: [HTMLElement, HTMLElement];
  knobs: [HTMLElement, HTMLElement];
}

export interface InputApi {
  /** Einmal pro Tick: Snapshot beider Seiten, setzt die Flanke `jumpPressed` zurück. */
  sample(): readonly [InputFrame, InputFrame];
  look: { x: number; y: number };
  poll(): void;
  resetAll(): void;
}
