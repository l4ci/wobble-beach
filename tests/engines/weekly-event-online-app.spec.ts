import { clickTile } from '../support/play-panel';
import { expect, type Browser, type Page } from '@playwright/test';
import { isWeeklyEventDescriptor, weeklyEventAt, type WeeklyEventDescriptor } from '../../packages/shared/src/protocol'; // relative: Playwright's loader ignores the Vite alias (#1224)
import { eventRuleInputs } from '../../src/config/weekly-event';
import { CUSTOM_DEFAULT } from '../../src/config/rules';
import { openWeeklyEvent, playFirstMatch } from '../support/first-match';
import { test } from './signaling';
import { closeOpenedPages, openApp } from './online-player';

test.afterEach(closeOpenedPages);

/** The words of the setup for a changed rule (#3280). */
const RULE_WORDS: Record<'speed' | 'gravity' | 'ball', Record<number, string>> = {
  speed: { 0.75: 'Tempo: Langsam', 1.25: 'Tempo: Turbo', 1.5: 'Tempo: Hyper' },
  gravity: { 0.7: 'Schwerkraft: Mond', 1.4: 'Schwerkraft: Jupiter' },
  ball: { 0.7: 'Ballgröße: Mini', 1.6: 'Ballgröße: Riesig' },
};

/** Capture the real peer hello without replacing WebSocket, RTC, app ports, or the server. */
async function openEventApp(browser: Browser, name: string) {
  const messages: Record<string, unknown>[] = [];
  const side = await openApp(browser, name, 0, {}, 'dist', page => captureHello(page, messages));
  await playFirstMatch(side.page);   // later PLAY presses open the play screen (#2160)
  return { ...side, messages };
}
async function captureHello(page: Page, messages: Record<string, unknown>[]): Promise<void> {
  page.on('websocket', socket => socket.on('framereceived', frame => {
    try { messages.push(JSON.parse(String(frame.payload)) as Record<string, unknown>); } catch { /* non-JSON frames are irrelevant */ }
  }));
  await page.addInitScript(() => {
    const save = (raw: unknown) => {
      try {
        const msg: unknown = JSON.parse(String(raw));
        if (typeof msg === 'object' && msg !== null && 't' in msg && msg.t === 'hello') document.documentElement.dataset.eventHello = String(raw);
      } catch { /* only the handshake is inspected */ }
    };
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function(data) { save(data); Reflect.apply(send, this, [data]); };
    const listen = RTCDataChannel.prototype.addEventListener, observed = new WeakSet<RTCDataChannel>();
    RTCDataChannel.prototype.addEventListener = function(...args: Parameters<typeof listen>) {
      if (args[0] === 'message' && !observed.has(this)) {
        observed.add(this); Reflect.apply(listen, this, ['message', (event: MessageEvent) => save(event.data)]);
      }
      Reflect.apply(listen, this, args);
    };
  });
}
async function eventEntry(page: Page): Promise<string> {
  await openWeeklyEvent(page);
  await expect(page.locator('#weekly-event-quick')).toBeEnabled();
  return (await page.locator('#m-event-name').textContent())!.trim();
}
async function lobby(page: Page): Promise<void> {
  await page.click('#m-playbig'); await clickTile(page, '#oc-friend');
  await expect(page.locator('#m-online')).toHaveJSProperty('hidden', false);
  await expect(page.locator('#ol-create')).toBeVisible();
}
const phase = (page: Page) => page.evaluate(() => window.__wbDebug!.online.phase);
async function assertRealEvent(a: Awaited<ReturnType<typeof openEventApp>>, b: Awaited<ReturnType<typeof openEventApp>>, name: string) {
  const reply = a.messages.find(message => message.t === 'event-info');
  expect(reply).toBeDefined();
  expect(isWeeklyEventDescriptor(reply!.playlist)).toBe(true);
  const event = reply!.playlist as WeeklyEventDescriptor;
  expect(event).toEqual(weeklyEventAt(reply!.serverTime as number));
  for (const peer of [a, b]) {
    await expect(peer.page.locator('#os-title')).toContainText(name);
    // One pill per rule that differs from the default (#1623 AC-5): a factor of 1 is the default and has none.
    const changed = (Object.keys(CUSTOM_DEFAULT) as (keyof typeof CUSTOM_DEFAULT)[]).filter(k => k !== 'on' && event.rules[k] !== CUSTOM_DEFAULT[k]);
    expect(changed.length).toBeGreaterThan(0);
    await expect(peer.page.locator('#os-rules .pill')).toHaveCount(changed.length);
    for (const rule of ['speed', 'gravity', 'ball'] as const) if (event.rules[rule] !== 1) await expect(peer.page.locator('#os-rules')).toContainText(RULE_WORDS[rule][event.rules[rule]]!);
    const hello = await peer.page.evaluate(() => JSON.parse(document.documentElement.dataset.eventHello ?? 'null'));
    expect(hello).toMatchObject({ t: 'hello', playlist: { kind: 'event', catalogVersion: event.catalogVersion, weekId: event.weekId, eventId: event.eventId }, rules: eventRuleInputs(event, 'online') });
    expect(hello.rules).toEqual(eventRuleInputs(event, 'online'));
    expect(peer.errors).toEqual([]);
  }
  return event;
}

test('weekly event quick pair uses real capability/RTC and stays separate from a waiting Standard seeker', async ({ browser }) => {
  test.setTimeout(90_000);
  const standard = await openEventApp(browser, 'Standard');
  const a = await openEventApp(browser, 'Event A'), b = await openEventApp(browser, 'Event B');
  await standard.page.click('#m-playbig'); await clickTile(standard.page, '#oc-quick');
  const name = await eventEntry(a.page); await a.page.click('#weekly-event-quick');
  await expect(a.page.locator('#os-title')).toContainText(name);
  await eventEntry(b.page); await b.page.click('#weekly-event-quick');
  for (const peer of [a, b]) await expect.poll(() => phase(peer.page), { timeout: 20_000 }).toBe('playing');
  await assertRealEvent(a, b, name);
  await expect.poll(() => phase(standard.page)).toBe('waiting');
  const codes = await Promise.all([standard, a, b].map(peer => peer.page.evaluate(() => window.__wbDebug!.online.code)));
  expect(codes[1]).toBe(codes[2]); expect(codes[0]).not.toBe(codes[1]);
  expect(standard.errors).toEqual([]);
});

test('weekly event code-room guest receives the locked canonical rules and event label before kickoff', async ({ browser }) => {
  test.setTimeout(90_000);
  const a = await openEventApp(browser, 'Event Host'), b = await openEventApp(browser, 'Event Guest');
  const name = await eventEntry(a.page); await a.page.click('#weekly-event-host');
  await expect(a.page.locator('#os-code')).toHaveText(/^[A-HJ-NP-Z2-9]{4}$/);
  const code = (await a.page.locator('#os-code').textContent())!;
  await lobby(b.page); await b.page.click('#ol-tab-join'); await b.page.fill('#ol-code', code); await b.page.click('#ol-join');
  // WebRTC handshake between two fresh contexts; the default 5 s runs out under load.
  for (const peer of [a, b]) await expect(peer.page.locator('#os-title')).toContainText('Match gefunden', { timeout: 20_000 });
  const event = await assertRealEvent(a, b, name);
  expect(b.messages.some(message => message.t === 'joined' && isWeeklyEventDescriptor(message.playlist) && message.playlist.eventId === event.eventId)).toBe(true);
  await expect(b.page.locator('#os-start')).toBeHidden();
  await a.page.click('#os-start');
  for (const peer of [a, b]) await expect.poll(() => phase(peer.page), { timeout: 20_000 }).toBe('playing');
});
