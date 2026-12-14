import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { SRC, sourceFiles } from '../../support/source-files';

const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** `game/` owns the online state and `app/online*` drives it; they read it raw. */
const OWNERS = (r: string) => r.startsWith('game/') || r.startsWith('app/online');
/** A raw read of the session's online state (`S.online`, `s.online`, `session.online`). */
const RAW = /\b(?:S|s|session)\.online\b/;

/**
 * Everyone else reads `onlineView()` (the same value as `OnlineMatch.view()`) or `matchLiveness()`.
 * These files read fields the view leaves out; each says which.
 */
const EXCEPTIONS: Record<string, string> = {
  'app/afk-settlement.ts': 'settles online rewards from the end reason, which the view leaves out',
  'app/debug-hook.ts': 'the test hook drives and dumps the raw online state for the browser suites',
  'app/frame.ts': "the render loop reads the runner's prediction preview and the match seed for the scenery",
  'app/profile-service.ts': 'the departure record is keyed by the match seed',
  'app/quest-context.ts': 'quest snapshots need the skin of each side; `OnlineLook` carries none',
  'app/settings-ui.ts': 'settings gating reads the runner identity, the control lock and the local pause',
  'app/navigation/wire.ts': 'leaving a room depends on whether a runner exists',
  'app/navigation/settings-navigation.ts': 'reads its own snapshot (`SettingsNavigationState.online`), built by settings-ui',
};

describe('online state reads', () => {
  const raw = sourceFiles(SRC)
    .map(f => relative(SRC, f).replaceAll('\\', '/'))
    .filter(r => !OWNERS(r) && RAW.test(stripComments(readFileSync(join(SRC, r), 'utf8'))));
  it('outside game/ and app/online*, only the listed files read S.online raw', () => {
    expect(raw.filter(r => !(r in EXCEPTIONS))).toEqual([]);
  });
  it('every listed exception still reads it', () => {
    expect(Object.keys(EXCEPTIONS).filter(r => !raw.includes(r))).toEqual([]);
  });
});
