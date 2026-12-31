// Who counts as staff: people who check in, take leave and appear in reports. That is every employee
// and intern, plus any administrator whose `works_as` says they also work as one.
import { Filter } from 'firebase-admin/firestore';
import { indiaDate, offsetMinutes } from './policy.mts';

const PEOPLE_ROLES = ['EMPLOYEE', 'INTERN'];
export type StaffKind = 'EMPLOYEE' | 'INTERN';

/** Whose rules this person works under, or null for an administrator who is not tracked. */
export function worksAs(person: any): StaffKind | null {
  if (!person) return null;
  if (PEOPLE_ROLES.includes(person.role))
    return person.role === 'INTERN' || person.user_type === 'INTERN' ? 'INTERN' : 'EMPLOYEE';
  return PEOPLE_ROLES.includes(person.works_as) ? person.works_as : null;
}
export const isStaffMember = (person: any) => worksAs(person) !== null;
export const worksAsIntern = (person: any) => worksAs(person) === 'INTERN';

/** `isStaffMember` as SQL. `alias` is the employees table's alias with its dot, such as 'e.'. */
export const staffSql = (alias = '') =>
  `(${alias}role IN ('EMPLOYEE','INTERN') OR ${alias}works_as IN ('EMPLOYEE','INTERN'))`;
/** `isStaffMember` as a Firestore filter. */
export const staffFilter = () =>
  Filter.or(Filter.where('role', 'in', PEOPLE_ROLES), Filter.where('works_as', 'in', PEOPLE_ROLES));

/**
 * The first day this person can be counted as absent: their joining date or, until they have entered
 * it, the day (on the company's clock) their account was created.
 */
export function attendanceFrom(person: any): string | null {
  if (person?.joined_on) return String(person.joined_on).slice(0, 10);
  if (!person?.created_at) return null;
  const created = new Date(`${String(person.created_at).slice(0, 19).replace(' ', 'T')}Z`);
  return indiaDate(created);
}
/** `attendanceFrom` as SQL. */
export const attendanceFromSql = (alias = '') =>
  `DATE_FORMAT(COALESCE(${alias}joined_on, DATE(${alias}created_at + INTERVAL ${offsetMinutes()} MINUTE)),'%Y-%m-%d')`;

/**
 * The first day to count for someone: `from`, but never before the HRMS went live (the setting
 * attendance_starts_on). Earlier days have no records here, so they would all look like absences.
 */
export function countedFrom(from: unknown, startsOn: unknown): string | null {
  const day = (value: unknown) => {
    const text = String(value ?? '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
  };
  return [day(from), day(startsOn)].sort()[1] || null;
}

/** Nobody, whatever their access, decides a request they made themselves. */
export function assertNotOwnRequest(employeeId: unknown, reviewerId: unknown) {
  if (String(employeeId) === String(reviewerId))
    throw Object.assign(
      new Error('You cannot decide your own request. Another administrator has to review it.'),
      { status: 403 },
    );
}
