/**
 * "Getting started" checklist on Today — teaches the app one step at a time. Pure and tested.
 */

export type ChecklistState = {
  paySetUp: boolean;
  loggedSpend: boolean;
  hasBills: boolean;
  hasAccountOrGoal: boolean;
  remindersOn: boolean;
  backedUp: boolean;
};

export type ChecklistStepId = keyof ChecklistState;

export type ChecklistStep = {
  id: ChecklistStepId;
  title: string;
  /** One short line: why this step matters. */
  why: string;
  done: boolean;
};

const STEPS: { id: ChecklistStepId; title: string; why: string }[] = [
  { id: 'paySetUp', title: 'Set up your pay', why: 'So you get a daily budget' },
  { id: 'loggedSpend', title: 'Log your first spend', why: 'So Vault knows where money goes' },
  { id: 'hasBills', title: 'Add your bills', why: 'Rent & EMIs are set aside first' },
  { id: 'hasAccountOrGoal', title: 'Add a savings account or goal', why: 'See where savings are kept' },
  { id: 'remindersOn', title: 'Turn on reminders', why: 'A daily nudge to log' },
  { id: 'backedUp', title: 'Back up to Google Drive', why: 'Never lose your data' },
];

export function checklistSteps(state: ChecklistState): ChecklistStep[] {
  return STEPS.map((s) => ({ ...s, done: state[s.id] }));
}

/** Show the card until every step is done or the user hides it. */
export function showChecklist(state: ChecklistState, hidden: boolean) {
  return !hidden && checklistSteps(state).some((s) => !s.done);
}
