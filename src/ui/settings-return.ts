import type { ToolbarScreenId } from '../config/screens';
/** Ephemeral presentation origins; never persisted or used as game commands. */
export type SettingsOriginScreen = ToolbarScreenId;

interface SettingsIdentity { profileIdentity: object | null }
interface SettingsMatchIdentity extends SettingsIdentity {
  mode: string;
  matchIdentity: number;
  runner: object | null;
  roomCode: string;
}

export type SettingsReturnTarget =
  | (SettingsIdentity & { kind: 'screen'; screen: SettingsOriginScreen; roomCode?: string })
  | (SettingsIdentity & { kind: 'tournament'; matchIdentity: number })
  | (SettingsMatchIdentity & { kind: 'pause' | 'result' });
