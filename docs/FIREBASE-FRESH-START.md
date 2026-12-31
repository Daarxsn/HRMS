# Starting fresh on Firebase

For when the old Aiven database cannot be recovered. The HRMS starts empty, with the standard settings,
holidays and policies, and the people in a list you fill in. If the old data can be exported, use
[`FIREBASE-CUTOVER.md`](FIREBASE-CUTOVER.md) instead.

Past attendance, leave history, approvals and other HR records are **not** brought back.

## 1. Fill in the staff list (HR)

Copy [`staff-list-template.csv`](staff-list-template.csv) to a folder **outside the project**, because it
holds personal details. Open it in Excel, replace the two example rows, and save it as
**CSV UTF-8 (Comma delimited)**.

| Column                 | Needed | What to enter                                                                                               |
| ---------------------- | ------ | ----------------------------------------------------------------------------------------------------------- |
| `employee_code`        | yes    | Unique for each person, such as `FX-0001`                                                                   |
| `full_name`            | yes    |                                                                                                             |
| `email`                | yes    | The Google account they sign in with. No other address will work                                            |
| `role`                 | yes    | `SUPER_ADMIN`, `ADMIN`, `EMPLOYEE` or `INTERN`. At least one person must be `SUPER_ADMIN`                   |
| `position`             |        | Job title. Empty means `Employee`                                                                           |
| `department`, `branch` |        | Empty means `General` and `COMPANY_CITY` (`Pune`)                                                                       |
| `phone`                |        | Format the column as Text in Excel, or it shortens the number                                               |
| `joined_on` | | `2025-06-01`. If Excel changes it to `01-06-2025`, that is read day first. Empty means the person is asked for it, once, when they first sign in |
| `probation_end_date`   |        | Empty means four months after joining                                                                       |
| `date_of_birth`        |        | Used for the birthday pass                                                                                  |
| `wfh_enabled`          |        | `yes` allows working from home at any time. Empty means no                                                  |
| `earned_leave_balance` |        | Earned Leave days left on **31 December 2026**, in whole or half days, up to 30. Leave it empty for interns |
| `works_as` | | Only for administrators, who check in, take leave and appear in reports like everyone else. Empty means employee rules, `INTERN` means intern rules, `NONE` is for a shared account that is not a person |

People whose phone or joining date is empty fill it in when they first sign in. Saving the joining date also sets
their probation and the Earned Leave balance for 31 December 2026, counted from the date. Only an administrator can
change the date afterwards, on the People screen. A shared account (`NONE`) can skip the form.

Nobody can approve their own request, whatever their access.

Attendance counts from the day the list is written, or from `--attendance-from=2026-12-23`. Nobody is marked absent
before that day, however early they joined. A Super Admin can change it under Office settings.

How leave behaves after a fresh start:

- **Earned Leave** begins with the balance in the list, and the monthly day is added from January 2027. Take
  off any Earned Leave already planned for the rest of December.
- **Casual, sick and floating leave** show the full yearly amount until 31 December, because leave already
  taken in 2026 is not recorded. They start again on 1 January, so they are right from then on.
- **Interns** get one day for each month worked, counted from their joining date, at most 12 in a year.
  It carries on over 1 January: every day taken since joining is subtracted. Leave taken before the
  fresh start is not recorded, so it is not subtracted.

## 2. Create the Firebase project

Follow steps 1 and 2 of [`FIREBASE-CUTOVER.md`](FIREBASE-CUTOVER.md): the project, the Mumbai database, the
key file, and the rules and indexes.

## 3. Check the list

In PowerShell, in the `server` folder. This writes nothing and needs no Firebase account:

```powershell
node --experimental-strip-types scripts/start-fresh-firestore.mts "<path to the list>"
```

It names each row that needs fixing, or shows the whole list. **Read the dates in it**: they are written out, so
a swapped day and month is easy to see.

## 4. Create the records

First say whose database it is. For Falchion Xeniaa:

```powershell
$env:COMPANY_KEY = "falchion"
```

For another company, set every `COMPANY_*` value from [`.env.example`](../.env.example) the same way. Its name goes
into the policies, and the office location is left empty for an administrator to set in Office settings. The first
line the command prints is the company's name: stop if it is not the right one.

```powershell
$env:FIREBASE_PROJECT_ID = "<project-id>"
```

```powershell
$env:FIREBASE_SERVICE_ACCOUNT = Get-Content -Raw "<path to the JSON file>"
```

```powershell
node --experimental-strip-types scripts/start-fresh-firestore.mts "<path to the list>" --to-production
```

If it stops half way, run it again: it adds whoever is missing and changes nothing else. The same command
adds more people later. It does not update people who are already there; edit them in the HRMS.

## 5. Go live

Follow steps 5 and 6 of [`FIREBASE-CUTOVER.md`](FIREBASE-CUTOVER.md): the Vercel variables, the deployment and the
checks. There are no old figures to compare with; check each person's Earned Leave against the list instead.

Then, in the HRMS:

- [ ] Add the 2027 holidays. Only the 2026 list is included.
- [ ] Check the office location and working hours in Settings. They are the original defaults, so any
      changes made in the old HRMS need making again.
- [ ] Ask everyone to check their own profile.

## If the old data turns up

- **Before anyone uses the new HRMS:** delete all collections in the Firebase console, then follow
  [`FIREBASE-CUTOVER.md`](FIREBASE-CUTOVER.md) from step 3. The copy refuses to run over a fresh start, because
  everyone would end up in it twice.
- **Afterwards:** keep the export safe. Merging it in is possible, but people have new record IDs, so it
  needs a script of its own.
