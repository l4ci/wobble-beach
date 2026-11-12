import { describe, expect, it } from 'vitest';
import { createSaveConflictGate } from '../../../src/app/save-conflict-gate';
import type { AccountSaveConflict } from '../../../src/ui/contracts/account';

const make = () => ({ local: { source: 'local', collection: [] }, other: { source: 'account', collection: [] } }) as AccountSaveConflict;

function setup() {
  const state = { conflict: null as AccountSaveConflict | null, menu: true, open: false, renders: 0 };
  const popup = { open: () => { state.open = true; }, close: () => { state.open = false; }, render: () => { state.renders++; }, isOpen: () => state.open };
  const gate = createSaveConflictGate({ conflict: () => state.conflict, inMenu: () => state.menu, popup: () => popup });
  return { state, gate };
}

describe('save conflict gate', () => {
  it('opens on a conflict in the menu and never in a match', () => {
    const { state, gate } = setup();
    state.conflict = make(); state.menu = false;
    gate.check();
    expect(state.open).toBe(false);
    state.menu = true; gate.check();
    expect(state.open).toBe(true);
  });
  it('opens on the next return to the menu when it was blocked by a match', () => {
    const { state, gate } = setup();
    state.menu = false; state.conflict = make(); gate.check();
    expect(state.open).toBe(false);
    state.menu = true; gate.menuEntered();
    expect(state.open).toBe(true);
  });
  it('lets an open popup re-read the view instead of reopening', () => {
    const { state, gate } = setup();
    state.conflict = make(); gate.check(); gate.check();
    expect(state.renders).toBe(1);
  });
  it('after Decide later keeps the same conflict closed until the next menu entry', () => {
    const { state, gate } = setup();
    const conflict = state.conflict = make();
    gate.check(); state.open = false; gate.later(conflict);
    gate.check();
    expect(state.open).toBe(false);
    gate.menuEntered();
    expect(state.open).toBe(true);
  });
  it('opens again for a different conflict object', () => {
    const { state, gate } = setup();
    const first = state.conflict = make();
    gate.check(); state.open = false; gate.later(first);
    state.conflict = make(); gate.check();
    expect(state.open).toBe(true);
  });
  it('the account tab can reopen a declined conflict, in or out of the check', () => {
    const { state, gate } = setup();
    const conflict = state.conflict = make();
    gate.later(conflict); gate.open();
    expect(state.open).toBe(true);
  });
});
