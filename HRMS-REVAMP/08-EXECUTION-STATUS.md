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
| 06 Showcase film | Not Started | Comes after the owner has seen the app (directive, section 29) |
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
4. Showcase film.
