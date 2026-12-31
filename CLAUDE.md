# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Falchion Xeniaa HRMS — employee + administrator workplace portal. npm-workspace monorepo: `client/` (React UI) and `server/` (Express API), MySQL backing store.

## Commands

Run from the repo root unless noted. Node 22+ required.

- `npm install` — installs all workspaces.
- `npm run dev` — runs API (server) and web (client Next.js, port 3000) together via `concurrently`.
- `npm run build` — builds client then server.
- `npm run typecheck` — typechecks both workspaces.
- `npm run lint` — ESLint on both workspaces (`client/eslint.config.mjs`, `server/eslint.config.mjs`). Legacy debt rules (`any`, unused vars, React Compiler advisories) are warnings; flip each to `error` once its count hits zero.
- `npm run format` / `npm run format:check` — Prettier (`.prettierrc.json`). Format before committing; the contract tests read source as text through `tests/support/tolerant-assert.mjs`, so layout changes do not break them.
- `npm test` — root policy tests (vitest) + full server test suite (`node --test`).
- `npm run test:policy` — just the root vitest suite (`tests/policy-math.test.ts`).
- `npm run test:e2e` / `npm run test:a11y` — Playwright browser tests in `e2e/`.
- `npm run db:migrate` / `npm run db:seed` / `npm run db:audit` — schema, fixtures, integrity audit.

Single tests:
- Server (one file): `cd server && node --experimental-strip-types --test test/policy.test.ts`
- Server has many narrow suites (`test/security.test.ts`, `test/rbac-and-role-management.test.ts`, `test/email-outbox.test.ts`, …) — see `server/package.json` `test` script for the full list; run them individually the same way.
- E2E (one file): `npm run test:e2e -- e2e/smoke.spec.ts`

Not in `npm test` but run by CI (`.github/workflows/ci.yml`): `npm run test:smoke --workspace client`, and in `server`: `test:integration` (needs a migrated + seeded DB and `DEMO_AUTH_ENABLED=true`), `db:verify`, `test:migration-rehearsal`, `test:backup-restore`. CI also runs `npm audit --omit=dev --audit-level=high` and builds `server/Dockerfile`, asserting the container runs as non-root uid 1000. `worker:email` runs the outbox worker from `dist/` (needs `npm run build` first).

TypeScript runs natively — dev, tests, migrate and seed all use `node --experimental-strip-types` on `.mts`/`.ts`. There is no build step for local dev or tests; `npm run build` (tsc) is only for production/typecheck.

### Local setup gotchas

- Needs a running MySQL. Copy `.env.example` to `server/.env`, then `npm run db:migrate` and `npm run db:seed`.
- `db:seed` throws unless `HRMS_TEST_SEED_ENABLED=true` (and always in production) — isolated dev/test DBs only.
- Keep `PORT=3001` in `server/.env`. The server defaults to 8080 without it, but Next dev proxies `/api/*` to `INTERNAL_API_ORIGIN || http://127.0.0.1:3001` (`client/next.config.mjs`), so any other port breaks the web app.
- Starting the API applies pending migrations to whatever DB `server/.env` points at. Check `DB_HOST` before `npm run dev`, seeding or E2E; real environment variables override `.env`, so a throwaway DB can be targeted without editing it.
- Playwright (`playwright.config.ts`) starts `npm run dev` itself, or reuses a server already on port 3000, and expects a migrated, seeded DB with `DEMO_AUTH_ENABLED=true`. It has desktop + Pixel 7 projects (`--project=chromium` / `mobile-chromium`) and a 10-minute global timeout; pass `--workers=1` locally, since the specs share demo users and one DB. If the API is not on 3001, set `PLAYWRIGHT_API_URL` (including `/api`) for the specs and `INTERNAL_API_ORIGIN` for Next.
- `client/AGENTS.md` warns this Next.js version (16) has breaking changes: read `node_modules/next/dist/docs/` (hoisted to the repo root) before writing Next-specific code.

## Architecture

### Client — Next.js App Router

The client (`client/`) is a single Next.js 16 App Router app (React 19). An earlier Vite SPA (a ~2800-line `App.tsx`, `react-router-dom`, and a `router-bridge.tsx` shim) was fully removed — ignore any older doc or code comment that still mentions `App.tsx`, `EnterpriseHRPage.tsx`, the `<Routes>` fallback tree, or a `react-router-dom` alias. There is no Vite build in `client/` anymore (`client/dist` is a stale legacy artifact; see the server note on the static fallback).

- **Routing** is file-based under `client/src/app/**`, split into three route groups, each with its own `layout.tsx`:
  - `(auth)` — just `/login`.
  - `(portal)` — employee self-service (`attendance`, `leave`, `wfh`, `calendar`, `policies`, `profile`, `documents`, `ask`, `grievance`, `notifications`, `out`, and the home `page.tsx`).
  - `(admin)` — admin/HR. The real screens are the `admin/*` tree (including `admin/hr/[[...subTab]]` and `admin/team/[id]`); top-level `approvals`, `team`, `reports`, `audit`, `settings` and `admin-attendance` are only legacy redirects into it.
  - `admin/team/layout.tsx` renders the People list for both of its pages, so opening a person keeps the search. The portal/admin layouts wrap pages in access gates (`PortalAuthGate`, `AdminGate`) from `src/components/layout`.
- **App state** is one React context. `client/src/app/providers.tsx` (`AppProviders`) wires `GoogleOAuthProvider`, session boot, toast, notifications and theme, and provides `AppContext` (defined in `client/src/lib/app-context.tsx`). Screens read it with `useApp()`.
- **API calls** go through `client/src/lib/api.ts` (`get`/`post`/… helpers against `/api/*`). Other shared logic sits in `src/lib/`: `auth-utils.ts`, `nav.ts`, `role-info.ts`, `location.ts`, `pdf-report.ts`.
- **Components** are in `client/src/components/`: `ui/` (design-system primitives — `Button`, `Card`, `Drawer`, `EmptyState`, … each with a co-located `.module.css`), `layout/` (`PortalShell`, `CommandPalette`, `NotificationPopover`, the gates), and `hr/` (enterprise HR tabs — `HrAssetsTab`, `HrGrievancesTab`, `HrLearningTab`, `HrEncashmentsTab`, `EnterpriseShared`, …).
- **Styling**: colour tokens are defined once, at the top of `client/src/app/system.css`, from the colours in the brand guide and mixes of them (`globals.css` only holds page-wide element rules); every shared part (buttons, fields, cards, tables, dialogs, and the `fx-*` layout patterns such as `.fx-stack`, `.fx-cluster`, `.fx-toolbar`) is in the same file, loaded right after `globals.css`; everything else is co-located CSS modules (`*.module.css`). There is no `styles.css`. Light/dark is `data-theme` on `<html>` (stored in `localStorage` as `hrms-theme`), so colour text and surfaces with the `--ui-*`, `--sem-*` and `--accent*` tokens, which switch with the theme, not hex literals (`client/test/smoke.ts` fails on fixed colours in the main screens). The sign-in screen (`(auth)/login`) is the exception: the owner wants it left as it is, so its old rules and its own copy of the old colours live in `login.module.css`, scoped to that page: a change to the shared colours must not reach it. What the owner did ask for there is at the end of that file: light on the wall emblem, a window that follows Pune time (`client/src/lib/pune-sky.ts`, pictures made from the same photo), a short photo on phones, and the `sign-in` movement into the home page. Movement between states goes through `withMotion` in `client/src/lib/motion.ts` (styles at the end of `system.css`), a figure that can change is shown with `Rolling` (it moves only on a real change, never on first sight), the check-in button and the day line are tied together by `data-day`, and `/admin/lab` shows every shared part in development only. Run Prettier from the repo root, never from `client/`, or it reformats CSS the ignore file protects. Red is for actions, gold for the brand and allowances left. Write codes and statuses in plain words with `client/src/lib/words.ts`. Brand reference is `client/FX Brand Guidelines.pdf`; the UI/UX audit and its task trackers are in `NewUI/`.
- **Phones (760px and below)** get an app layout, in browsers and in the Android app alike (it shows the live site). Staff have five tabs (Home, Days, Request, Leave, Me) and no menu; `/me` lists every page that is not a tab, and `PHONE_PARENT` in `PortalShell.tsx` says which tab each inner page goes back to, so a new staff page needs a row in both. Request opens `RequestSheet`, whose links carry `?ask=…`; the page answers with `useAsk` (`client/src/lib/phone.ts`) by opening its form. `Drawer` is a side panel on a computer and a bottom sheet on a phone. A new kind of sheet or dialog must call `closeOnBack` (same file), or Back leaves the page with it open; the Android app relies on it too (`closeTop`). The apps are in `mobile/`: read `mobile/README.md` first. Use `useIsPhone` only when a screen is put together differently there (`PhoneDay`, the two-step leave form); looks belong in CSS. Administrators have the tabs Today, Requests, People, Days and More; `/admin/more` (the same `MeClient`) lists the rest, so a new admin page needs a row in `adminGroups` there as well as in the sidebar. On phones `/admin` is put together in `PhoneToday.tsx`, `/admin/hr` without `?tab=` is a list of its sections, and dates are chosen with `DateBar`. `/admin/approvals?details=1` adds the leave left and who else is away, which costs extra reads, so only the phone's Requests page asks for it.
- Navigate the Next way — `next/navigation` and `next/link` directly. Next dev serves on port 3000 and proxies `/api/*` to `INTERNAL_API_ORIGIN || http://127.0.0.1:3001` in development via `next.config.mjs` `rewrites`.

**Source-grep contract tests.** `server/test/ui-contract.test.ts`, `server/test/multi-page-routing.test.ts` and `client/test/smoke.ts` read client source as text and `assert` on literal strings, all via `tests/support/tolerant-assert.mjs` (so pure formatting changes don't break them). `multi-page-routing.test.ts` asserts each route has its own `page.tsx`; `smoke.ts` recursively reads `client/src/{app,components,lib}` plus `globals.css` and the CSS modules, checking ARIA attributes, UI copy and API paths; `ui-contract.test.ts` reads `src/app/layout.tsx`, `src/lib/api.ts`, files under `src/app/**` and `vercel.json`. Renaming a route, moving a component, or editing UI copy / an API path can fail these even though the app works — update the assertion in the same change. A new page needs both its `client/src/app/<group>/<route>/page.tsx` and a matching literal in `multi-page-routing.test.ts`.

### Server — Express 5 + mysql2

- Entry `server/src/index.mts` builds the Express app, mounts route modules from `server/src/routes/*.mts` under `/api/*` (`auth`, `attendance`, `leave`, `months`, `workplace` at `/api`, `admin`, `account`, `ask`, `enterprise`, internal `email-outbox` and `timer`), exposes `/api/health{,/live,/ready}`, and, if `client/dist` (the legacy Vite build) exists, serves it as a static SPA fallback — the Next build is not served by Express. It exports `app` as default (Vercel function) and only calls `listen` when not on Vercel / not in test.
- **Two databases.** `DATA_BACKEND` picks `mysql` (default) or `firestore`. All database code is in `server/src/store/`, where every function has both versions; routes contain no SQL. Read `docs/FIREBASE-MIGRATION.md` before changing a store: unique guards, `stamped()`, month summaries and the read budget. Production startup checks the settings of the chosen one (`production-config.mts`, `db.mts`).
- `db.mts` is the single mysql2 pool. **`namedPlaceholders` is on — write SQL with `:name` params**, call `query(sql, { name })` / `transaction(...)`. `undefined` params are coerced to `null`. `dateStrings: true`, `timezone: 'Z'`.
- Migrations are numbered SQL files in `server/migrations/` (`NNN_*.sql`), recorded in `schema_migrations` with a SHA-256 checksum. One runner:
  - `migrate.ts` (`npm run db:migrate`): preflight checks, and it fails if an applied file's checksum changed. Never edit an applied file, add the next numbered one (the only exception is a hard-coded legacy checksum allow-list for `006`).
  - **No migration runs on boot**: run `npm run db:migrate` by hand on a MySQL database. Firestore, and so production, has none.
- Request validation is zod via `validate(schema, input)` in `validate.mts` (throws a 400); shared `idSchema` / `dateSchema` / `timeSchema` live there too, along with the central `errorHandler`.
- `.mts` ESM throughout; always import with the explicit `.mts` extension.

### Auth & RBAC

- Google Sign-In only, against a provisioned-employee allowlist (no domain rule). Session is a signed JWT in an HTTP-only cookie, backed by an `employee_sessions` row; logout bumps `session_version` for server-side revocation. `requireAuth` in `security.mts`.
- An ADMIN or SUPER_ADMIN with `employees.works_as` set to EMPLOYEE (the default for new administrators) or INTERN is also staff: `people.mts` decides who counts as staff (`worksAs`, `staffSql`, `staffFilter`), so never test `role IN ('EMPLOYEE','INTERN')` directly. `joined_on` may be null until the person enters it at first sign-in, attendance is counted from the setting `attendance_starts_on` (`countedFrom`), and nobody may decide their own request (`assertNotOwnRequest`).
- Roles live in `security.mts`: `isAdmin` / `isSuperAdmin` / `isIntern`, `platformFor` (`ADMIN` vs `PEOPLE`), and `accessFor` which returns the capability list that gates both platforms. Add new capabilities there, not ad hoc per route.
- Demo sign-in (`/api/auth/demo`) is hard-disabled unless `NODE_ENV!=='production'` and `DEMO_AUTH_ENABLED==='true'`; used only for seeded E2E.

### Side-effect services

- **File storage** (`object-storage.mts`): local `server/private-uploads/` outside production; Vercel Blob (private) when `NODE_ENV=production` or on Vercel, which requires `BLOB_STORE_ID` (on Vercel only) or `BLOB_READ_WRITE_TOKEN`. Readiness is reported on `/api/health/ready`.
- **Email** is a durable outbox, not inline sends: request flows enqueue rows (`email-outbox.mts`, retry with backoff, row leases) that are drained either by `worker:email` or, on serverless, by a cron hitting `/api/internal/email-outbox` guarded by `EMAIL_OUTBOX_CRON_SECRET` (`.github/workflows/email-outbox-worker.yml`), and by the timer below. Delivery is SMTP (`mailer.mts`); routing rules live in `email-routing.mts`.
- Boot fails fast in production: `index.mts` calls `assertProductionConfiguration` (`JWT_SECRET` ≥32 bytes, `APP_ORIGIN`, `GOOGLE_CLIENT_ID`) and `db.mts` throws without `DB_NAME`/`DB_USER`/`DB_PASSWORD`.

### One copy per company

The code runs as a separate copy for each customer. Whose copy it is comes from the `COMPANY_*` variables (`.env.example`), read once by `server/src/company.mts` and `client/src/lib/company.ts`: the same code twice, because the two services are built apart; `tests/company.test.ts` runs on both. With none set it is Falchion Xeniaa, exactly as before, and a gap in another company's settings stops the build or the start instead of showing Falchion. Never write the company's name, city, address, colours or time zone anywhere else: use `company`, `/brand/<file>` for logos, the colour tokens, and `TIME_ZONE` / `instantAt` (`policy.mts`, `client/src/lib/zone.ts`). `indiaDate` and similar names follow the company's clock. `tests/company-name.test.ts`, `zone.test.ts` and `brand-colours.test.ts` fail otherwise, and `tests/company-parity.test.ts` holds Falchion's emails and report to the byte: never update its snapshot to make it pass. Falchion's sign-in screen is its own; others get `login/PlainLogin.tsx`. Its rules (hours, days off, leave) are in the database: see the policy engine below. `e2e/second-company.spec.ts` walks another company through its first day; it is run by hand, its first lines say how.

### Policy engine

Each company's numbers (hours, lunch, days off, national holidays, leave, WFH, learning budget) are `CompanyRules` in `server/src/rules.mts`. `STANDARD_RULES` are Falchion's and apply when nothing is saved, so changing one is a policy change for real staff: `tests/falchion-parity.test.ts` holds what they give and is never re-recorded to make it pass. A Super Admin changes rules on `/admin/rules` from a later date; each saved version holds every rule, and attendance decides payroll, so past days are never judged again. Until anyone has checked in, the first rules are saved from `OPENING` instead (`startAgain` puts right what the standard ones had already decided). Saving needs the `basis` that `GET /rules` gives a Super Admin, so one edit cannot undo another, and leave already asked for is counted again (`recountedDays`). `ruleBook()` (`store/rules-store.mts`, kept for a minute) gives all versions; the sums in `server/src/policy.mts` take the book and look up `rulesOn(book, date)` for the day in question, not for today. Never write a rule's number or a sentence stating it anywhere else: use the book, and `rule-words.mts` for the words. In the browser they are `rules.today` and `rules.book` from `useApp()`; `client/src/lib/rules.ts` and `rule-words.ts` are copies of the server's, held together by `tests/client-rules.test.ts`, and `client/test/smoke.ts` fails on a fixed rule in a screen. A new rule goes in `CompanyRules`, `RULE_NAMES` and `rulesSchema` on the server, and in both `client/src/lib/rules.ts` and `rule-changes.ts` (the page's list; `tests/rule-changes.test.ts` fails without it).

A check-in more than `reviewAfterMinutes` after the start of work (10:30 for Falchion; counted from an approved later start if there is one) is stored with `attendance_records.late_review = 'PENDING'` (`needsLateReview`) and joins the Requests queue as type `late`. An administrator makes it `HALF_DAY`, `FULL_DAY` or `LATE_ONLY`; the first two move 0.5 or 1 day from present to absent, in `summarizeAttendance` on the server and `client/src/lib/attendance-day.ts` for the row-based reports. Keep the two in step. Leave balances are not touched.

The calendar on the leave form counts days in the browser (`client/src/lib/leave-days.ts`), only to show them. Keep it in step with `workingDaysInclusive`, which decides; `tests/leave-days.test.ts` compares the two.

Someone asking for leave can name a cover (`leave_requests.cover_id`, `handover_note`). The cover is told once it is approved and may see only the name, dates and note: never add the leave type or reason to `listCovering` or `tellCover`. The leave planner (`server/src/leave-planner.mts`) and the early warnings on the Overview (`server/src/early-warnings.mts`) are worked out on request and store nothing.

An administrator closes each finished month on `/admin/month-end` (rules in `server/src/months.mts`). Anything that changes attendance, leave or holidays must call `assertMonthOpen` (`store/month-store.mts`) inside its transaction, or it can change a month that payroll has already used. Payslips open only for their owner and Super Admins, never for other administrators.

Phone alerts (`server/src/phone-alerts.mts`) go out with every notification, from `notifyMany`. Their wording is a fixed list, because a locked phone shows it to anyone: never put a name, leave type, reason or note in one, and never let tapping one decide a request. A new notification type says "You have a new notification" until it is added there. `client/public/sw.js` and `client/src/sw.ts` must stay the same.

Ask HR (`server/src/ask-hr.mts`, page `/ask`) has no AI: it is a list of answers written from the company's rules and settings, and `client/src/lib/ask.ts` matches the question in the browser, so what people type is never sent. A number changed on Company rules changes there by itself; when what a rule does changes, in `policy.mts` or a route, change its sentence there too.

Work that runs by the clock goes in `server/src/timer-routes.mts`, which Vercel calls every 15 minutes (`schedules` in `vercel.json`, guarded by `CRON_SECRET`). It must be safe to run twice; `claimReminder` lets a reminder through once a day.

## Production topology & docs caveat

Current production = **Vercel-hosted frontend + API with Cloud Firestore** (`DATA_BACKEND=firestore`; `vercel.json` defines the two services + security headers/CSP), live since 23 December 2026. Pushing to `main` deploys to real staff. Never run tests, seeds or scripts against the live Firebase project. The authoritative ops doc is `docs/VERCEL_FIRESTORE_OPERATIONS_RUNBOOK.md`. The earlier Aiven MySQL database is switched off; documents and workflows about it are historical.

The `README.md` and the `docs/PHASE*.md` files describe an older Google Cloud Run / Cloud SQL / GCS pipeline and a "Vite static build". Treat those as **legacy/historical** — they are not the current deploy path. Verify against `vercel.json`, the workspace `package.json` scripts, and the Vercel + Firestore runbook before acting on deployment instructions.

`NewUI/` is not code: it holds the UI/UX audit (`HRMS-UI-UX-Audit.md` plus task CSVs) behind the ongoing `ui-audit-*` branches — check it for the intended direction before restyling screens.

Deploy-time env vars live in `.env.example` (copy to `server/.env`); Google client id also in `client/.env.local`. `JWT_SECRET` ≥32 bytes required in production.
