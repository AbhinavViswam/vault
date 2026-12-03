import { describe, expect, it } from '@jest/globals';

import { checklistSteps, showChecklist, type ChecklistState } from './checklist';

const none: ChecklistState = {
  paySetUp: false,
  loggedSpend: false,
  hasBills: false,
  hasAccountOrGoal: false,
  remindersOn: false,
  backedUp: false,
};
const all: ChecklistState = {
  paySetUp: true,
  loggedSpend: true,
  hasBills: true,
  hasAccountOrGoal: true,
  remindersOn: true,
  backedUp: true,
};

describe('getting started checklist', () => {
  it('has 6 steps in order, each with a short reason', () => {
    const steps = checklistSteps(none);
    expect(steps.map((s) => s.id)).toEqual(['paySetUp', 'loggedSpend', 'hasBills', 'hasAccountOrGoal', 'remindersOn', 'backedUp']);
    expect(steps.every((s) => s.why.length <= 40)).toBe(true);
  });

  it('ticks off finished steps', () => {
    const steps = checklistSteps({ ...none, loggedSpend: true });
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(['loggedSpend']);
  });

  it('goes away when everything is done or when hidden', () => {
    expect(showChecklist(none, false)).toBe(true);
    expect(showChecklist(all, false)).toBe(false);
    expect(showChecklist(none, true)).toBe(false);
  });
});
