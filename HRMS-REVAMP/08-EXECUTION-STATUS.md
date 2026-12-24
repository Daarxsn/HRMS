# 08 — Execution status

Last updated: 24 December 2026, branch `ui-premium` (local, not pushed, not live).

Statuses follow the directive: Not Started, In Progress, Blocked, Implemented, Under Verification,
Verified, Completed. Nothing is marked complete without evidence. "Verified" here means checked by
the agent that built it. Independent review has not happened.

| Stage | Status | Evidence |
|---|---|---|
| 01 Discovery and baseline | Completed | `01-BASELINE-AUDIT.md`, `06-SCREEN-INVENTORY.md` |
| 02 Creative direction | Completed | `02-CREATIVE-DIRECTION.md`; the owner chose Concept C, Falchion Command, and red for actions |
| 03 Design system and motion | Verified | `04`, `05`; `client/src/app/system.css`, `client/src/lib/motion.ts`, laboratory at `/admin/lab` (development only) |
| 04 Product design, every screen | Verified | 11 employee and 18 admin views, photographed in both themes |
| 05 Production engineering | Verified | Commits `de81161`, `06573fc`, `3c61455` and the one after it |
| 06 Showcase film | Cancelled | The owner does not need it (24 December) |
| 07 Independent QA | Not Started | Needs a reviewer who did not build it |
| 08 Release | Awaiting Approval | Nothing goes to `main` without the owner saying so |

## Last work package: closing the audit gaps

| Gap found | What was done |
|---|---|
| Opening a person reloaded the list and lost the search | The list lives in `admin/team/layout.tsx`; the photo travels into the record |
| One failing page took down the whole app | `error.tsx` in both route groups keeps the menu working |
| Nothing said the device was offline | `ConnectionNotice` |
| No view of who was in on which day | Attendance map in Reports, from data already loaded |
| Clashing leave was easy to approve by accident | Requests names others asking for the same days, among requests still waiting |
| Audit trail showed raw codes | Plain words, one heading a day |
| Theme, segments, tabs and queue jumped | They move, and do not when less motion is asked for |
| Leave, Work from home and admin attendance shifted while loading | Layout shift is now 0, 0 and 0.001 |
| Admin phone bar showed unread notifications as waiting requests | Number removed from Requests |
| Unread notifications were shown only by colour | Spoken as well |
| About 800 lines of unused shared styles | Removed |

## Work package of 24 December: company colours, and a check of the whole app

- Every colour now comes from the brand guide or a mix of its colours, in both themes. The sign-in
  screen keeps its own old colours and matches the earlier build pixel for pixel in 34 views.
- Faults fixed on the screens: dates that stayed on yesterday after midnight, check-out after
  midnight, corrections with impossible times, double clicks on HR actions, lists that failed
  without a way to try again, squeezed text and an empty box on small phones, and a double focus ring.
- Faults fixed on the server, for both databases: a database error no longer signs people out, an
  administrator cannot change a Super Admin or their own balance, a changed email address must sign
  in again, checking out closes an open temporary exit, and only one encashment can wait at a time.

## For the owner to decide

- (Decided 24 December) Interns' leave carries on over 1 January. It is built on this branch and
  only takes effect once it is live.
- The 30-day Earned Leave ceiling counts everything ever earned, not the balance left.
- Approved leave cannot be cancelled in the app.
- Adding a fixed holiday does not change leave that was already requested.
- Only people with work from home switched on can ask for it, and never for tomorrow (24-hour rule).

## Known and not fixed

- Main content appears at 2.5 to 2.8 s on a slowed phone for some admin pages; the target is 2.5 s.
  The limit is downloading the scripts on a first visit.
- Google's sign-in script loads on every page, not only the sign-in page.
- The clash note in Requests does not know about leave that is already approved.
- Travelling marks need a recent browser. Older ones show the same marks without the movement.

## Next

1. Owner looks at the branch.
2. Independent review.
3. Release, when the owner says so.
