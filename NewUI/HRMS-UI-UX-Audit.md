# HRMS UI/UX Audit — Falchion Xeniaa People Portal

Audit date: 3 Dec 2026. Method: read-only. The app ran locally against a throwaway MySQL with seeded demo users and SMTP unset, and I drove it in Chrome. No application code was changed. No email was sent. Nothing was exported or downloaded. No records were created, edited or deleted.

**This is a partial audit. Read "What was not covered" before relying on the scores.**

## What was covered

| Area | Coverage |
|---|---|
| Admin routes (12) | Loaded at 1440. Layout, a11y, contrast and target-size metrics collected on each. Screenshots taken. |
| Employee routes (11) | Same, as a seeded employee (Aarav Mehta). Admin URLs were also checked for access control. |
| Responsive | Measured at 1536, 1440, 1366, 1280, 1100, 768, 390, 360. Page-level horizontal overflow checked on all routes. |
| API health | 816 API calls logged during the sweep. Zero non-2xx responses after the API restart (one 429 earlier — see F-04). Note: the first-pass page-overflow check used `documentElement.scrollWidth`, which hides body overflow when both have `overflow-x:hidden`. It was re-run on `body.scrollWidth` during the fixes; the only extra overflow found was the People stats strip at 360px (fixed). |
| Interactions | All 11 sidebar links, both header cluster menus, command palette, theme toggle, Add-a-person dialog, empty-submit on the leave form, keyboard focus ring, landmarks and skip link. |

## What was NOT covered (marked NOT VERIFIED)

- **Benchmarks.** I did not inspect MyFX POS, MyFX Payroll, K2 Journeys or Pratham International in this pass. I have no URLs or screenshots for the first two. Please send them. Until then, the "consistency with our standard" findings below are internal-consistency findings only.
- **Actions with side effects:** Check in / Check out (needs GPS/geofence), Export report (file download), Create account, Send leave request, Submit encashment, approve/reject on Requests, Office settings saves, document upload/download, and the grievance submit. None were submitted.
- **Not tested:** the 768px tablet navigation flow, whether the "Enterprise Benefits & L&D" header item has a real destination, spacing measurements on the dashboard card stack, charts with real data (the seed data is nearly empty), and the dark theme beyond toggling it.
- **Modules I got wrong in the first version of this report:** I said Onboarding and Offboarding do not exist. They do: the admin HR operations page (`/admin/hr`) has tabs for Command center, Lifecycle, Onboarding, Assets, Policies, L&D Claims, Grievances & PoSH, EL Encashments, Offboarding and Security. I only read the page heading in the first pass, so **those tabs were not audited** (task T-36). Still not present as screens: Payroll, Recruitment, Performance, Shifts. Routes found: Overview, People, HR operations, Attendance, Requests, Reports, Office settings*, Audit trail*, Holiday calendar (*super-admin only); employee: Overview, Attendance, Leave, WFH, Out of office, Notifications, Documents, Holiday calendar, Policies, Grievance, Profile.
- **Environment noise, not an app bug:** the Next dev overlay "1 Issue" is a hydration mismatch caused by a browser extension injecting `data-new-gr-c-s-*` (Grammarly) onto `<body>`.

## Deliverable 1 — Executive summary

Scores are my judgement from the coverage above, out of 10.

| Category | Score | One-line reason |
|---|---|---|
| UI quality | 7 | Cohesive warm-gold identity and good type hierarchy. Let down by the clipped header and sidebar chip. |
| UX quality | 6.5 | Clear page headers and empty states. Three overlapping navigation systems with different names for the same pages. |
| Functional quality | 8 | Everything exercised worked (links, menus, palette, validation, RBAC). Two risks: modals and the auth rate limit. |
| Design consistency | 6 | Button radius, height and weight vary across the app. Mixed neutral palettes. |
| Responsiveness | 6 | No page-level overflow anywhere. Header clips core controls at every common laptop width. |
| Accessibility | 6.5 | Strong basics: skip link, landmarks, labelled dialogs, one h1 per page. Weak contrast, focus ring, validation, small targets. |
| Production readiness | 6.5 | Fix the P0s and the P1s below before a client demo on a laptop. |

**Biggest problems:** (1) the top bar is wider than its container, so theme, notifications and profile are cut off on any window under ~1650px; (2) modals are positioned against the page, not the screen; (3) the production auth rate limit looks too tight for an office behind one IP.

## Deliverable 2 — Page-by-page audit

| ID | Page / module | Component | Current issue (evidence) | Recommended change | Priority |
|---|---|---|---|---|---|
| F-01 | All pages (shell) | Top bar `header.topbar` | Content is 1384–1413px wide inside a 844–1280px container, at every width 1100–1536. Theme toggle, Notifications and My profile sit past the right edge (checked in a real 1536px tab and at 1100/1280/1366/1440). Search chip is cut off. On the leave page the breadcrumb wraps to three lines. | Cut the header to what fits: move the cluster menus into the sidebar (it already has the same links) or collapse them under ~1700px. Add `min-width:0` and `flex-shrink` to the breadcrumb. Keep bell, theme and avatar pinned right. | P0 |
| F-02 | All pages (shell) | Page scroll container | `html` and `body` are `overflow-x:hidden` but the shell is 1651px wide in a 1526px viewport. Focusing or clicking an off-screen header control scrolls the whole shell sideways (`body.scrollLeft` 124.8, a blank strip appears on the right, it stays after a dialog closes). | Same fix as F-01 removes the cause. Also stop hiding the symptom with `overflow-x:hidden` on `body`. | P0 (same root cause as F-01) |
| F-03 | People (and any page with a modal) | Modal overlay | `.modal-overlay` is `position:fixed` but sits inside `.page-wrap`, whose `pageIn` animation uses `fill-mode: both` and leaves `transform: matrix(1,0,0,1,0,0)`. A transformed ancestor becomes the containing block for fixed children, so the overlay is page-height (1494px vs a 674px viewport) and the dialog is centred in the page. Verified on Add a person: dialog 170→762px in a 674px viewport, title clipped, Cancel / Create account below the fold until focus scrolls it. | Change the animation to `fill-mode: backwards`, or drop the transform at the end of `pageIn`, or render modals in a portal on `document.body`. Re-test every modal after. | P1 |
| F-04 | All authenticated pages | `/api/auth/*` rate limit | `server/src/index.mts:119` limits `/api/auth` to 40 requests per 15 min per IP in production, with no exemption for `GET /auth/me`. The client calls `/auth/me` on every full page load (`client/app/providers.tsx:86`). A 429 on `/me` occurred during the audit. 206 of 816 logged calls were `/auth/me`. Staff behind one office IP share one bucket. **Not verified in production** (depends on how the client IP is read behind Vercel). | Exempt `/auth/me` from the 40/15 min limiter, or limit only login routes (`/google` already has its own 10/15 min limiter). Key by IP plus session where possible. | P1 |
| F-05 | Header menus | Naming and destination | "Payroll & Attendance Reports — Monthly payroll reconciliation & PDF export" opens a page titled "Reports — Attendance and leave reporting"; there is no payroll in the app. Other labels: "Master Attendance Register" (sidebar: Attendance), "Team Directory & 4-Tier RBAC" (sidebar: People), "Enterprise Benefits & L&D — Course reimbursement claims & birthday passes" (destination not verified; no matching sidebar item). | Use one name per page across sidebar, header, palette and breadcrumb. Remove the claims about payroll and benefits unless the features exist. | P1 |
| F-06 | Navigation | Three nav systems | Sidebar, header cluster menus and the mobile bottom bar all list the same pages under different names and groupings (employee: sidebar "Overview" vs header "Dashboard"; "Leave & time off" vs "Leave & Remote"). | Keep the sidebar as the single primary nav. Use the header for breadcrumb, search, bell, theme and profile only. | P1 |
| F-07 | Command palette | Role filtering | Typing "audit" as an Administrator lists "Audit trail"; selecting it lands on "You don't have access to this view". The sidebar hides it correctly. | Filter palette entries with the same capability check the sidebar uses. | P2 |
| F-08 | Access-denied view | Active states | On the denied page the breadcrumb reads "Overview" and "Finance & Governance" is highlighted. | Derive the breadcrumb and active state from the requested route. | P2 |
| F-09 | Sidebar | Workspace chip | The "FX / Falchion Xeniaa" chip under the logo is clipped to about 16px, so its second line is cut off (visible in all screenshots). | Give the chip a min-height that fits two lines, or reduce it to one line. | P2 |
| F-10 | Mobile (390/360) | Data tables (Admin attendance etc.) | Tables scroll horizontally inside their card; the Status column is off-screen at 390px. | Stack rows as cards on small screens, or pin Person and Status columns. | P2 |
| F-11 | All forms | Validation | Empty submit on the leave form shows the browser's native bubble ("Please fill out this field."). No inline message, no `aria-invalid`, no `aria-describedby`, no live region. | Add inline, themed error text linked with `aria-describedby`, set `aria-invalid`, and move focus to the first error. | P2 |
| F-12 | Grievance | Reference input | The "e.g. FX-GRIEV-XXXX-X" field has no label or `aria-label`. | Add a visible label. | P2 |
| F-13 | Add a person dialog | Fields | Inputs have no `name` or `autocomplete` attributes. | Add `name` and sensible `autocomplete` values (name, email, tel). | P3 |
| F-14 | Admin Requests, Notifications | Headings | Heading level skips on both pages (flagged by the heading-order check; the exact levels were not recorded). | Fix the levels. | P3 |
| F-15 | Command palette | Search and scroll | Fuzzy match returns "Use dark appearance" for "audit"; the list shows two nested scrollbars. | Tighten matching; use a single scroll region. | P3 |
| F-16 | Sidebar | Active link | The active link has the class `nav-active` but no `aria-current="page"`. | Add `aria-current="page"`. | P2 |
| F-17 | All pages | Text contrast | Informative text measured at 2.4:1 (needs 4.5:1): `#a2aba6` and `#a1aaa4` on white at 12px ("2 Dec", "No pending requests right now"), and the "⌘ K" hint `#9aa59f` on `#f7f9f7`. The breadcrumb "/" at 1.36:1 is decorative and can stay. | Darken the muted text token to about `#6b756f` or darker (≥4.5:1 on white and on `#f7f9f7`). | P1 |
| F-18 | All pages | Focus ring | Focus ring is `2.4px solid rgba(218,175,81,.82)`. Gold on white is about 2.05:1 (calculated), under the 3:1 non-text minimum. | Use a darker gold or a two-colour ring (dark inner, gold outer). | P1 |
| F-19 | All pages | Target size | Standalone text links are 18–23px tall: "Open attendance" 126×18, "Full attendance" 162×18, "At the office? C…" 294×23, "Request correction" 151×23, "Request flex…" 144×23. WCAG 2.2 AA minimum is 24px. | Add vertical padding to reach at least 24px (44px on touch). | P2 |

## Deliverable 3 — Button and interaction audit

| Page | Element | Expected | Actual | Status | Required fix |
|---|---|---|---|---|---|
| Admin shell | 11 sidebar links | Navigate to the named page | All 11 navigate; the h1 matches each | Working | Add `aria-current` (F-16) |
| Admin shell | Header "People & Operations" and "Finance & Governance" | Open a menu with links | Both open; Escape closes; items are real links | Working | Labels and destinations (F-05) |
| Admin shell | Header "Enterprise Benefits & L&D" item | Open a benefits page | Destination not checked | Not Verified | Check href |
| Admin shell | Command palette (Ctrl+K) | Open a modal search | Opens as a labelled `aria-modal` dialog, focus goes to the input, Enter navigates, Escape closes | Working | Role filtering (F-07) |
| Admin shell | Theme toggle | Switch light/dark | Switches and switches back; label updates | Working | Off-screen at ≤1536px (F-01) |
| Admin shell | Notifications bell | Open notifications | Reachable by keyboard focus only; mouse target is off-screen | Design Issue | F-01 |
| Admin shell | My profile (header) | Open profile | Off-screen at ≤1536px | Design Issue | F-01 |
| People | Add a person | Open the dialog | Opens with focus on Employee ID; Escape closes and returns focus | Partially Working | Position against the page, not screen (F-03) |
| People | Create account | Create a provisioned user | Not submitted | Not Verified | — |
| Leave (employee) | Send leave request (empty) | Block with a clear error | Blocks with the browser's native bubble; no inline error | Partially Working | F-11 |
| Leave (employee) | Send leave request (filled), Submit encashment | Create a request | Not submitted | Not Verified | — |
| Admin Reports | Export report | Download a report | Not clicked (file download) | Not Verified | — |
| Admin Reports | Apply (date range) | Reload with the range | Not clicked | Not Verified | — |
| Attendance | Check in / Check out | Record a punch | Not clicked (needs GPS and geofence) | Not Verified | — |
| Admin Requests | Approve / Reject | Change a request status | Not clicked | Not Verified | — |
| Access control | Admin visits `/admin/audit` | Blocked for non-super-admin | "You don't have access to this view" | Working | F-07, F-08 |
| All routes | 12 admin and 11 employee routes | HTTP 200 and render | All 200; `/zz-not-found` returns 404 | Working | — |

## Deliverable 4 — Design system recommendations

These come from the values measured in this app. Adjust after we have the benchmark projects.

| Item | Observed | Recommended |
|---|---|---|
| Primary | Gold `#daaf51` fill with `#111` text (9.2:1, passes) | Keep. Add a darker gold for focus rings and text-on-white (≥3:1 and ≥4.5:1). |
| Neutrals | Cool grey `#f4f4f5` mixed with green-tinted whites `#fbfdfb`, `#fafcf9`, `#eff6ed` | Pick one family (warm or green-tinted) for page, card and tinted surfaces. |
| Muted text | `#a1aaa4`–`#a2aba6` (2.4:1) | One muted token at ≥4.5:1 on white and the page background. |
| Semantic | Greens `#67af7a`, `#dbece2`; red `#c9786f` | Define success / warning / danger / info as bg + text + border triples and reuse them on every badge. |
| Button heights | 34, 36, 39, 40, 42, 43, 44 | Three sizes: 32 (compact), 40 (default), 48 (touch/primary). |
| Button radius | 8, 9, 10, 11, 12, 999 | Two: 10px default and full pill for the punch button only. |
| Button weight | 400, 600, 700, 800 | 600 default, 700 for primary. Drop 800. |
| Button font size | 11–15px | 13px compact, 14px default. |
| Primary variants | `.button-primary` appears with two different radius, height and background combos | One primary, one secondary (`soft`), one tertiary (`text-link`). Remove `button-light` or merge it into secondary. |
| Touch targets | Text links 18–23px | Minimum 24px; 44px for touch. |
| Focus | 2.4px gold at 82% | 2px dark inner plus 2px gold outer, or a darker gold at ≥3:1. |
| Modal | Fixed overlay inside a transformed wrapper | Portal to `body`; max-height `calc(100dvh - 32px)`; sticky footer with the primary action. |
| Forms | Native validation bubbles | Inline error text under the field, linked with `aria-describedby`, `aria-invalid` set, focus on the first error. |
| Breakpoints | Sidebar 256px; the header never reflows at desktop widths (it fits again at 768px) | Collapse the header content below 1700px (or remove it, per F-06). Keep 768 and 390 as mobile breakpoints. |

Spacing, shadow, type scale and icon sizing were not measured systematically. I would not recommend values for them without that.

## Deliverable 5 — Priority change list

**P0 — Critical**
- **F-01 / F-02 Header overflow.** Make the top bar fit. Affects every page. Expected result: bell, theme and avatar always visible and clickable at 1280px and up, and no sideways shift when focusing them.

**P1 — High**
- **F-03 Modal positioning.** Fix the containing block. Affects every modal. Expected: dialog centred in the visible screen with its footer buttons visible.
- **F-04 Auth rate limit.** Stop counting `/auth/me` against the 40/15 min limit. Expected: no 429s on normal use from a shared office IP.
- **F-05 / F-06 Navigation naming and duplication.** One name per page, one primary nav. Expected: same label in sidebar, palette and breadcrumb; no promises of payroll or benefits that do not exist.
- **F-17 / F-18 Contrast and focus ring.** Muted text at ≥4.5:1, focus ring at ≥3:1.

**P2 — Medium**
F-07 palette role filtering · F-08 denied-page active state · F-09 sidebar chip · F-10 mobile tables · F-11 inline validation · F-12 grievance label · F-16 `aria-current` · F-19 link target size · button radius / height / weight consolidation · single neutral palette.

**P3 — Low**
F-13 input `name` / `autocomplete` · F-14 heading levels · F-15 palette matching and double scrollbar.

## Deliverable 6 — Implementation roadmap

1. **Phase 1 — Shell and critical fixes (F-01, F-02, F-03, F-04).** F-01, F-02 and F-06 touch the same header component. F-03 touches the page-transition CSS and every modal. F-04 is a one-line server change. Re-run `npm run test:e2e` and `npm run test:a11y`. Note the project's source-grep contract tests (`ui-contract`, `multi-page-routing`) assert on literal route and label strings in `App.tsx`, so renaming labels in F-05 means updating those assertions in the same change.
2. **Phase 2 — Tokens.** Consolidate colours (neutrals, muted text, focus), button sizes/radii/weights, semantic badge triples. Depends on nothing; unblocks phases 4 and 6.
3. **Phase 3 — Navigation.** Single naming list, palette role filtering, active-state fixes (F-05 to F-08, F-16).
4. **Phase 4 — Components.** Inline validation, modal sticky footer, labels (F-11, F-12, F-13).
5. **Phase 5 — Responsive.** Mobile table layouts, sidebar chip, tablet navigation check (F-09, F-10).
6. **Phase 6 — Accessibility polish.** Target sizes, heading levels, a final keyboard and screen-reader pass (F-14, F-19).

## Deliverable 7 — Final quality checklist

- [ ] At 1280, 1366 and 1440px, bell, theme and profile are visible and clickable on every page.
- [ ] Focusing any header control never shifts the page sideways.
- [ ] Every modal opens centred in the visible screen with its footer visible at 1366×650.
- [ ] No 429 after 100 page loads from one IP in 15 minutes.
- [ ] Each page has one name across sidebar, header, palette and breadcrumb.
- [ ] No label mentions a feature the app does not have.
- [ ] Informative text ≥4.5:1; focus ring and borders ≥3:1.
- [ ] All forms show inline errors with `aria-invalid` and `aria-describedby`.
- [ ] Standalone links and buttons ≥24px tall (44px on touch).
- [ ] One primary, one secondary, one tertiary button style app-wide.
- [ ] Palette hides pages the user cannot open.
- [ ] Tables are usable at 390px without hunting for the Status column.
- [ ] The not-verified side-effect actions have been walked through in a staging environment: check-in, export, create account, leave request, approve/reject, encashment, grievance submit.
- [ ] Benchmark comparison done against MyFX POS, MyFX Payroll, K2 Journeys and Pratham International.

---

## Implementation status (2026-12-03)

Branch `ui-audit-phase1`. The first batch is committed; the rest is in the working tree (not committed).

| Task | State | What changed |
|---|---|---|
| T-01–T-04 | Done | Header fits at all widths; modal overlay bug fixed (fill-mode); sticky desktop modal footer. |
| T-05, T-06 | T-05 done · T-06 needs a staging check | `GET /auth/me` skipped by the `/api/auth` limiter; real client IP is read behind Vercel (code reviewed, not confirmed live). |
| T-07–T-09 | Done | Header page menus removed; sidebar is the single primary navigation; one name per page. |
| T-10, T-11 | Done (light theme) | Muted and gold text ≥ 4.5:1 on 21 pages; focus ring ≈ 4.9:1. Dark theme and login not scanned. |
| T-12, T-13, T-25 | Done | Palette lists only pages the user can open, matches only what you type, has one scroll region; breadcrumb follows the requested route. |
| T-14, T-15, T-19 | Done | Sidebar chip no longer squeezed; tables stack into cards under 640px; text links ≥ 24px (44px on phones). |
| T-16, T-17, T-18, T-23, T-24 | Done | Inline validation (`ValidatedForm`) on 14 forms; labelled grievance field; `aria-current`; heading order; `name` attributes. |
| T-20–T-22 | Done | Button scale 32/40/48, radius 10px; one neutral grey family (385 colours); semantic success/warning/danger/info/neutral tokens in both themes. |

Deviations from the original task wording:
- **T-23:** autocomplete `name/email/tel` was not applied to Add a person. That form creates *another* person, so the browser would offer the admin's own details. Fields got `name` attributes and `autocomplete="off"`.
- **T-20:** `button-light` is kept as the on-dark variant with the same size, radius and weight; it was not removed.
- **T-04:** four of the dialogs were opened; the rest share the same `Modal` component.

New finding: the first pass read only the heading of `/admin/hr`. That page has Onboarding, Assets, Policies, L&D Claims, Grievances & PoSH, EL Encashments, Offboarding and Security tabs, which are **not yet audited** (task T-36).

---

## T-32 · Measured scales (admin Overview, People, Requests at 1440px; sidebar and header included)

What the app uses today, and the single scale to move to. Counts are elements on those three pages.

| Property | In use today | Recommended |
|---|---|---|
| Font size | 16 distinct values: 11px (131), 12px (93), 13px (57), 17px (23), 14px (21), 18px (9), 15px (5), 10px (4), 30px (4), 8px (3), 36px (3), 20, 24, 26, 28, 48 | 11 · 12 · 13 · 14 · 16 · 18 · 24 · 32 · 48. Drop 8, 10, 15, 17, 26, 28, 30, 36. |
| Font weight | 400 (136), 700 (123), 800 (46), 600 (38), 500 (13), 750 (3) | 400 · 500 · 600 · 700. Drop 750 and 800. |
| Corner radius | 16 distinct: 10px (77), 7px (26), 9px (20), 12px (18), 5px (14), 16px (12), 18px (12), 15px (11), 50% (10), 999px (10), 11px (7), 8px (3) | 6 · 10 · 14 · pill. Controls 10, cards 14, small chips 6. Buttons already use 10 (T-20). |
| Shadow | 19 distinct values (mostly small 1–2px elevations plus a 3px ring) | 3 elevations (sm `0 1px 2px`, md `0 2px 8px`, lg `0 12px 32px`) plus one focus ring. |
| Icon size | 13–21px: 19 (40), 15 (20), 17 (13), 18 (12), 16 (11), 14 (7), 13 (6), 21 (1) | 16 inline, 20 in navigation and headers, 24 only for empty states. |
| Row gap | 20 distinct: 11px (41), 6px (30), 9px (17), 7px (16), 8px (12), 10px (10), 4 (8), 16 (7), 14 (7), 15 (5), 12 (5), 5 (4) | 4px grid: 4 · 8 · 12 · 16 · 24 · 32. Odd values (5, 7, 9, 11, 15) round to the nearest. |
| Card padding | 18/20 (4), 18/19 (2), 22/22 (2), 20/20 (2), 26/30 (1) | 20px all round; 24px for hero cards. |

Not changed in code: moving every value is a large visual change across an 8,000-line stylesheet, so it needs a decision on the scale first.

---

## T-34 · Dark theme: first scan (Overview and People at 1440px)

Not fixed. Text that fails 4.5:1 in dark mode, grouped by source:

| Text | Colour on background | Ratio |
|---|---|---|
| Bold figures in stat cards (`b`) | #4a5d54 on #18181b | 2.5 |
| `.stat-meta`, small captions, some `span` | #666666 on #18181b | 3.1 |
| Sidebar `.nav-caption` (section labels) | #71717a on #0e1117 | 3.9 |
| `em` inside cards | #475569 on #1f1f23 | 2.2 |
| `.eyebrow` labels | #334155 on #09090b | 1.9 |
| Super Admin `b` in the sidebar | #931314 on #0e1117 | 2.1 |
| Avatar initials | #49725b on #dbece2 | 4.45 (light tile, near-miss) |

Cause: these colours are fixed hex values from the light palette that the dark theme does not override. Fix is one override block mapping them to the dark text tokens. Some "light surface in dark mode" hits (`#fafcf9`, `#f8f8f9`) also remain, meaning a few panels do not switch theme.

---

## T-36 · HR operations tabs (all 10 walked at 1440, 768 and 390px)

Tabs: Command center, Lifecycle, Onboarding, Assets, Policies, L&D Claims, Grievances & PoSH, EL Encashments, Offboarding, Security.

**Result after fixes:** no sideways scroll, no clipped elements, no contrast failures, no unlabeled controls and no targets under 24px on any tab at any of the three widths.

### Fixed

| # | Finding | Fix |
|---|---|---|
| H-1 | **Every tab except Command center led to a 404.** Clicking a tab navigates to `/admin/hr/<tab>`, but only `app/admin/hr/page.tsx` existed (no dynamic route, no rewrite). A click did a full reload to "We couldn't find that page"; refresh or a shared link did the same. | Added `client/app/admin/hr/[subTab]/page.tsx` (same admin guard). Verified: click updates the URL, `/admin/hr/learning` opens L&D Claims with that tab selected. `multi-page-routing.test.ts` now requires the file. |
| H-2 | 17 inputs had only a placeholder: people search, asset tag/name/category, emergency-contact name/relationship/phone/email, both rejection-reason boxes, last working day, separation reason, and the lifecycle-event date/title/department/branch/notes. | Added `aria-label`s. |
| H-3 | Tabs were buttons with `role="tab"` only: no `aria-controls`, no `tabpanel`, every tab in the tab order, no arrow keys. | Tablist label, `aria-controls`/`id` pairs, `role="tabpanel"` wrapper (grid, gap inherited, layout unchanged), roving `tabindex`, Left/Right/Home/End move focus with wraparound; Enter or Space opens the tab. Verified in the browser. |
| H-4 | The active tab could sit half off the right edge of the tab strip ("Securi"). | The active tab is scrolled into view. |

### Not fixed — your call

| # | Finding | Suggestion |
|---|---|---|
| H-5 | **Rate limit blocks the whole page.** `server/src/routes/enterprise.mts` limits each admin to 160 requests per 15 minutes on *reads and writes alike*. One HR page load makes 6 of them, so about 26 loads in 15 minutes ends in "Workspace unavailable · Request failed (429)" with no way to recover but waiting. Hit it three times during this audit. | Apply `adminLimiter` to the write routes only (reads already sit under the global `/api` limit of 600), or fetch only the active tab's data instead of all seven endpoints on every mount. Security control, so not changed here. |
| H-6 | Moving from Command center to any other tab remounts the page and re-fetches everything (the two routes are different pages). | Use one optional catch-all route so tab changes don't remount. |
| H-7 | The Onboarding, Assets, Policies, Offboarding and Security actions are plain `div`s, not forms: Enter does not submit, and there is no inline validation (T-16 only covered the 14 real `<form>`s). Some handlers return silently when a field is empty (for example Start offboarding without a date), with no message. | Wrap in `ValidatedForm` and add `required`. |
| H-8 | Tab strip is a sideways scroller with no visible cue that more tabs exist beyond the right edge. | Edge fade or a scroll affordance. |

### Not checked
- The three Lifecycle dialogs (Lifecycle event, Emergency contact, HR document) were not opened in the browser: the page hit the rate limit (H-5) first. Their fields are labelled (H-2); they use the shared `Modal` checked in T-04.
- Forms were not submitted, so no records were created.

## T-37 · T-38 · T-39 · T-40 · HR operations follow-ups (2026-12-03)

Closes H-5, H-6, H-7, H-8 from T-36, and the "not checked" dialogs.

### T-37 · 429 lock-out (H-5) — fixed
- `enterprise.mts`: the per-admin limiter (160 per 15 min) is off the ten HR **read** routes. Writes and the HR document download keep it, matching the `admin.mts` convention (only mutations limited). Reads still sit under the global `/api` limit.
- Contract test added to `production-contract.test.ts`: reads must not use `adminLimiter`; writes and the document download must.
- Check: a throwaway build served 201 consecutive HR reads, all 200. The old code returned 429 after 160.

### T-39 · Stay mounted across tabs (H-6) and scroll cue (H-8) — fixed
- First attempt (one catch-all path route) did **not** fix it: in the App Router a different path segment still remounts the page, so every endpoint refetched on tab change and on back/forward. A changed query string does not remount.
- Final design: canonical URL is `/admin/hr?tab=<tab>`. An optional catch-all (`[[...subTab]]`) keeps old `/admin/hr/<tab>` links working by redirecting; paths with two or more segments return 404.
- Browser check: five tab clicks plus back, back, forward = **0** new HR fetches (14 on first load); selection follows the URL; `/admin/hr/learning` redirects to `?tab=learning`; `/admin/hr/people/x` is a 404.
- Tab strip: soft edge shadow on the side where more tabs are hidden (scrolling-shadows technique, light and dark). A competing `background:` shorthand had higher specificity and reset it to none; fixed by matching the selector.

### T-38 · Form validation (H-7) — fixed
Converted to `ValidatedForm` with visible labels, `required`, Enter-to-submit, inline errors, and focus on the first error:
Onboarding add task · Assets register asset · Policies create/edit · Offboarding start separation · Security revoke session · Lifecycle event, Emergency contact and HR document dialogs.
- `ValidatedForm` now treats a whitespace-only value in a required field as missing (previously passed the native check, then the handler returned silently).
- Silent returns replaced by messages (offboarding without a date, revoke with no employee, etc.); revoke explains when the chosen account is inactive; HR document shows an oversize-file message.
- Browser check, empty submits only (nothing created): all eight forms showed the right messages under the right fields.
- Left as is: the two rejection-reason dialogs and grievance update. The server treats those fields as optional.

### T-40 · Lifecycle dialogs — new bug found and fixed (desktop)
- All three dialogs rendered **below the page, off-screen** (top at 1706 px in a 674 px viewport): the HR page's own `Modal` used `.modal-backdrop` / `.modal`, which have no base CSS (only a dark-theme override). Anyone clicking Lifecycle event, Emergency contact or Upload HR document saw nothing happen.
- Fix: the HR `Modal` now uses `.modal-overlay` / `.modal-card` / `.modal-heading`, the same styled classes as the rest of the app. Verified at 1536×674: centred, fits, backdrop, Escape closes, body scroll lock released.
- **Still to check:** 390×700 (mobile bottom-sheet behaviour of `.modal-card`).

## T-41 · HR cards had no inner padding (reported from screenshots, 2026-12-03)

- **What you saw:** headings, values and figures touching the card border ("Workforce pulse", "Attendance trend", "Casual … 2 approved"), a very tall empty "Organization shape" card, a stub-sized attendance bar, and a truncated tile label.
- **Cause:** `.card` has no padding anywhere in `styles.css`, in any commit I scanned back through history. The HR page, employee documents, policies and grievance pages (all `.enterprise-page`) have always rendered flush. **My earlier audit passes checked overflow, contrast and labels but not "content touching the border", so this was missed.**
- **Fixed (`styles.css`, `EnterpriseHRPage.tsx`):**
  - `:where(.enterprise-page .card) { padding: 22px }` (16px under 720px). Specificity 0, so any card that sets its own padding still wins.
  - `.enterprise-grid { align-items: start }`: cards no longer stretch to the tallest neighbour. Readiness list is two columns from 1100px.
  - Attendance trend bars scale to the busiest value across months instead of fixed multipliers (present x4 %, late/absent x10 %).
  - Metric tile labels: slightly tighter and allowed to wrap, because the new padding made "Onboarding completion" truncate. Tile grid fits 4 or 5 tiles.
- **Checked:** all ten HR tabs at 1536px (no overflow, no clipped labels), Overview at 390px (no overflow). Not looked at in the browser: the employee Documents, Policies and Grievance pages, which share the padding rule.
- **Not an app bug:** the sidebar looks cut off on the left in your screenshots. The browser window is partly off-screen (the back button and address bar are cut too).

### T-41 follow-up · employee Documents, Policies and Grievance pages (checked 2026-12-03)
- **Documents:** padded card (22px), empty state centred, no overflow at 1536 or 390px.
- **Policies:** the panel keeps its own 30px padding (the zero-specificity rule stepped aside as intended); list clean at 1536 and 390px.
- **Grievance:** padded at 1536px. At 390px it was already broken, with or without the new padding: the report form and tracker sat in an inline two-column grid with no responsive rule, so the form was squeezed to about 166px and its 218px fields ran outside the card. Fixed with a `.grievance-layout` class that stacks under 900px (cards 308px wide, no overflow).
- **Noticed, not changed:** the grievance "Submit Confidential Report" button is disabled until the form is valid, with no message saying why. Same pattern T-38 fixed on the HR forms. Placeholder text on that form renders bold.

### Grievance form: disabled buttons and unnamed fields — fixed (2026-12-03)
- **Disabled buttons:** both "Submit Confidential Report" and "Track" stayed disabled until the fields were valid, so the form's own validation messages could never appear and the user got no hint why. Both are enabled now (only disabled while a request is in flight). Empty submit shows "Subject is required." and "Detailed statement and evidence is required." under the fields, with a summary and focus on the first.
- **Spaces and short text:** a statement that is long enough only because of spaces used to return silently; the handler now says "Describe the issue in at least 10 characters (spaces do not count)." The textarea also has `minLength={10}`, and `ValidatedForm` says "<Field> must be at least N characters." for typed input.
- **Found while testing, shared bug in `ValidatedForm`:** `labelOf` took the first `<span>` in a label, which after the first failed submit was the error message itself, so a second submit read "This field is required. is required." It now ignores the error span and falls back to the label's own text. The two fields also got explicit `aria-label`s, because the portaled error text otherwise became part of their accessible name.
- **Placeholders:** `.enterprise-page .input::placeholder` is now weight 400. They inherited the bold weight of typed values, so empty fields looked filled in.
- **Checked:** invalid input only, nothing filed. Not exercised: the browser's own too-short check fires only on typed input, so the new "at least N characters" wording was verified by reading the code, not in the browser.

---

## Code style cleanup, step 1: Prettier + ESLint

**Status: done.** Commits `e96956a`, `e846698`, `0ac6a98`, `746141b` on `ui-audit-phase1`.

- **Prettier** (`.prettierrc.json`: single quotes, width 100, trailing commas) applied to 67 files. `prettier --debug-check` reports **no AST change** in any file, so the reformat cannot change behaviour. Longest client line went from 11,229 to 218 characters. `App.tsx` is now 11,724 lines (it was 2,621 minified-ish lines): this is why the next step, splitting it, matters.
- **Contract tests** that read source as text would have broken (69 assertions). They now go through `tests/support/tolerant-assert.mjs`, which widens a pattern only where Prettier may change layout; tokens and their order are still required. 464 text assertions pass, plus the policy, ui-contract, production-contract and client smoke suites; server typecheck clean.
- **ESLint** added to client (`eslint-config-next`) and server (`typescript-eslint`). Baseline: **0 errors, 288 warnings** (`any` 177, unused vars 45, exhaustive-deps 16, React Compiler advisories 38). Run `npm run lint`, `npm run format:check`.
- `.git-blame-ignore-revs` lists the reformat commit so `git blame` still shows the real author.

**Found while linting (not fixed, behaviour change):**

- `App.tsx` ~9333: `assetUrl(...) + "?v=" + Date.now()` runs during render, so the profile photo URL changes on every re-render and the browser refetches it each time. Store the version in state once (as `photoVersion` already does elsewhere) and reuse it.
- `App.tsx` ~7152: `setModalError` is used in callbacks above its `useState` declaration. Works today because the callbacks run later; reorder when the file is split.

**Not done:** CI (`.github/workflows/ci.yml`) does not yet run `format:check` or `lint`; add both once the warning count is acceptable.
