import test from 'node:test';
import assert from 'node:assert/strict';
import { answersFor, type AskFacts } from '../src/ask-hr.mts';
import { needsLateReview, POLICY } from '../src/policy.mts';

const pool = (type: string, remaining: number, pending = 0) => ({
  type,
  entitlement: 8,
  accrued: 8,
  used: 0,
  pending,
  remaining,
  reviewRequired: false,
});
const facts = (more: Partial<AskFacts> = {}): AskFacts => ({
  today: '2026-12-26',
  settings: {},
  intern: false,
  wfhEnabled: true,
  wfhThisMonth: 1,
  joinedOn: '2025-03-03',
  probationEnd: '2025-09-03',
  tenureMonths: 21,
  manager: 'Om Example',
  balances: [
    pool('CASUAL', 5.5, 1),
    pool('SICK', 5.5, 1),
    pool('EARNED', 11),
    pool('FLOATING', 2),
    pool('LEARNING', 8),
  ],
  holidays: [
    { date: '2026-12-25', name: 'Christmas', kind: 'FLOATING' },
    { date: '2027-01-14', name: 'Makar Sankranti', kind: 'FLOATING' },
    { date: '2027-01-26', name: 'Republic Day', kind: 'FIXED' },
    { date: '2027-08-15', name: 'Independence Day', kind: 'FIXED' },
  ],
  learningLeft: 9000,
  policies: [{ id: 'p1', title: 'Dress code', body: 'Smart casual clothes. No shorts.' }],
  ...more,
});
const say = (id: string, more?: Partial<AskFacts>) => {
  const answer = answersFor(facts(more)).find((a) => a.id === id);
  assert.ok(answer, `no answer called ${id}`);
  return answer.text.join(' ');
};

test('answers use the person’s own numbers', () => {
  assert.equal(
    say('leave-left'),
    'You have 5.5 days of casual and sick leave left, with 1 day more waiting for a decision. You have 11 days of earned leave left. You have 2 days of floating leave left.',
  );
  assert.match(
    say('wfh'),
    /Up to 4 days in a month\. This month you have asked for 1 day, so 3 days are left/,
  );
  assert.match(say('wfh', { wfhThisMonth: 3 }), /so 1 day is left/);
  assert.match(say('wfh', { wfhThisMonth: 6 }), /so 0 days are left/);
  assert.match(say('learning-budget'), /₹24,000 .*₹9,000 left/);
  assert.equal(say('manager'), 'Om Example.');
  assert.match(say('probation'), /^It ended on .*3 September 2025/);
  assert.match(say('encash', { tenureMonths: 1 }), /for 1 full month, so not yet/);
  assert.match(say('encash', { tenureMonths: 0, joinedOn: null }), /joining date is not recorded/);
});

test('answers follow the settings and the policy, not fixed text', () => {
  assert.match(say('hours'), /^9:00 am to 6:00 pm, Monday to Saturday.* 30 minutes for lunch/);
  assert.match(
    say('hours', { settings: { standard_start: '10:00', standard_end: '19:30' } }),
    /^10:00 am to 7:30 pm/,
  );
  assert.match(say('late'), /from 9:30 am on is marked late\. After 10:30 am, HR decides/);
  assert.match(say('check-in', { settings: { geofence_meters: '120' } }), /within 120 metres/);
  assert.match(
    say('casual', { settings: { leave_casual_sl_entitlement: '10' } }),
    /10 days a year/,
  );
  assert.match(
    say('earned', { settings: { leave_el_max_carry_forward: '30' } }),
    /up to 15 a year\. .*grow to 30 days at most/,
  );
  assert.doesNotMatch(say('earned'), /at most/);
  assert.match(say('half-day-hours'), /less than 4\.5 hours/);
  // The time said for "HR decides" is the one the check-in uses.
  const checkIn = (at: string) =>
    needsLateReview({ date: '2026-12-28', checkIn: new Date(at), status: 'LATE_ENTRY' });
  assert.equal(POLICY.standardStart, '09:00');
  assert.equal(checkIn('2026-12-28T10:30:00+05:30'), false);
  assert.equal(checkIn('2026-12-28T10:31:00+05:30'), true);
});

test('holidays start from today and floating ones are not days off', () => {
  assert.match(say('next-holiday'), /^Republic Day, .*26 January 2027.*Independence Day/);
  assert.match(say('floating'), /next floating holiday is Makar Sankranti, .*14 January 2027/);
  assert.match(say('next-holiday', { holidays: [] }), /No holiday is in the calendar yet/);
});

test('interns get the intern rules', () => {
  const intern = answersFor(facts({ intern: true }));
  const text = intern.map((a) => a.text.join(' ')).join(' ');
  assert.match(say('casual', { intern: true }), /1 day for each month worked/);
  assert.match(say('earned', { intern: true }), /^No\./);
  assert.doesNotMatch(text, /days of earned leave left|starts again every 1 January/);
  assert.ok(!intern.some((a) => ['encash', 'probation'].includes(a.id)));
});

test('nothing is said about work from home rules when it is off', () => {
  const answers = answersFor(facts({ wfhEnabled: false }));
  assert.match(answers.find((a) => a.id === 'wfh')!.text[0], /not turned on for you/);
  assert.ok(!answers.some((a) => a.id === 'wfh-notice'));
});

test('every answer has words in it and its own id', () => {
  for (const intern of [true, false])
    for (const wfhEnabled of [true, false]) {
      const answers = answersFor(facts({ intern, wfhEnabled }));
      assert.equal(new Set(answers.map((a) => a.id)).size, answers.length);
      for (const a of answers) {
        assert.ok(a.text.length && a.text.every((line) => line.trim()), a.id);
        assert.doesNotMatch(a.text.join(' '), /undefined|null|NaN|Invalid/, a.id);
      }
    }
});
