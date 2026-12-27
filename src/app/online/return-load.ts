import type { OnlineReturnState, OnlineReturnTexts, OnlineReturnView } from '../../ui/contracts/open-match';
import type { OnlineReturns, ReturnMatch } from './return';

/** The way back into an online match of a closed page (#2964), before its code is there: it loads with the match code, or at the start when a record is stored. */
export interface ReturnLoader extends Pick<OnlineReturns, 'left' | 'go' | 'dismiss'> {
  /** Settles always: without this code a match runs as before, only a closed page has no way back. */
  load(): Promise<OnlineReturns | null>;
  began(m: ReturnMatch): void;
  view(): OnlineReturnView | null;
  /** At the start of the page. */
  look(): void;
  /** The stored match is the one in room `code`: the address of the closed page must not join it as a new player. */
  holds(code: string): boolean;
}

export function createReturnLoader(stored: () => string | null, module: () => Promise<OnlineReturns>, words: () => Promise<(v: OnlineReturnState) => OnlineReturnTexts>): ReturnLoader {
  let say: ((v: OnlineReturnState) => OnlineReturnTexts) | null = null;
  let got: OnlineReturns | null = null, loading: Promise<OnlineReturns | null> | null = null;
  const load = (): Promise<OnlineReturns | null> => loading ??= module().then(r => (got = r), () => { loading = null; return null; });
  return {
    load,
    began: m => got?.began(m),
    left() { if (got) got.left(); else if (stored()) void load().then(r => r?.dismiss()); },
    view: () => { const v = got?.view(); return v && say ? { ...v, texts: say(v) } : null; },
    go: () => got?.go(), dismiss: () => got?.dismiss(),
    look() { if (stored()) void Promise.all([load(), words()]).then(([r, texts]) => { say = texts; return r?.look(); }).catch(() => {}); },
    holds: code => { try { return (JSON.parse(stored() ?? 'null') as { room?: { code?: unknown } } | null)?.room?.code === code; } catch { return false; } },
  };
}
