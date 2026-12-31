import { defaultPushSettings } from '@wobble/shared/protocol';
import type { AlertsUi, AlertsView } from '../../ui/contracts/alerts';
import type { PushService } from './service';

/** The push service as the first load knows it: its code comes with the first signed-in start or the first Alerts tab. */
export interface PushGate extends AlertsUi, Pick<PushService, 'hosting' | 'offer' | 'offered' | 'serverSends' | 'answer' | 'withdraw' | 'signOut'> {
  /** The player changed (sign-in, sign-out, another account). */
  identity(): void;
  /** The messages are written in the language of the game. */
  language(): void;
}

const loading = (guest: boolean): AlertsView => ({ state: 'loading', guest, settings: defaultPushSettings(), tip: false, codeHint: false, busy: false, note: null });

export function createPushGate(d: { load(): Promise<PushService>; signedIn(): boolean }): PushGate {
  let service: PushService | null = null, starting: Promise<PushService> | null = null;
  const views = new Set<() => void>();
  const start = (): Promise<PushService> => starting ??= d.load().then(s => {
    service = s;
    s.subscribe(() => { for (const fn of views) fn(); });
    return s;
  }, (error: unknown) => { starting = null; throw error; });
  /** A file that does not arrive changes nothing for the player; the next call asks again. */
  const use = (run: (s: PushService) => unknown): void => {
    if (service) { run(service); return; }
    void start().then(run).catch(() => {});
  };
  return {
    view: () => service?.view() ?? loading(!d.signedIn()),
    subscribe: fn => { views.add(fn); return () => { views.delete(fn); }; },
    load: () => use(s => { s.load(); }),
    identity: () => { if (service || d.signedIn()) use(s => s.sync()); },
    language: () => { if (d.signedIn()) use(s => s.sync()); },
    setOn: on => { service?.setOn(on); },
    setType: (type, on) => { service?.setType(type, on); },
    setQuiet: on => { service?.setQuiet(on); },
    test: () => { service?.test(); },
    signIn: () => use(s => { s.signIn(); }),
    signOut: () => start().then(s => s.signOut()).catch(() => {}),
    hosting: seat => start().then(s => s.hosting(seat)).catch(() => false),
    offer: async reason => { if (d.signedIn()) await start().then(s => s.offer(reason)).catch(() => {}); },
    offered: () => service?.offered() ?? null,
    serverSends: () => service?.serverSends() ?? false,
    answer: yes => { service?.answer(yes); },
    withdraw: reason => { service?.withdraw(reason); },
  };
}
