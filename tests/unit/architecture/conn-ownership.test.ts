import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { SRC, sourceFiles } from '../../support/source-files';

const stripComments = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** `S.online.conn` has one writer: game/online-conn.ts (reached as `OnlineMatch.conn`). */
const WRITER = 'game/online-conn.ts';
const FIELDS = 'phase|role|code|error|pairType|quick|acceptLeft|alternatives|background|rematch';

describe('S.online.conn ownership', () => {
  it('no module but game/online-conn.ts assigns a conn field', () => {
    const assign = new RegExp(`\\bconn\\.(?:${FIELDS})(?:\\.\\w+)?\\s*(?:=(?!=)|\\+\\+|--|[-+*/]=)`);
    // The service binds `const c = o.conn`; a write through that alias counts too.
    const alias = new RegExp(`\\bc\\.(?:${FIELDS})(?:\\.\\w+)?\\s*(?:=(?!=)|\\+\\+|--|[-+*/]=)`);
    const bad: string[] = [];
    for (const f of sourceFiles(SRC)) {
      const r = relative(SRC, f).replaceAll('\\', '/');
      if (r === WRITER) continue;
      const text = stripComments(readFileSync(f, 'utf8'));
      if (assign.test(text)) bad.push(r);
      if ((r === 'app/online-service.ts' || r.startsWith('app/online/')) && alias.test(text)) bad.push(`${r} (alias c)`);
    }
    expect(bad).toEqual([]);
  });
});
