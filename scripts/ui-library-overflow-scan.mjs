// UI-library overflow scan (#1338). Renders every catalog case per language, viewport and engine and lists labels whose
// text is clipped, spills out of its box, ends in an ellipsis or sits off screen. The report counts only hits German
// does not also have at the same element; tabs that scroll by design count only when the active one is out of view.
// Usage: start a catalog server (`UI_LIBRARY_TEST=1 UI_LIBRARY_PORT=<port> pnpm ui:library`), then
//   node scripts/ui-library-overflow-scan.mjs scan --port <port> --out <scan.json> [--engines chromium,webkit] [--locales de,es,it,pl,fr,tr,da] [--cases id,id] [--jobs 3]
//   node scripts/ui-library-overflow-scan.mjs report <scan.json> [--list]
// German (de) must be part of every scan: it is the baseline. Compare a branch with main by scanning a checkout of each.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';

const [mode, ...rest] = process.argv.slice(2);
const flag = (name, fallback) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : fallback; };
const VIEWPORTS = [[390, 844], [1280, 800]];

/** Runs in the frame: every visible label-like element with its overflow kinds. Kept as one function for page.evaluate. */
function probe() {
  const W = innerWidth, H = innerHeight, hits = [];
  const sel = 'button,[role=tab],[role=button],[role=option],a,h1,h2,h3,h4,label,th,td,.chip,[class*=label],[class*=title],[class*=btn],[class*=name],[class*=tab]';
  const path = el => { const parts = []; for (let e = el; e && e !== document.body; e = e.parentElement) { if (e.id) { parts.unshift(`#${e.id}`); break; } const cls = [...e.classList].filter(c => !/^(active|on|sel|selected|open|is-)/.test(c))[0]; const sib = e.parentElement ? [...e.parentElement.children].filter(s => s.tagName === e.tagName) : [e]; parts.unshift(`${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''}${sib.length > 1 ? `:${sib.indexOf(e)}` : ''}`); } return parts.join('>'); };
  const visible = el => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || e.hidden) return false; } return true; };
  for (const el of document.querySelectorAll(sel)) {
    if (el.closest('#help,#version,#boot-loading')) continue;
    const text = (el.innerText || '').trim(); if (!text) continue;
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el);
    const range = document.createRange(); range.selectNodeContents(el); const tr = range.getBoundingClientRect();
    const kinds = [];
    const block = cs.display !== 'inline';
    // Deliberate truncation (text-overflow: ellipsis) is its own kind; a parent of a truncating child skips the text-range checks.
    const innerW = r.width - ['padding-left', 'padding-right', 'border-left-width', 'border-right-width'].reduce((a, n) => a + (parseFloat(cs.getPropertyValue(n)) || 0), 0);
    if (cs.textOverflow === 'ellipsis' && (el.scrollWidth > el.clientWidth || tr.width > innerW + 0.25)) { hits.push({ path: path(el), text: text.slice(0, 40), kinds: [`ellipsis ${el.scrollWidth}/${el.clientWidth}`] }); continue; }
    const truncChild = [...el.querySelectorAll('*')].some(d => { if (getComputedStyle(d).textOverflow !== 'ellipsis') return false; const q = document.createRange(); q.selectNodeContents(d); return d.scrollWidth > d.clientWidth || q.getBoundingClientRect().width > d.getBoundingClientRect().width + 0.25; });
    if (block && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !['auto', 'scroll'].includes(cs.overflowX)) kinds.push(`clip-x ${el.scrollWidth}/${el.clientWidth}`);
    if (block && !truncChild && tr.width > 0 && (tr.right > r.right + 1 || tr.left < r.left - 1)) kinds.push(`spill ${Math.round(tr.width)}/${Math.round(r.width)}`);
    if (block && ['hidden', 'clip'].includes(cs.overflowY) && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2) kinds.push(`clip-y ${el.scrollHeight}/${el.clientHeight}`);
    let scroller = null;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const acs = getComputedStyle(a);
      if (['auto', 'scroll'].includes(acs.overflowX) && a.scrollWidth > a.clientWidth + 1) { scroller = a; break; }
      if (!truncChild && ['hidden', 'clip'].includes(acs.overflowX) && tr.width > 0) { const ar = a.getBoundingClientRect(); if (tr.right > ar.right + 1 || tr.left < ar.left - 1) { kinds.push(`anc-clip ${path(a)}`); break; } }
    }
    if (r.right > W + 1 || r.left < -1 || r.top > H + 1e6) {
      if (scroller) { const active = el.matches('[aria-selected=true],[aria-current],.active,.on,.sel') ; kinds.push(active ? 'offscreen-active-in-scroller' : 'offscreen-in-scroller'); }
      else kinds.push(`offscreen ${Math.round(r.left)}..${Math.round(r.right)}/${W}`);
    }
    if (kinds.length) hits.push({ path: path(el), text: text.slice(0, 40), kinds });
  }
  return hits;
}


async function scan() {
  const port = flag('port'), out = flag('out');
  if (!port || !out) throw new Error('scan needs --port and --out');
  const base = `http://127.0.0.1:${port}/tools/ui-library`;
  const engines = flag('engines', 'chromium,webkit').split(','), locales = flag('locales', 'de,es,it,pl,fr,tr,da').split(',');
  if (!locales.includes('de')) throw new Error('--locales must include de, the baseline');
  const jobsInParallel = Number(flag('jobs', '3'));
  const lister = await chromium.launch();
  const listPage = await lister.newPage();
  await listPage.goto(`${base}/index.html`);
  // The served manifest is the case list of the checkout under test.
  let cases = await listPage.evaluate(async () => (await import('/tools/ui-library/manifest.ts')).cases.map(c => ({ id: c.id, presentation: c.presentation ?? null })));
  await lister.close();
  const only = flag('cases');
  if (only) cases = cases.filter(c => only.split(',').includes(c.id));
  console.log(`${cases.length} cases`);
  const rows = [];
  for (const name of engines) {
    const browser = await { chromium, webkit }[name].launch(name === 'chromium' ? { args: ['--mute-audio'] } : {});
    const contexts = await Promise.all(VIEWPORTS.map(([width, height]) => browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })));
    const jobs = VIEWPORTS.flatMap(([width, height], v) => locales.flatMap(locale => cases.map(c => ({ v, vp: `${width}x${height}`, locale, c }))));
    let next = 0, done = 0;
    const worker = async () => {
      const pages = [];
      while (next < jobs.length) {
        const job = jobs[next++];
        let page = pages[job.v];
        if (!page) {
          page = pages[job.v] = await contexts[job.v].newPage();
          await page.addInitScript(() => addEventListener('message', e => {
            if (e.data?.channel === 'wb-ui-library' && (e.data.type === 'rendered' || e.data.type === 'error')) window.__wbDone = e.data.type === 'error' ? `error: ${e.data.error}` : 'rendered';
          }));
        }
        const query = new URLSearchParams({ case: job.c.id, locale: job.locale });
        if (job.c.presentation === 'atom') query.set('sheet', 'white');
        const row = { engine: name, vp: job.vp, locale: job.locale, case: job.c.id, hits: [] };
        try {
          await page.goto(`${base}/frame.html?${query}`, { waitUntil: 'load', timeout: 30000 });
          await page.waitForFunction(() => window.__wbDone, null, { timeout: 30000 });
          const state = await page.evaluate(() => window.__wbDone);
          if (state !== 'rendered') row.error = state;
          // Settle: finish every finite animation, then two frames and a short pause.
          await page.evaluate(async () => {
            for (const a of document.getAnimations()) { const t = a.effect?.getComputedTiming?.(); if (t && Number.isFinite(t.endTime)) try { a.finish(); } catch { /* infinite */ } }
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          });
          await page.waitForTimeout(150);
          row.hits = await page.evaluate(probe);
        } catch (error) { row.error = String(error).slice(0, 200); }
        rows.push(row);
        if (++done % 500 === 0) console.log(`${name} ${done}/${jobs.length}`);
      }
    };
    await Promise.all(Array.from({ length: jobsInParallel }, worker));
    await browser.close();
  }
  writeFileSync(out, JSON.stringify(rows));
  console.log(`wrote ${rows.length} renders to ${out}`);
}

function report() {
  const rows = JSON.parse(readFileSync(rest[0], 'utf8'));
  const errors = rows.filter(r => r.error);
  console.log(`renders ${rows.length}, errors ${errors.length}`);
  for (const ellipsis of [false, true]) {
    const kinds = h => h.kinds.filter(k => k !== 'offscreen-in-scroller' && k.startsWith('ellipsis') === ellipsis);
    const german = new Set(rows.filter(r => r.locale === 'de').flatMap(r => r.hits.filter(h => kinds(h).length).map(h => `${r.engine}|${r.vp}|${r.case}|${h.path}`)));
    const counts = new Map(), groups = new Map();
    for (const r of rows) {
      if (r.locale === 'de') continue;
      const key = `${r.engine} ${r.vp}`;
      counts.set(key, counts.get(key) ?? 0);
      for (const h of r.hits) {
        const k = kinds(h);
        if (!k.length || german.has(`${r.engine}|${r.vp}|${r.case}|${h.path}`)) continue;
        counts.set(key, counts.get(key) + 1);
        const g = `${r.locale} ${r.vp} ${h.path} "${h.text.replace(/\s+/g, ' ')}" ${k.join('; ')}`;
        const entry = groups.get(g) ?? { cases: new Set(), engines: new Set() };
        entry.cases.add(r.case); entry.engines.add(r.engine); groups.set(g, entry);
      }
    }
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    console.log(`\n${ellipsis ? 'ellipsis' : 'clipped, spilled or off screen'}: ${total} (${[...counts].map(([k, n]) => `${k} ${n}`).join(', ')})`);
    if (rest.includes('--list')) for (const [g, e] of [...groups].sort()) console.log(`  ${g} | ${[...e.engines].join(',')} | ${e.cases.size} cases: ${[...e.cases].slice(0, 4).join(', ')}`);
  }
  if (rest.includes('--list')) for (const r of errors) console.log(`error ${r.engine} ${r.vp} ${r.locale} ${r.case}: ${r.error}`);
}

if (mode === 'scan') await scan();
else if (mode === 'report') report();
else { console.error('usage: ui-library-overflow-scan.mjs scan --port <port> --out <file> | report <file> [--list]'); process.exit(2); }
