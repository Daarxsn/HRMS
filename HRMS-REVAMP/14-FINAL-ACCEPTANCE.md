# 14 — Acceptance

Assessed 24 December 2026 by the agent that built it. **This is a self-assessment, not sign-off.**
Independent review: **pending**.

## Gates

| Requirement | Result |
|---|---|
| Existing functionality | Met in tests: 90 server tests, API integration, 40 desktop and 41 phone browser tests pass; 3 and 2 are skipped by design |
| Screen and theme coverage | Met: 29 views in both themes |
| Layouts at 320, 360, 390, 430, 768, 1024, 1280, 1440, 1920 | Met: 522 combinations, 0 faults |
| Automated accessibility rules, WCAG 2.2 AA, with contrast | Met: 0 faults at 390 and 1280 px, both themes, signed-in pages |
| Screen reader used by a person | **Not verified** |
| Keyboard | Partly verified: dialogs, record panel and focus return |
| Main content within 2.5 s | **Not met everywhere**: 2.4 to 2.8 s, slowed phone, empty cache |
| Layout shift under 0.1 | Met: highest 0.089 (employee Attendance) |
| Response under 200 ms | Met in the lab: highest 128 ms, two interactions a page. Not measured with real users |
| People finishing real tasks, 95% | **Not measured** |
| Sign-in screen unchanged | Met: identical to live above 475 px; phones carry the approved fit |
| Independent acceptance | **Pending** |
| Production release | **Needs the owner's approval** |

Speed figures: production build on this computer, 1.6 Mbps, 150 ms delay, processor slowed four
times, test data. The live site also has the distance to its database, which was not measured.

## Scorecard

| Category | Weight | Score | Why, and what holds it back |
|---|---:|---:|---|
| Composition and hierarchy | 12 | 8.8 | One clear lead on each screen; HR tabs are still plain lists |
| Brand and colour | 10 | 9.0 | One palette from tokens in both themes; taken from the brand guide on 24 December |
| Cinematic sophistication | 10 | 7.8 | Held back on purpose in working screens; film cancelled by the owner |
| Motion | 10 | 8.8 | Theme, person, queue and marks move with a reason; no recorded review of smoothness on a real phone |
| Enterprise experience | 12 | 8.8 | Attendance map, clash note, kept search; no saved views or bulk decisions |
| Typography and spacing | 8 | 9.0 | One scale throughout |
| Component consistency | 8 | 9.0 | Shared parts and a laboratory; HR tabs still carry some styling of their own |
| Responsive | 8 | 9.3 | 522 layouts without a fault; no physical devices |
| Accessibility | 7 | 9.0 | No automated faults; no person has tested it |
| Performance | 5 | 8.0 | Steady and responsive; first load narrowly misses |
| Functional preservation | 7 | 9.5 | All suites pass |
| Originality | 3 | 8.5 | Working-day line and attendance map are its own |

**Weighted total: 88/100. The target was 97.** It is not met, and no wording should suggest it is.
The largest gains left are a first load under 2.5 s, testing with real people, and an
independent review.
