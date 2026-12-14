/** HUD state types: game/hud-state.ts owns the operations, the renderer only reads. */
export interface ScoreFx { idx: number; t: number }
export interface ZoomFx { text: string; color: string; t: number; hold?: boolean; /** Player name in the text: only this line gets `color`, the rest is white. */ name?: string; setAnnouncement?: { name: string; setNumber: number } }
export interface HudState {
  message: string; msgTimer: number; reason: string; reasonTimer: number;
  scoreFx: ScoreFx | null; zoomFx: ZoomFx | null;
}
