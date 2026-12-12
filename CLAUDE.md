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

Not in `npm test` but run by CI (`.github/workflows/ci.yml`): `npm run test:smoke --workspace client`, and in `server`: `test:integration` (needs a migrated + seeded DB and `DEMO_AUTH_ENABLED=true`), `db:verify`, `test:migration-rehearsal`, `test:backup-restore`. `worker:email` runs the outbox worker from `dist/` (needs `npm run build` first).

TypeScript runs natively — dev, tests, migrate and seed all use `node --experimental-strip-types` on `.mts`/`.ts`. There is no build step for local dev or tests; `npm run build` (tsc) is only for production/typecheck.

### Local setup gotchas

- Needs a running MySQL. Copy `.env.example` to `server/.env`, then `npm run db:migrate` and `npm run db:seed`.
- `db:seed` throws unless `HRMS_TEST_SEED_ENABLED=true` (and always in production) — isolated dev/test DBs only.
- Keep `PORT=3001` in `server/.env`. The server defaults to 8080 without it, but Next dev proxies `/api/*` to `INTERNAL_API_ORIGIN || http://127.0.0.1:3001` (`client/next.config.mjs`), so any other port breaks the web app.
- Playwright (`playwright.config.ts`) starts `npm run dev` itself and expects a migrated, seeded DB with `DEMO_AUTH_ENABLED=true`. It runs desktop + Pixel 7 projects, serially.
- `client/AGENTS.md` warns this Next.js version (16) has breaking changes: read `node_modules/next/dist/docs/` (hoisted to the repo root) before writing Next-specific code.

## Architecture

### Client — Next.js canonical, Vite legacy (important)

The UI exists in two layers and this trips people up:

- `client/src/App.tsx` (~2800 lines) + `client/src/EnterpriseHRPage.tsx` are the real application — the original Vite SPA, built with `react-router-dom` and a single `AppContext`. Nearly all UI, screens and logic live here.
- `client/app/**` is a thin Next.js App Router shell. Each `page.tsx` is a small `'use client'` wrapper that imports screens from `../src/App` (e.g. `app/page.tsx` renders `AdminHome`/`EmployeeHome`). `app/providers.tsx` wires `AppContext`, Google OAuth, session boot and the `Shell`.
- `client/src/router-bridge.tsx` shims `react-router-dom` (`Link`, `useNavigate`, `useLocation`, `useSearchParams`, …) onto `next/navigation`. `next.config.mjs` aliases `react-router-dom` → this file for both webpack and turbopack. So SPA code keeps its router imports while actually running on Next routing. When adding navigation, use the react-router-style API; it resolves to Next under the hood.

Next.js (`client/package.json` `dev`/`build`/`start`) is the production frontend. The Vite config (`dev:vite`, `build:vite`) is legacy and not the deploy path — prefer Next commands.

**Source-grep contract tests.** `server/test/ui-contract.test.ts`, `server/test/multi-page-routing.test.ts` and `client/test/smoke.ts` read `App.tsx`, `styles.css`, `api.ts`, `vite.config.ts` etc. as text and `assert` on literal strings (`path="/attendance"` route literals in the `<Routes>` fallback tree, ARIA attributes, UI copy such as "What needs your attention", API paths). Renaming a route, label or CSS token in `App.tsx` can fail these tests even though the app works — update the assertion in the same change. The `<Routes>` tree inside `Shell` is only the fallback when no `children` are passed; Next pages pass their screen as `children`, so a new page needs both a `client/app/<route>/page.tsx` and (to satisfy the contracts) a matching `<Route>` entry.

### Server — Express 5 + mysql2

- Entry `server/src/index.mts` builds the Express app, mounts route modules under `/api/*` (`auth`, `attendance`, `leave`, `workplace` at `/api`, `admin`, `account`, `enterprise`, internal `email-outbox`), exposes `/api/health{,/live,/ready}`, and, if `client/dist` (the legacy Vite build) exists, serves it as a static SPA fallback — the Next build is not served by Express. It exports `app` as default (Vercel function) and only calls `listen` when not on Vercel / not in test.
- `db.mts` is the single mysql2 pool. **`namedPlaceholders` is on — write SQL with `:name` params**, call `query(sql, { name })` / `transaction(...)`. `undefined` params are coerced to `null`. `dateStrings: true`, `timezone: 'Z'`.
- `auto-migrate.mts` runs pending migrations on boot (non-test). Numbered SQL files in `server/migrations/` (`NNN_*.sql`, currently up to `016`); `migrate.ts` is the explicit runner. Applied migrations are recorded with a SHA-256 checksum and a mismatch aborts startup — never edit an applied file, add the next numbered one (the only exception is a hard-coded legacy checksum allow-list for `006` in `migrate.ts`).
- `.mts` ESM throughout; always import with the explicit `.mts` extension.

### Auth & RBAC

- Google Sign-In only, against a provisioned-employee allowlist (no domain rule). Session is a signed JWT in an HTTP-only cookie, backed by an `employee_sessions` row; logout bumps `session_version` for server-side revocation. `requireAuth` in `security.mts`.
- Roles live in `security.mts`: `isAdmin` / `isSuperAdmin` / `isIntern`, `platformFor` (`ADMIN` vs `PEOPLE`), and `accessFor` which returns the capability list that gates both platforms. Add new capabilities there, not ad hoc per route.
- Demo sign-in (`/api/auth/demo`) is hard-disabled unless `NODE_ENV!=='production'` and `DEMO_AUTH_ENABLED==='true'`; used only for seeded E2E.

### Side-effect services

- **File storage** (`object-storage.mts`): local `server/private-uploads/` outside production; Vercel Blob (private) when `NODE_ENV=production` or on Vercel, which requires `BLOB_READ_WRITE_TOKEN`. Readiness is reported on `/api/health/ready`.
- **Email** is a durable outbox, not inline sends: request flows enqueue rows (`email-outbox.mts`, retry with backoff, row leases) that are drained either by `worker:email` or, on serverless, by a cron hitting `/api/internal/email-outbox` guarded by `EMAIL_OUTBOX_CRON_SECRET` (`.github/workflows/email-outbox-worker.yml`). Delivery is SMTP (`mailer.mts`); routing rules live in `email-routing.mts`.
- Boot fails fast in production: `index.mts` calls `assertProductionConfiguration` (`JWT_SECRET` ≥32 bytes, `APP_ORIGIN`, `GOOGLE_CLIENT_ID`) and `db.mts` throws without `DB_NAME`/`DB_USER`/`DB_PASSWORD`.

### Policy engine

`server/src/policy.mts` holds the locked HR rules (leave pools, accrual, attendance timing, lunch deduction, holiday/Sunday exclusion, WFH notice). These are business-critical and have dedicated tests (`test/policy.test.ts`, root `tests/policy-math.test.ts`). Changing a number here is a policy change — update tests alongside.

## Production topology & docs caveat

Current production = **Vercel-hosted frontend + API with Aiven MySQL** (`vercel.json` defines the two services + security headers/CSP). The authoritative ops doc is `docs/VERCEL_AIVEN_OPERATIONS_RUNBOOK.md`.

The `README.md` and the `docs/PHASE*.md` files describe an older Google Cloud Run / Cloud SQL / GCS pipeline and a "Vite static build". Treat those as **legacy/historical** — they are not the current deploy path. Verify against `vercel.json`, the workspace `package.json` scripts, and the Vercel+Aiven runbook before acting on deployment instructions.

Deploy-time env vars live in `.env.example` (copy to `server/.env`); Google client id also in `client/.env.local`. `JWT_SECRET` ≥32 bytes required in production.
