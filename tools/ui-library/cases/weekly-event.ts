import { decl } from './weekly-event.decl';
export { order } from './weekly-event.decl';
import type { LibraryCase } from '../types';
import { t } from '../../../src/i18n';
import { serviceModel } from '../net-fixture';
import { weeklyEventPorts } from '../screen-fixture';
import { EVENT_SWITCH_MS, weeklyEventAt } from '@wobble/shared/protocol';
import { createMenuKeyboard } from '../../../src/ui/keyboard-nav';
import { menuBack } from '../../../src/ui/menu-nav';

const weeklyEvents: LibraryCase[] = ['supported', 'unsupported', 'probing', 'error', 'compound', 'boundary', 'no-profile', 'purist', 'mismatch', 'late-rules', 'blitz', 'giants', 'trampoline'].map(state => ({
  ...decl(`weekly-event-${state}`), title: `Weekly event · ${state}`, group: 'Screens',
  description: 'Canonical event banner with its popup open (rules, difficulty, status line, start buttons) and fixture action ports. Bot play never needs an online capability.',
  sources: [{ file: 'src/ui/components/weekly-event-entry.ts', symbol: 'mountWeeklyEventEntry' }, { file: 'src/ui/screens/mode-select.ts', symbol: 'mountModeSelect' }],
  owners: ['m-sub'],
  capabilities: 'Frozen global UTC schedule, real expandable rules and actions; no profile or quest services.',
  obligations: ['Running-match and online lifecycle status belong to integration fixtures; this case proves event admission controls only.'],
  expectations: [
    { state, selector: '.weekly-event', absent: '.weekly-event .quest' },
    { state, selector: '#weekly-event-toggle > .mode-icon[aria-hidden="true"] :is(path, rect, circle)' },
    { state, selector: '#weekly-event-toggle[aria-expanded="true"]' },
    { state, selector: '#weekly-event-details[role="dialog"][aria-modal="true"] #weekly-event-close' },
    { state, selector: '[data-event-format]', text: () => t('event.format') },
    { state, selector: '.event-body .rule-pills .pill .inline-icon svg', absent: '.event-body .pill:not(:has(.inline-icon svg))' },
    { state, selector: ['unsupported', 'error', 'probing', 'mismatch'].includes(state) ? '#weekly-event-quick:disabled' : '#weekly-event-quick:enabled' },
    { state, selector: '[data-event-ends]:not(:empty)' },
    // Named after their event (#2822): with Smash court they show the drawing of every rule that has no card of its own.
    ...(['blitz', 'giants', 'trampoline'].includes(state) ? [{ state, selector: '.event-body .rule-pills .pill:nth-child(2):last-child .inline-icon svg' }] : []),
    ...(state === 'blitz' ? [{ state, selector: '[data-event-notes]:not([hidden])', text: () => t('event.catchup') }] : []),
    // Smash court (#2441): a rule without a value also has its sentence under the pills.
    ...(state === 'late-rules' ? [{ state, selector: '.event-body .pill:nth-child(2)', text: () => t('menu.setup.speedup') }, { state, selector: '[data-event-notes]:not([hidden])', text: () => t('event.speedup') }] : []),
    ...(['unsupported', 'error'].includes(state) ? [{ state, selector: '[data-event-status]', text: () => t('event.unavailable') }] : []),
    ...(state === 'supported' ? [0, 1, 2].map(level => ({
      state: `difficulty-${level}`, selector: `.event-body .chip.on[value="${level}"][aria-pressed="true"]`,
      act: () => document.querySelector<HTMLButtonElement>(`.event-body .chip[value="${level}"]`)!.click(),
    })) : []),
  ],
  async mount(fixture) {
    const { mountModeSelect } = await import('../../../src/ui/screens/mode-select');
    // The service model: the play screen's Online card reads the online view and the account port.
    const model = await serviceModel(fixture, { account: 'signed-in', profile: state !== 'no-profile', purist: state === 'purist' });
    let clock = Date.parse('2026-11-12T12:00:00Z');
    const eventId = state === 'late-rules' ? 'smash-court' : ['blitz', 'giants', 'trampoline'].find(id => id === state);
    if (eventId) {
      clock = EVENT_SWITCH_MS;
      while (weeklyEventAt(clock).eventId !== eventId) clock += 604800000;
    } else if (state !== 'compound') {
      while (weeklyEventAt(clock).rules.gravity !== 1 && weeklyEventAt(clock).rules.ball !== 1 || weeklyEventAt(clock).rules.speed !== 1) clock += 604800000;
    }
    if (state === 'compound') {
      while (Object.values(weeklyEventAt(clock).rules).filter(v => typeof v === 'number' && [1.4, 0.7, 1.6, 0.75].includes(v)).length < 2) clock += 604800000;
    }
    if (state === 'boundary') clock = weeklyEventAt(clock).endsAt - 60000;
    model.ctx.weeklyEvent = weeklyEventPorts(fixture, () => clock,
      () => state === 'probing' ? new Promise(() => {}) : state === 'unsupported' || state === 'error' ? Promise.reject(new Error(state)) : Promise.resolve(weeklyEventAt(clock + (state === 'mismatch' ? 604800000 : 0))));
    const screen = mountModeSelect(document.getElementById('menu')!, model.ctx);
    model.ctx.router.register(screen.def, screen.el); model.ctx.router.show('m-sub'); screen.render();
    screen.el.querySelector<HTMLButtonElement>('#weekly-event-toggle')!.click();
    // The real menu keyboard (gamepad and Escape reach it as menuAction) and the real Escape step, so the popup is proven against both.
    const keyboard = createMenuKeyboard(document.getElementById('menu')!, model.ctx.router, () => menuBack({ router: model.ctx.router, tourDone: () => false }));
    window.__weeklyEventFixture = {
      rollover: () => { clock = weeklyEventAt(clock).endsAt; screen.render(); }, refresh: () => screen.render(),
      menuAction: action => keyboard.menuAction(action as never), leave: () => model.ctx.router.hide('m-sub'), enter: () => model.ctx.router.show('m-sub'),
    };
    await Promise.resolve(); await Promise.resolve();
  },
}));

declare global { interface Window { __weeklyEventFixture?: { rollover(): void; refresh(): void; menuAction(action: string): void; leave(): void; enter(): void } } }

/** Canonical group export consumed by manifest discovery. */
export const catalogCases = weeklyEvents;
