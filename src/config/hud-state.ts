/** HUD state types: game/hud-state.ts owns the operations, the renderer only reads. */
export interface ScoreFx { idx: number; t: number }
export interface ZoomFx { text: string; color: string; t: number; hold?: boolean; /** Last tick of a text that must be gone early (#2685); absent: the usual end. */ end?: number; /** Player name in the text: only this line gets `color`, the rest is white. */ name?: string; setAnnouncement?: { name: string; setNumber: number } }
/** Zoom text queued for a later tick (#2527: MATCHPOINT after the point reason); `in` = ticks left, `end` as in `ZoomFx`. */
export interface PendingZoom { text: string; color: string; in: number; end: number }
export interface HudState {
  message: string; msgTimer: number; reason: string; reasonTimer: number;
  scoreFx: ScoreFx | null; zoomFx: ZoomFx | null; pendingZoom: PendingZoom | null;
}
