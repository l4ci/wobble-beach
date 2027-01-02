import { defaultPushSettings } from '@wobble/shared/protocol';
import type { AlertsUi, AlertsView } from '../../ui/contracts/alerts';
import { createCodeLoader } from '../../ui/late-code';
import type { PushService } from './service';

/** The push service as the first load knows it: its code comes with the first signed-in start or the first Alerts tab. */
export interface PushGate extends AlertsUi, Pick<PushService, 'hosting' | 'offer' | 'offered' | 'answer' | 'withdraw' | 'signOut'> {
  /** The player changed (sign-in, sign-out, another account). */
  identity(): void;
  /** The messages are written in the language of the game. */
  language(): void;
}

const loading = (guest: boolean): AlertsView => ({ state: 'loading', guest, settings: defaultPushSettings(), tip: false, codeHint: false, busy: false, note: null });

export function createPushGate(d: { load(): Promise<PushService>; signedIn(): boolean }): PushGate {
  const views = new Set<() => void>();
  const code = createCodeLoader(() => d.load(), {
    setup: s => {
      s.subscribe(() => { for (const fn of views) fn(); });
      return s;
    },
  });
  /** A file that does not arrive changes nothing for the player; the next call asks again. */
  const use = (run: (s: PushService) => unknown): void => {
    const s = code.current();
    if (s) run(s);
    else void code.use(run).catch(() => {});
  };
  return {
    view: () => code.current()?.view() ?? loading(!d.signedIn()),
    subscribe: fn => { views.add(fn); return () => { views.delete(fn); }; },
    load: () => use(s => { s.load(); }),
    identity: () => { if (code.current() || d.signedIn()) use(s => s.sync()); },
    language: () => { if (d.signedIn()) use(s => s.sync()); },
    setOn: on => { code.current()?.setOn(on); },
    setType: (type, on) => { code.current()?.setType(type, on); },
    setQuiet: on => { code.current()?.setQuiet(on); },
    test: () => { code.current()?.test(); },
    signIn: () => use(s => { s.signIn(); }),
    signOut: () => code.load().then(s => s.signOut()).catch(() => {}),
    hosting: seat => code.load().then(s => s.hosting(seat)).catch(() => false),
    offer: async reason => { if (d.signedIn()) await code.load().then(s => s.offer(reason)).catch(() => {}); },
    offered: () => code.current()?.offered() ?? null,
    answer: yes => { code.current()?.answer(yes); },
    withdraw: reason => { code.current()?.withdraw(reason); },
  };
}
