import type { PushSettings, PushSwitch } from '@wobble/shared/protocol';

/** The Alerts tab of the settings (#3210): one state per situation of this device and player. */
export type AlertsState = 'loading' | 'home-screen' | 'in-app' | 'unsupported' | 'guest' | 'unavailable' | 'blocked' | 'off' | 'on';

export interface AlertsView {
  state: AlertsState;
  /** Not signed in; on the home screen steps it adds the sign-in hint. */
  guest: boolean;
  settings: PushSettings;
  /** The game may also go to the home screen. */
  tip: boolean;
  /** iPhone or iPad: the mail link would open the browser, so sign-in takes the code. */
  codeHint: boolean;
  busy: boolean;
  note: 'tested' | 'failed' | 'dropped' | null;
}

export interface AlertsUi {
  view(): AlertsView;
  /** Reads the state again; the tab calls it when it shows. */
  load(): void;
  subscribe(fn: () => void): () => void;
  setOn(on: boolean): void;
  setType(type: PushSwitch, on: boolean): void;
  setQuiet(on: boolean): void;
  test(): void;
  signIn(): void;
}

/** The offer of messages: `waiting` in an open room, `request` after a friend request. */
export interface PushOfferView { reason: 'waiting' | 'request'; stage: 'ask' | 'done' | 'later' | 'refused' }
