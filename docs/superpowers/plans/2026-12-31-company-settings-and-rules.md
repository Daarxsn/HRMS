# Company Settings and Rules Plan

**Status: waiting for the owner's approval. No code has been changed.**

## For the owner: the plan in plain words

**What it does.** Another office can run its own copy of the HRMS with its own name, logo, colours and HR rules. Each office has its own website address and its own database, so data is never mixed.

**What stays the same for Falchion Xeniaa.** Your name, logo, colours, sign-in screen, leave balances and attendance rules. A test records today's results before any change and fails if one of them moves. You would notice two things. Links in HRMS emails will use the first of your two website addresses (today both are put into one link, which breaks it). The monthly work-from-home limit moves from Settings to the new Company rules page.

### Part A: company settings

| Now | After |
| --- | --- |
| "Falchion Xeniaa" is written into about 34 files | One company name, used by screens, emails, reports and the app icon |
| Your logo and colours are fixed | Each company has its own logo files and two colours; colours that are hard to read are refused |
| If HR's email address is missing, mail goes to Falchion | Another company's copy will not start until its own HR address is set |
| If the office location is missing, Falchion's office is used | Another company sees "The office location is not set up yet" |
| India time only | Each company's own time zone |

### Part B: rules for each company

A new **Company rules** page, which only a Super Admin can change:

| Rule | Falchion today |
| --- | --- |
| Working hours | 9:00 am to 6:00 pm |
| Late from | 9:30 am |
| HR decides about the day after | 90 minutes (10:30 am) |
| Latest flexible start | 10:30 am |
| Lunch | 30 minutes |
| Half day when work is under | 4.5 hours |
| Weekly days off | Every Sunday (others could add, say, 2nd and 4th Saturdays) |
| National holidays | 26 January, 15 August, 2 October |
| Casual and sick leave | 8 days a year |
| Earned leave | 1 day a month, limit 15 a year, at most 30 carried |
| Floating leave | 4 days a year |
| Learning | 8 days a year, 2 a quarter, ₹24,000 |
| Work from home | 4 days a month, asked for 24 hours ahead |
| Doctor's note | From 3 days of sick leave |
| Probation | 4 months |
| Intern leave | 1 day a month, at most 12 a year |
| Paid for unused leave | After 12 months |

A changed rule always starts on a **future date**, so it cannot alter days already worked or months already used for payroll.

### Please decide

1. **Sign-in screen for other companies.** Yours is not touched. I recommend a plain version for others, with their logo and name, because your pictures show the Falchion wall and Pune. *The plan assumes this.*
2. **Your earned leave limit.** The rules say up to 15 days a year, but at 1 day a month nobody can earn more than 12. *The plan keeps this exactly as it works today.* Tell me if 15 was the intention.

### Not in this plan

Setting up a new customer with a guided form, updating and backing up many copies, one phone app for all companies, currencies other than ₹, night shifts, several offices in one company, and billing. The policies, office location and holidays a new copy starts with are still Falchion's until the guided setup is built, so **do not onboard a customer before that**.

### Order and safety

Part A first, then Part B. Everything is built on a separate branch and tested only on throwaway databases. Nothing goes live until you say so.

---

## For the builder

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One codebase that runs as a separate copy for each company, with its own identity and HR rules, and no change for Falchion Xeniaa.

**Architecture:** Identity (name, colours, time zone) comes from environment variables of each deployment, so it needs no database read and is right on the first paint. Rules are dated versions in the database, read through a 60-second cache and passed into the pure functions of `policy.mts`. With nothing configured, both fall back to Falchion's values.

**Tech Stack:** Next.js 16, Express 5, zod, Firestore and MySQL, vitest, `node --test`, Playwright.

**Spec:** the owner's part above.

## Global Constraints

- Branch `company-settings`, cut from `mobile-app-design` (or `main` once that is merged). No push to `main` without the owner's word.
- Never run tests, seeds, migrations or scripts against the live Firebase project. Use the throwaway MySQL container or the Firestore emulator.
- With no `COMPANY_*` variables and no saved rules, every screen, email, number and token is what it is today, apart from the email link in Task 3.
- `client/src/app/(auth)/login` renders the same HTML and CSS for Falchion.
- `client/` and `server/` are separate Vercel services: neither may import from the other. Tests may import both.
- Every store function has a MySQL and a Firestore version. No SQL in routes. New migration number: `024`.
- Do not change the JWT issuer `falchion-xeniaa` (it would sign everybody out), the health `service` id, the migration lock name or the default `DB_NAME`.
- Copy is plain and in sentence case. Colours use tokens. Run Prettier from the repo root only.
- Each task ends with `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:smoke --workspace client` passing, then one commit.

## Review Focus

1. A leave request that crosses the date a rule changes: each day is counted by the rule in force on that day (Task 10).
2. New leave totals lower than the days somebody has already used: 0 left, never a negative number (Task 12).
3. A rule change dated in a closed month, or today: refused with a reason (Task 9).
4. Rules that make no sense together (late before the start, end before the start, no working day in the week): refused, and the message names the field (Task 8).
5. A customer's copy with one setting missing: the build fails and names the variable; it never shows Falchion instead (Task 1).

---

## Part A: company settings

### Task 1: The company profile

**Files:** Create `server/src/company.mts`, `client/src/lib/company.ts`, `tests/company.test.ts`. Modify `client/next.config.mjs`, `server/src/production-config.mts`, `.env.example`.

**Interfaces, produced (the same in both files):**

```ts
export type Company = {
  key: string; // COMPANY_KEY, /^[a-z0-9-]{2,30}$/, also the logo folder and download file names
  name: string; // COMPANY_NAME
  shortName: string; // COMPANY_SHORT_NAME
  reportName: string; // COMPANY_REPORT_NAME, or name when absent
  colour: string; // COMPANY_COLOUR, #rrggbb, buttons and links
  highlight: string; // COMPANY_HIGHLIGHT, #rrggbb, brand marks and allowances left
  timeZone: string; // COMPANY_TIME_ZONE, an IANA name
};
export function companyFrom(env: Record<string, string | undefined>): Company;
export const company: Company;
export const isFalchion: boolean;
```

Falchion's values: `falchion`, `Falchion Xeniaa`, `Falchion`, `Falchion Xeniaa Co-works & Enterprise`, `#931314`, `#daaf51`, `Asia/Kolkata`.

- [ ] Write the failing tests, each run against both files:

```ts
expect(companyFrom({})).toEqual(FALCHION);
expect(companyFrom({ COMPANY_KEY: 'falchion' })).toEqual(FALCHION);
expect(() => companyFrom({ ...acme, COMPANY_NAME: '' })).toThrow('Set COMPANY_NAME');
expect(() => companyFrom({ ...acme, COMPANY_COLOUR: 'red' })).toThrow('COMPANY_COLOUR');
expect(() => companyFrom({ ...acme, COMPANY_TIME_ZONE: 'Mars/One' })).toThrow('COMPANY_TIME_ZONE');
expect(() => companyFrom({ COMPANY_NAME: 'Acme' })).toThrow('Set COMPANY_KEY');
```

- [ ] Run `npm run test:policy`; expect failure (module not found).
- [ ] Implement both. List the variables under `env` in `next.config.mjs` and pass them to `companyFrom` one by one, because Next replaces only literal `process.env.X`. Call `companyFrom(process.env)` in `next.config.mjs`'s build path and in `assertProductionConfiguration`, so a bad value stops the build and the server.
- [ ] Run the tests; expect a pass. Commit.

### Task 2: The name everywhere

**Files:** Create `tests/company-name.test.ts`. Modify the files the test lists, among them `client/src/app/layout.tsx`, `components/layout/{PortalShell,PortalAuthGate,CompleteDetails}.tsx`, `ProfileClient.tsx`, `GrievanceClient.tsx`, `ReportsClient.tsx`, `TeamClient.tsx`, `lib/pdf-report.ts`; `server/src/{mailer,email-routing,index}.mts`, `routes/{admin,attendance,enterprise,leave}.mts`, `store/auth-store.mts`.

**Interfaces, consumed:** `company` from Task 1.

- [ ] Write the failing test: no string literal or JSX text in `client/src` or `server/src` matches `/falchion|xeniaa|fxcoworks/i`, except in `company.mts`, `company.ts`, `(auth)/login/`, `admin/lab/`, `seed.ts` and the identifiers kept by the Global Constraints. Comments and logo paths (Task 4) are ignored.
- [ ] Add a test that records the subject, sender name and body of each email built by `email-routing.mts` for Falchion **before** the change, and compares after.
- [ ] Replace the names: `name` in sentences, `` `${shortName} HRMS` `` for "Falchion HRMS", `` `${key}-attendance-…` `` for file names, `reportName` in the PDF header.
- [ ] Update the literals in `client/test/smoke.ts` and `server/test/ui-contract.test.ts` where they named the company.
- [ ] Run the checks; expect a pass. Commit.

### Task 3: Nothing of Falchion's reaches another company

**Files:** Modify `server/src/mailer.mts` (`getHrNotificationEmail`), `email-routing.mts` (`getPortalOrigin`), `email-outbox.mts` (Message-ID), `routes/attendance.mts` (check-in and check-out), `production-config.mts`. Test: `server/test/company-safety.test.ts` (add it to the `test` script).

**Interfaces, produced:** `officeLocation(settings): { latitude: number; longitude: number } | null` in `server/src/company.mts`.

- [ ] Write the failing tests:

```ts
// another company, HR_NOTIFICATION_EMAIL not set
assert.throws(() => assertProductionConfiguration(acmeEnv), /HR_NOTIFICATION_EMAIL/);
// APP_ORIGIN = 'https://a.example, https://b.example/'
assert.equal(getPortalOrigin(), 'https://a.example');
// no saved office location
assert.equal(officeLocation({}), null); // another company
assert.deepEqual(officeLocation({}), { latitude: 18.506633, longitude: 73.857692 }); // Falchion
```

- [ ] Implement. With no location, a check-in outside the office Wi-Fi is refused with "The office location is not set up yet. Ask an administrator." The Message-ID uses the host of `getPortalOrigin()`; the old addresses stay only as Falchion's fallback.
- [ ] Run the checks; expect a pass. Commit.

### Task 4: Logos, icons and the installed app

**Files:** Create `client/public/brands/falchion/` with `mark.svg`, `horizontal.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `report.jpg` (510x74, the bytes now in `pdf-report.ts`), and `client/src/app/manifest.ts`. Remove `client/public/manifest.webmanifest`. Modify `next.config.mjs`, `layout.tsx`, `client/src/sw.ts`, `client/public/sw.js`, `lib/pdf-report.ts` and the components that show the logo. Test: `client/test/smoke.ts`.

**Interfaces, produced:** every logo is read from `/brand/<file>`, which `next.config.mjs` rewrites to `/brands/<key>/<file>`.

- [ ] Write the failing checks: the build stops if one of the six files is missing for the company's key; `sw.js` and `sw.ts` are the same and hold `/brand/mark.svg` with the cache name `hrms-shell-v5`; the manifest for Falchion equals today's file apart from its icon paths.
- [ ] Implement. Keep the old files in `client/public`: installed apps and saved pages still ask for them. The PDF loads `/brand/report.jpg` and scales it by its own size.
- [ ] Compare a Falchion PDF from before and after by eye, and the checks; expect no difference. Commit.

### Task 5: Colours

**Files:** Create `client/src/lib/brand-colours.ts`, `tests/brand-colours.test.ts`. Modify `layout.tsx`, `system.css` and the CSS modules outside `login/` that hold `#931314`, `#daaf51` or their `rgba()` forms (`admin-home`, `calendar`, `CommandPalette`, `CompleteDetails`, `PortalShell`).

**Interfaces, produced:** `brandStyle(company: Company): string`, the CSS for `:root` and `html[data-theme='dark']`; `''` for Falchion.

- [ ] Write the failing tests:

```ts
expect(brandStyle(FALCHION)).toBe('');
expect(tokens(brandStyle({ ...acme, ...falchionColours }))).toEqual(tokensInSystemCss); // same mixes
expect(contrast(accentText, surface)).toBeGreaterThanOrEqual(4.5); // light and dark, #0b5fff
expect(() => brandStyle({ ...acme, colour: '#ffee00' })).toThrow('COMPANY_COLOUR is too light');
```

- [ ] Implement with the mixes noted beside each token in `system.css` (for example, `--accent-hover` is 80% in charcoal). Danger tokens stay Saffron Red for every company, because red there means danger. Move the literals in the listed modules to tokens.
- [ ] Take the Overview, Leave and Home screens in both themes before and after; expect the same pictures for Falchion. Commit.

### Task 6: The sign-in page for other companies

**Files:** Create `client/src/app/(auth)/login/PlainLogin.tsx` and `plain-login.module.css`. Modify `login/page.tsx` only. Test: `e2e/smoke.spec.ts`.

- [ ] Write the failing browser test: with another company's settings, `/login` shows its name and logo, has a Google button, and its page source has no "Falchion"; with none, the page is the same as a saved copy of today's.
- [ ] Implement: `page.tsx` shows `LoginClient` when `isFalchion`, else `PlainLogin`. Share the Google sign-in code by moving it, unchanged, to `login/use-google-sign-in.ts`.
- [ ] Run the checks; expect a pass. Commit.

### Task 7: Time zone

**Files:** Create `client/src/lib/zone.ts`, `tests/zone.test.ts`. Modify `server/src/policy.mts` (`TIME_ZONE`), `people.mts`, `routes/{attendance,workplace}.mts`; `client/src/lib/{api,day-time}.ts` and the screens that name `Asia/Kolkata` or `+05:30`. `pune-sky.ts` stays.

**Interfaces, produced:** `instantAt(date: string, time: string, timeZone: string): Date`, in `policy.mts` and `zone.ts`.

- [ ] Write the failing tests:

```ts
expect(instantAt('2027-01-04', '09:00', 'Asia/Kolkata').toISOString()).toBe('2027-01-04T03:30:00.000Z');
expect(instantAt('2027-07-05', '09:00', 'Europe/London').toISOString()).toBe('2027-07-05T08:00:00.000Z');
expect(instantAt('2027-01-04', '09:00', 'Europe/London').toISOString()).toBe('2027-01-04T09:00:00.000Z');
```

- [ ] Add a check that `Asia/Kolkata`, `+05:30` and `330` appear only in `company.*` and `pune-sky.ts`.
- [ ] Implement with `Intl.DateTimeFormat`. Keep the names `indiaDate` and `indiaTime` (too many callers to rename here) and say in a comment that they follow the company's zone. In `people.mts` the MySQL expression takes the zone's present offset as a parameter.
- [ ] Run the checks; expect a pass. Commit.

---

## Part B: rules for each company

### Task 8: The rules and a record of today's results

**Files:** Create `server/src/rules.mts`, `tests/rules.test.ts`, `tests/falchion-parity.test.ts`, `tests/fixtures/falchion-parity.json`.

**Interfaces, produced:**

```ts
export type DayOff = { weekday: number; weeks: number[] }; // 0 is Sunday; weeks 1 to 5 of the month
export type CompanyRules = {
  workStart: string; workEnd: string; lateFrom: string; flexLatest: string;
  reviewAfterMinutes: number; lunchMinutes: number; halfDayUnderMinutes: number;
  daysOff: DayOff[]; nationalHolidays: { date: string; name: string }[]; // 'MM-DD'
  casualSickDays: number; earnedPerMonth: number; earnedDays: number; earnedCarryMax: number;
  floatingDays: number; learningDays: number; learningPerQuarter: number; learningBudget: number;
  wfhPerMonth: number; wfhNoticeHours: number; sickNoteFromDays: number; probationMonths: number;
  internPerMonth: number; internPerYear: number; encashAfterMonths: number;
};
export type RuleBook = { from: string; rules: CompanyRules }[]; // oldest first, never empty
export const FALCHION_RULES: CompanyRules;
export const rulesSchema: z.ZodType<CompanyRules>;
export function rulesOn(book: RuleBook, date: string): CompanyRules;
export function isDayOff(book: RuleBook, date: string): boolean; // weekly days off only
```

- [ ] **First, before touching `policy.mts`:** write a script that records the present results for 2026 and 2027 (every workday; accrual, balances and attendance totals for six made-up people: employee, intern, on probation, leaver, 2020 joiner, no joining date) into the fixture. The parity test compares against it.
- [ ] Write the failing rule tests: `FALCHION_RULES` equals the table in the owner's part; 2nd and 4th Saturday (`{ weekday: 6, weeks: [2, 4] }`) makes `2027-01-09` and `2027-01-23` off and `2027-01-02` a workday; `rulesOn` picks the last version starting on or before the date.
- [ ] Write the failing refusal tests, each naming its field: `lateFrom` before `workStart`; `workEnd` not after `workStart`; `flexLatest` before `workStart`; all seven days off.
- [ ] Implement, run, commit.

### Task 9: Saving rules

**Files:** Create `server/migrations/024_company_rules.sql` (`company_rules`: `effective_from DATE` primary key, `rules JSON`, `created_by`, `created_at`), `server/src/store/rules-store.mts`, `server/src/routes/rules.mts`, `server/test/company-rules.test.ts`. Modify `store/firestore.mts` (collection list), `index.mts`, `routes/admin.mts`, `security.mts` (capability `company_rules`, Super Admin only).

**Interfaces, produced:** `ruleBook(): Promise<RuleBook>`; `GET /api/rules` for anyone signed in, returning `{ today, next }`; `PUT /api/rules` with `{ from, rules }`; `DELETE /api/rules/:from` for a version that has not started.

- [ ] Write the failing tests: an administrator gets 403; `from` of today or earlier gets 400 "Choose a date after today."; a date in a closed month gets the same message as `assertMonthOpen`; a second save for the same date replaces the first; every change is in the audit trail with the old and new values; with nothing saved, the book is one version equal to `FALCHION_RULES` with the existing settings (`late_threshold`, `fixed_lunch_minutes`, `leave_*`, `standard_*`, `wfh_monthly_cap`) laid over it.
- [ ] Implement. `ruleBook()` keeps its answer for 60 seconds in each server process and forgets it on a save. This is safe because a new version can only start on a later day. If there is no attendance yet, `from` may be any date, so a new company can set its first rules.
- [ ] Remove `late_threshold`, `fixed_lunch_minutes`, `leave_*` and `wfh_monthly_cap` from `PUT /admin/settings`, so a rule has one home, and take the work-from-home field off the Settings screen.
- [ ] Run on MySQL and on the Firestore emulator; expect a pass. Commit.

### Task 10: Working days

**Files:** Modify `policy.mts` (`isScheduledWorkday`, `isAttendanceAllowed`, `workingDaysInclusive`, `nationalHolidayDates`, `needsLateReview`, `summarizeAttendance`), `early-warnings.mts`, `leave-planner.mts`, `months.mts`, `routes/{admin,ask,attendance,leave,workplace,months}.mts`, `store/{approval,attendance,leave,month,report}-store.mts`. Tests: `policy.test.ts`, `policy-math.test.ts`, `leave-planner.test.ts`, `months.test.ts`.

**Interfaces, produced:** each of these functions takes `book: RuleBook` as a **required** argument with no default, so the type check finds every caller. Give their untyped arguments types.

- [ ] Write the failing tests: with 2nd and 4th Saturdays off, 4 to 9 January 2027 is 5 leave days; with Sundays only it is 6; a request for 28 January to 2 February 2027 under a rule that turns Saturdays off from 1 February counts Saturday 30 January; totals for a month before the change stay the same after it.
- [ ] Implement. Existing tests pass a book of `FALCHION_RULES` and keep every expected number.
- [ ] Run the checks and the parity test; expect a pass. Commit.

### Task 11: Hours and lateness

**Files:** Modify `policy.mts` (`attendanceStatus`, `expectedShiftStart`, `hasPassedAbsenceCutoff`, `netWorkedMinutes`, `isHalfDayShift`), `reminders.mts`, `routes/{admin,attendance}.mts`, `months.mts`. Test: `policy.test.ts`, `phone-alerts.test.ts`.

- [ ] Write the failing tests for a 10:00 to 19:00 office, late from 10:15, review after 60 minutes: 10:14 is on time; 10:15 is late; 11:01 waits for HR; a flexible start is allowed up to `flexLatest` and refused after it, with the times in the message; the check-out reminder goes out from 19:15.
- [ ] Add a test that a check-in already saved as late stays late after the rule changes.
- [ ] Implement with the rules of the attendance day, not of today. Remove the hard-coded `'09:00'` and `'10:30'` in `routes/attendance.mts`.
- [ ] Run the checks and the parity test; expect a pass. Commit.

### Task 12: Leave and benefits

**Files:** Modify `policy.mts` (`earnedLeaveAccrual`, `lifetimeEarnedLeave`, `internLeaveEntitlement`, `leaveBalanceSummary`, `isEligibleForLeaveEncashment`, `probationAfter`), `routes/{leave,account,admin,enterprise,workplace,ask}.mts`, `store/leave-store.mts`. Then delete `POLICY`. Tests: `leave-summary.test.ts`, `benefits-and-policies.test.ts`.

- [ ] Write the failing tests: 1.5 days a month, limit 18, gives 18 after a full year; raising the limit in 2028 does not change what was earned in 2027; 6 casual days used and the total lowered to 5 leaves 0; a 48-hour work-from-home notice, a doctor's note from 2 days and a ₹10,000 learning budget are each enforced and named in the message.
- [ ] Implement. Earned leave uses the rules in force at the end of each year, and yearly totals use today's rules. The existing `leave_el_carry_from_year` setting stays.
- [ ] Run the checks and the parity test; expect a pass. Commit.

### Task 13: What staff see

**Files:** Modify `server/src/routes/auth.mts` (`/me` also returns `rules`), `client/src/app/providers.tsx`, `lib/{app-context.tsx,leave-days.ts}`, `ask-hr.mts`, and the screens that state a rule in words: `AdminHomeClient`, `ReportsClient`, `SettingsClient`, `EmployeeHomeClient`, `PhoneDay`, `AttendanceClient`, `CalendarClient`, `LeaveCalendar`, `BreakPlanner`, `WfhClient`, `HrLearningTab`. Create `client/src/lib/rule-words.ts`. Tests: `leave-days.test.ts`, `ask-hr.test.ts`, `smoke.ts`.

**Interfaces, produced:** `useApp().rules: { today: CompanyRules; book: RuleBook }`; `hoursWords(rules)`, for example "9:00 am to 6:00 pm"; `daysWords(rules)`, for example "Monday to Saturday" or "Monday to Friday, and the 1st, 3rd and 5th Saturday".

- [ ] Write the failing tests: `hoursWords` and `daysWords` for both offices above; `countLeave` equals `workingDaysInclusive` for every range in January to March 2027 under both; Ask HR's answers for the second office name its own hours, days and leave.
- [ ] Implement. For Falchion the sentences keep today's wording. Ask HR takes the rules instead of `POLICY`.
- [ ] Check that `9:00`, `9:30`, `10:30`, `30-minute`, `24,000` and `Monday to Saturday` no longer appear as fixed text in those screens. Commit.

### Task 14: The Company rules page

**Files:** Create `client/src/app/(admin)/admin/rules/{page.tsx,RulesClient.tsx,rules.module.css}`. Modify `lib/nav.ts`, `MeClient` (`adminGroups`), `multi-page-routing.test.ts`, `e2e/smoke.spec.ts`, `e2e/a11y.spec.ts`.

- [ ] Write the failing browser test: a Super Admin changes the late time from the first of next month, sees a summary ("Late from 9:30 am becomes 9:45 am on 1 February"), confirms, and sees it under "Starting later", where it can be removed; an administrator cannot open the page.
- [ ] Implement four groups (Hours, Days off, Leave, Benefits) from the shared parts. The date starts at the first of next month.
- [ ] Check it at 320, 412 and 1440 pixels in both themes and with the accessibility test. Commit.

### Task 15: Both companies, start to finish

**Files:** Create `e2e/second-company.spec.ts`. Modify `CLAUDE.md`, `.env.example`, `docs/VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md`.

- [ ] Run the complete browser tests as Falchion on both sizes; expect the same passes as before this plan.
- [ ] Run a made-up second company (own name, blue, `Europe/London`, 10:00 to 19:00, 2nd and 4th Saturdays off) on an empty throwaway database: sign in, check in, ask for leave, approve it, make the PDF report, read the email in the outbox. Expect no "Falchion" in any of them.
- [ ] Run the parity test, the production build, and the admin checks on MySQL and the Firestore emulator.
- [ ] Before going live, the owner compares **Company rules** on a preview with the table at the top, because the live settings may differ from the defaults. Stop here and ask for the owner's word.
