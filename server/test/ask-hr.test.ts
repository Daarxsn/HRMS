import test from 'node:test';
import assert from 'node:assert/strict';
import { answersFor, type AskFacts } from '../src/ask-hr.mts';
import { needsLateReview } from '../src/policy.mts';
import { STANDARD_RULES, type CompanyRules } from '../src/rules.mts';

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
  rules: STANDARD_RULES,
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
const withRules = (rules: Partial<CompanyRules>) => ({ rules: { ...STANDARD_RULES, ...rules } });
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

test('answers follow the settings and the rules, not fixed text', () => {
  assert.match(say('hours'), /^9:00 am to 6:00 pm, Monday to Saturday.* 30 minutes for lunch/);
  assert.match(
    say('hours', withRules({ workStart: '10:00', workEnd: '19:30' })),
    /^10:00 am to 7:30 pm/,
  );
  assert.match(say('late'), /from 9:30 am on is marked late\. After 10:30 am, HR decides/);
  assert.match(say('check-in', { settings: { geofence_meters: '120' } }), /within 120 metres/);
  assert.match(say('casual', withRules({ casualSickDays: 10 })), /10 days a year/);
  assert.match(say('earned'), /up to 15 a year\. .*grow to 30 days at most/);
  assert.doesNotMatch(say('earned', withRules({ earnedCarryMax: 0 })), /at most/);
  assert.match(say('half-day-hours'), /less than 4\.5 hours/);
  // The time said for "HR decides" is the one the check-in uses.
  const checkIn = (at: string) =>
    needsLateReview({ date: '2026-12-28', checkIn: new Date(at), status: 'LATE_ENTRY' }, [
      { from: '2000-01-01', rules: STANDARD_RULES },
    ]);
  assert.equal(checkIn('2026-12-28T10:30:00+05:30'), false);
  assert.equal(checkIn('2026-12-28T10:31:00+05:30'), true);
});

test('an office with other rules gets its own hours, days and leave', () => {
  const every = [1, 2, 3, 4, 5];
  const other = withRules({
    workStart: '10:00',
    workEnd: '19:00',
    lateFrom: '10:15',
    flexLatest: '12:00',
    reviewAfterMinutes: 60,
    lunchMinutes: 60,
    halfDayUnderMinutes: 240,
    daysOff: [
      { weekday: 0, weeks: every },
      { weekday: 6, weeks: [2, 4] },
    ],
    casualSickDays: 6,
    earnedPerMonth: 1.5,
    earnedDays: 18,
    earnedCarryMax: 45,
    learningBudget: 10000,
    learningPerQuarter: 3,
    wfhPerMonth: 8,
    wfhNoticeHours: 48,
    sickNoteFromDays: 2,
    encashAfterMonths: 24,
    internPerMonth: 0.5,
    internPerYear: 6,
  });
  assert.equal(
    say('hours', other),
    '10:00 am to 7:00 pm, Monday to Friday, and the 1st, 3rd and 5th Saturday. Sundays, the 2nd and 4th Saturday and holidays are off. 60 minutes for lunch are taken off the time you worked.',
  );
  assert.match(say('late', other), /from 10:15 am on is marked late\. After 11:00 am, HR decides/);
  assert.match(say('later-start', other), /between 10:00 am and 12:00 pm/);
  assert.match(say('half-day-hours', other), /less than 4 hours/);
  assert.match(say('casual', other), /6 days a year/);
  assert.match(say('earned', other), /earn 1\.5 days .*up to 18 a year\. .*45 days at most/);
  assert.match(
    say('sick-note', other),
    /two or more days in a row, counting days off and holidays/,
  );
  assert.match(say('learning-days', other), /up to 3 days in each quarter/);
  assert.match(say('learning-budget', other), /₹10,000/);
  assert.match(say('encash', other), /after 24 months .*so not yet/);
  assert.match(say('wfh', other), /Up to 8 days/);
  assert.match(say('wfh-notice', other), /At least 48 hours/);
  assert.match(say('casual', { ...other, intern: true }), /0\.5 days for each month .*up to 6 in/);
});

test('nothing is said about what the company does not give', () => {
  const none = withRules({
    floatingDays: 0,
    learningPerQuarter: 0,
    learningBudget: 0,
    halfDayUnderMinutes: 0,
    lunchMinutes: 0,
  });
  const ids = answersFor(facts(none)).map((a) => a.id);
  for (const id of ['floating', 'learning-days', 'learning-budget', 'half-day-hours'])
    assert.ok(!ids.includes(id), id);
  assert.doesNotMatch(say('hours', none), /lunch/);
  assert.doesNotMatch(say('leave-left', none), /floating/);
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
