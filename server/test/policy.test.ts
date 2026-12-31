import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceStatus,
  correctionTimesProblem,
  distanceMeters,
  earnedLeaveAccrual,
  earnedLeaveAccrualForEmployment,
  hasPassedAbsenceCutoff,
  isAttendanceAllowed,
  isOfficeNetworkIpAllowed,
  isScheduledWorkday,
  netWorkedMinutes,
  normalizeClientIp,
  parseOfficeNetworkIps,
  workingDaysInclusive,
} from '../src/policy.mts';
import { STANDARD_RULES, type RuleBook } from '../src/rules.mts';

const book: RuleBook = [{ from: '2000-01-01', rules: STANDARD_RULES }];

test('9:29:59 AM is on time; 9:30:00 AM is late in Pune time', () => {
  assert.equal(attendanceStatus(new Date('2026-10-02T03:59:59Z'), null, STANDARD_RULES), 'ON_TIME');
  assert.equal(
    attendanceStatus(new Date('2026-10-02T04:00:00Z'), null, STANDARD_RULES),
    'LATE_ENTRY',
  );
});

test('a configurable late threshold is respected when no flex start is approved', () => {
  assert.equal(attendanceStatus(new Date('2026-10-02T03:59:59Z'), null, STANDARD_RULES), 'ON_TIME');
  assert.equal(
    attendanceStatus(new Date('2026-10-02T04:00:00Z'), null, STANDARD_RULES),
    'LATE_ENTRY',
  );
  assert.equal(
    attendanceStatus(new Date('2026-10-02T04:59:59Z'), null, {
      ...STANDARD_RULES,
      lateFrom: '10:30',
    }),
    'ON_TIME',
  );
  assert.equal(
    attendanceStatus(new Date('2026-10-02T05:00:00Z'), null, {
      ...STANDARD_RULES,
      lateFrom: '10:30',
    }),
    'LATE_ENTRY',
  );
});

test('an approved 10:30 AM flex start is respected to the minute and second', () => {
  assert.equal(
    attendanceStatus(new Date('2026-10-02T05:00:00Z'), '10:30:00', STANDARD_RULES),
    'ON_TIME',
  );
  assert.equal(
    attendanceStatus(new Date('2026-10-02T05:00:01Z'), '10:30:00', STANDARD_RULES),
    'LATE_ENTRY',
  );
});

test('absence cutoff follows scheduled start plus a 90-minute grace window', () => {
  assert.equal(hasPassedAbsenceCutoff('10:29:59', '09:00', STANDARD_RULES), false);
  assert.equal(hasPassedAbsenceCutoff('10:30:00', '09:00', STANDARD_RULES), false);
  assert.equal(hasPassedAbsenceCutoff('10:30:01', '09:00', STANDARD_RULES), true);
  assert.equal(hasPassedAbsenceCutoff('11:59:59', '10:30', STANDARD_RULES), false);
  assert.equal(hasPassedAbsenceCutoff('12:00:01', '10:30', STANDARD_RULES), true);
  assert.equal(hasPassedAbsenceCutoff('10:30:01', null, STANDARD_RULES), true);
});

test('earned leave accrual handles probation, null probation and joining dates', () => {
  assert.equal(earnedLeaveAccrual('2026-10-21', '2025-01-10', '2026-04-15', book), 5);
  assert.equal(earnedLeaveAccrual('2026-10-21', '2026-01-10', null, book), 8);
  assert.equal(earnedLeaveAccrual('2026-10-21', '2026-10-01', null, book), 0);
  assert.equal(earnedLeaveAccrual('2026-10-21', '2026-12-01', null, book), 0);
  assert.equal(earnedLeaveAccrual('2026-10-31', '2025-01-10', '2024-12-31', book), 10);
});

test('earned accrual respects employment status and a documented last working date', () => {
  const active = earnedLeaveAccrualForEmployment(
    '2026-10-21',
    '2025-01-10',
    '2026-04-15',
    'ACTIVE',
    '2026-06-15',
    book,
  );
  assert.equal(active.accrued, 5);
  assert.equal(active.reviewRequired, false);
  const inactiveWithDate = earnedLeaveAccrualForEmployment(
    '2026-10-21',
    '2025-01-10',
    '2026-04-15',
    'INACTIVE',
    '2026-06-15',
    book,
  );
  assert.equal(inactiveWithDate.accrued, 1);
  assert.equal(inactiveWithDate.accrualAsOf, '2026-06-15');
  assert.equal(inactiveWithDate.reviewRequired, false);
  const inactiveWithoutDate = earnedLeaveAccrualForEmployment(
    '2026-10-21',
    '2025-01-10',
    '2026-04-15',
    'INACTIVE',
    null,
    book,
  );
  assert.equal(inactiveWithoutDate.accrued, 5);
  assert.equal(inactiveWithoutDate.reviewRequired, true);
  assert.equal(inactiveWithoutDate.accrualAsOf, null);
});

test('short shifts are not rejected and net minutes never go below zero', () => {
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 03:40:00', 30), 0);
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 04:10:00', 30), 10);
});

test('the Pune geofence measures metres from the configured office point', () => {
  const inside = distanceMeters(18.506633, 73.857692, 18.507, 73.857692);
  const outside = distanceMeters(18.506633, 73.857692, 18.5077, 73.857692);
  assert.ok(inside < 80);
  assert.ok(outside > 80);
});

test('the work week counts Monday through Saturday and excludes Sunday and listed holidays', () => {
  assert.equal(workingDaysInclusive('2026-10-02', '2026-10-04', book), 2);
  assert.equal(workingDaysInclusive('2026-10-02', '2026-10-04', book, new Set(['2026-10-02'])), 1);
});

test('Sunday, national holidays and company holidays are not scheduled attendance days', () => {
  assert.equal(isScheduledWorkday('2026-10-03', book), true);
  assert.equal(isScheduledWorkday('2026-10-04', book), false);
  assert.equal(isScheduledWorkday('2026-10-02', book), false);
  assert.equal(isScheduledWorkday('2026-10-03', book, new Set(['2026-10-03'])), false);
});

test('attendance is allowed on floating-holiday dates and Sundays but blocked on fixed holidays', () => {
  assert.equal(
    isAttendanceAllowed('2026-10-20', book),
    true,
    'Dussehra is a floating holiday and is not part of the fixed-holiday set.',
  );
  assert.equal(
    isAttendanceAllowed('2026-10-04', book),
    true,
    'Sunday is not an attendance restriction.',
  );
  assert.equal(
    isAttendanceAllowed('2026-10-03', book, new Set(['2026-10-03'])),
    false,
    'A fixed company holiday blocks attendance.',
  );
  assert.equal(
    isAttendanceAllowed('2026-10-02', book),
    false,
    'A fixed national holiday blocks attendance.',
  );
});

test('work duration accepts an administrator-configured lunch duration', () => {
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 12:30:00', 45), 495);
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 03:50:00', 45), 0);
});

test('work duration always deducts the fixed 30-minute lunch and never goes below zero', () => {
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 12:30:00', 30), 510);
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 11:30:00', 30), 450);
  assert.equal(netWorkedMinutes('2026-10-02 03:30:00', '2026-10-02 03:50:00', 30), 0);
});

test('office network verification accepts configured IPs and rejects external networks', () => {
  assert.equal(isOfficeNetworkIpAllowed('127.0.0.1', '127.0.0.1;::1'), true);
  assert.equal(isOfficeNetworkIpAllowed('::1', '127.0.0.1;::1'), true);
  assert.equal(isOfficeNetworkIpAllowed('203.0.113.42', '127.0.0.1;::1'), false);
});

test('office network allow-list normalizes proxy IPv4-mapped addresses and separators', () => {
  assert.equal(normalizeClientIp('::ffff:203.0.113.42'), '203.0.113.42');
  assert.deepEqual(parseOfficeNetworkIps('203.0.113.42; 203.0.113.43,::1'), [
    '203.0.113.42',
    '203.0.113.43',
    '::1',
  ]);
  assert.equal(isOfficeNetworkIpAllowed('::ffff:203.0.113.42', '203.0.113.42;203.0.113.43'), true);
});

test('a correction only accepts times that belong to its day', () => {
  const at = (text: string) => new Date(`${text}:00+05:30`);
  const problem = (checkIn: string | null, checkOut: string | null) =>
    correctionTimesProblem({
      date: '2026-12-15',
      checkIn: checkIn ? at(checkIn) : null,
      checkOut: checkOut ? at(checkOut) : null,
      now: at('2026-12-16T09:00'),
    });
  assert.equal(problem('2026-12-15T09:30', '2026-12-15T18:30'), null);
  assert.equal(problem('2026-12-15T14:00', '2026-12-16T01:30'), null, 'a shift past midnight');
  assert.equal(problem(null, '2026-12-15T18:30'), null);
  assert.match(String(problem('2026-12-14T09:30', null)), /check-in time must be on the day/);
  assert.match(String(problem('2026-12-16T00:10', null)), /check-in time must be on the day/);
  assert.match(String(problem(null, '2026-12-17T01:00')), /check-out time must be on the day/);
  assert.match(String(problem(null, '2026-12-16T09:01')), /in the future/);
  assert.match(String(problem('2026-12-15T09:30', '2026-12-15T09:00')), /after check-in/);
});
