import { describe, expect, it } from 'vitest';
import { answersFor } from '../server/src/ask-hr.mts';
import { STANDARD_RULES } from '../server/src/rules.mts';
import { findAnswers } from '../client/src/lib/ask';

const pool = (type: string) => ({
  type,
  entitlement: 8,
  accrued: 8,
  used: 0,
  pending: 0,
  remaining: 5,
  reviewRequired: false,
});
const answers = answersFor({
  today: '2026-12-26',
  rules: STANDARD_RULES,
  settings: {},
  intern: false,
  wfhEnabled: true,
  wfhThisMonth: 0,
  joinedOn: '2025-03-03',
  probationEnd: '2025-09-03',
  tenureMonths: 21,
  manager: null,
  balances: ['CASUAL', 'SICK', 'EARNED', 'FLOATING', 'LEARNING'].map(pool),
  holidays: [{ date: '2027-01-26', name: 'Republic Day', kind: 'FIXED' }],
  learningLeft: 24000,
  policies: [{ id: 'dress', title: 'Dress code', body: 'Smart casual clothes. No shorts.' }],
});
const best = (question: string) => findAnswers(answers, question)[0]?.id;

describe('Ask HR finds the answer to a question in everyday words', () => {
  it.each([
    ['how much leave do i have left?', 'leave-left'],
    ['leave balance', 'leave-left'],
    ['How many leaves are remaining', 'leave-left'],
    ['when is the next holiday', 'next-holiday'],
    ['holiday list', 'next-holiday'],
    ['what time does office start', 'hours'],
    ['is saturday working', 'hours'],
    ['i came late today', 'late'],
    ['will my salary be cut if I am late', 'late'],
    ['forgot to check out', 'forgot'],
    ['forgot to punch in yesterday', 'forgot'],
    ['how many wfh days', 'wfh'],
    ['can i work from home', 'wfh'],
    ['work from home tomorrow emergency', 'wfh-notice'],
    ['where is my salary slip', 'payslip'],
    ['payslip', 'payslip'],
    ['pay slip download', 'payslip'],
    ['do i need a doctors note', 'sick-note'],
    ['medical certificate', 'sick-note'],
    ['half day', 'half-day'],
    ['cancel my leave', 'leave-cancel'],
    ['earned leave carry forward', 'earned'],
    ['leave encashment', 'encash'],
    ['encashmnet', 'encash'],
    ['who is my manager', 'manager'],
    ['wifi check in not working', 'check-in'],
    ['course reimbursement', 'learning-budget'],
    ['birthday', 'birthday'],
    ['report harassment', 'speak-up'],
    ['change my phone number', 'details'],
    ['can i wear shorts', 'policy-dress'],
    ['probation end date', 'probation'],
    ['going to the bank', 'step-out'],
    ['notifications on my iphone', 'alerts'],
  ])('%s', (question, id) => {
    expect(best(question)).toBe(id);
  });

  it.each([
    'can I bring my dog to the office party',
    'what is the capital of France',
    'laptop screen broken',
    'parking space',
    'asdfgh',
    'why',
    '?',
    '',
  ])('says nothing rather than guess: %s', (question) => {
    expect(findAnswers(answers, question)).toEqual([]);
  });

  it('gives a short list', () => {
    expect(findAnswers(answers, 'leave').length).toBeLessThanOrEqual(4);
    expect(findAnswers(answers, 'leave').length).toBeGreaterThan(0);
  });
});
