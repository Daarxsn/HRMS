# 01 — Baseline audit (Stage 01)

Read-only discovery against the actual repository, 19 December 2026. Nothing was modified.
Independently verified rather than taken from earlier documents, as §5.2 requires.

---

## The headline finding

**Much of what the directive specifies has already been built.** The earlier UI/UX audit in
`NewUI/` records **31 of 41 tasks Done**, and its remaining ten are testing and verification
tasks, not design work. Independent checks against the code confirm the claims.

This does not make the directive redundant. It changes what it is: not a transformation of an
unstyled product, but an **elevation of an already-systematised one**. Planning it as a
ground-up rebuild would discard working, verified work — which §5.2 explicitly forbids.

---

## 1. Technical discovery (§5.1)

| Area | Finding |
|---|---|
| Frontend | Next.js **16.4.4**, App Router, React **19.1.1**, TypeScript 5.8 |
| Backend | Express 5 + mysql2, `.mts` ESM, 7 route modules |
| Package manager | npm workspaces (`client/`, `server/`) |
| Styling | `globals.css` (**26,520 lines**) + **51 co-located CSS modules** |
| Icons | `lucide-react` — already one coherent family (§9.5 satisfied) |
| Typography | **Plus Jakarta Sans** + **JetBrains Mono**, already wired as `--font-*` tokens (§9.2 verified) |
| **Motion library** | **NONE.** No Framer Motion, GSAP, Lottie, Three.js, React Spring |
| Existing motion | 179 `transition` / `animation` / `@keyframes` declarations, hand-written |
| Reduced motion | **17 `prefers-reduced-motion` blocks already present** |
| Deployment | Vercel (frontend + API) with Aiven MySQL |
| Tests | `node --test` server suites, Playwright e2e (desktop + Pixel 7), source-grep contract tests |

### Scale

| Metric | Count |
|---|---:|
| Routes (`page.tsx`) | 28 |
| Client `.tsx` files | 88 |
| CSS modules | 51 |
| `globals.css` lines | 26,520 |
| Client source LOC | 17,092 |

---

## 2. Brand governance (§7) — verified, not assumed

The directive's §7.1 palette asks to be checked against official assets. Result:

**Verified against an official asset.** `client/public/pwa-icon.svg` contains `#daaf51` and
`#111111` — the proposed Signature Gold and Charcoal are correct.

**Already implemented as named tokens.** Fourteen of the directive's sixteen proposed colours
are already `--fx-*` tokens in `globals.css`:

```
--fx-gold: #daaf51        --fx-gold-hover: #e2bb61      --fx-gold-active: #c49839
--fx-gold-subtle         --fx-gold-border              --fx-champagne-gold
--fx-saffron: #931314    --fx-saffron-hover/-active/-subtle
--fx-charcoal: #111111   --fx-charcoal-surface: #18181b  --fx-charcoal-muted: #27272a
--fx-platinum: #f4f4f5   --fx-canvas / --fx-card / --fx-card-border
--fx-surface-obsidian: #080b11  --fx-surface-midnight   --fx-surface-elevated
```

**Only two are absent:** `#805c0d` (accessible dark gold) and `#f08a8b` (red tint). The first
has an equivalent already in use — `--fx-gold-text: #7a5c12`, added during the contrast work
specifically so gold text could clear AA on light surfaces.

**Conclusion:** §7's brand foundation is substantially complete and verified. It needs auditing
and extending, not authoring.

### Brand assets present

`falchion-xeniaa-horizontal.svg`, `falchion-xeniaa-mark.svg`, `pwa-icon.svg`,
`login-architectural-scene.svg` + `.webp`, `manifest.webmanifest`.

Note the login already has an **architectural scene asset**, which is the direction §12.1 asks for.

### Tooling limitation (recorded per §24)

`client/FX Brand Guidelines.pdf` (2.7 MB) **could not be read**. It uses subset font encoding, so
text extraction returns nothing usable, and `pdftoppm` is not installed for page rendering. The
palette above is therefore verified against the **SVG assets and the implemented tokens**, not
against the PDF. If the PDF specifies anything different, it takes precedence (§7.1) and this
audit must be corrected. **This is an open item, not a resolved one.**

---

## 3. Component inventory (§10)

**33 components exist** across three directories:

- **`ui/` (15):** AppErrorBoundary, Button, Card, DatePickerLayer, Drawer, EmptyState, IconLogo,
  InlineError, Modal, PageSkeletonLoader, PageTitle, Spinner, StatusPill, Toast, ValidatedForm
- **`layout/` (7):** AdminGate, CommandPalette, NoAccess, NotFoundView, NotificationPopover,
  PortalAuthGate, PortalShell
- **`hr/` (11):** EnterpriseShared + ten HR operation tabs

**Gap against §10:** roughly **55 of the specified components do not exist** — the layout
primitives (Stack, Grid, Container, Surface, Divider, Typography), most form controls as
components (Input, Select, Checkbox, Radio, Switch, Combobox, FileUpload), the data-display set
(DataTable, Avatar, Tooltip, Timeline), the entire dashboard set (MetricCard, ChartCard,
TrendIndicator, ProgressBar, DashboardGrid), several overlays (Popover, BottomSheet,
ConfirmationDialog), the state set (ErrorState, OfflineState, PermissionState), the HR-specific
set, and all three motion components.

Form controls today are **native elements styled globally**, not components. That is a legitimate
architecture; converting it is a large refactor touching every form, and §4.2 protects the
validation behaviour already built into `ValidatedForm` across 14 forms.

---

## 4. Protected functionality contract (§4.2)

Must not change without separate authorization:

- Google-only auth against a provisioned-employee allowlist; signed JWT in an HTTP-only cookie
  backed by `employee_sessions`; `session_version` revocation
- RBAC in `security.mts`: `isAdmin` / `isSuperAdmin` / `isIntern`, `platformFor`, `accessFor`
- The policy engine (`policy.mts`): leave pools, accrual, attendance timing, lunch deduction,
  holiday/Sunday exclusion, WFH notice, the 30-day EL carry-forward ceiling
- **The WFH dual-route policy** — requesting is capped and approved; `wfh_enabled` is a standing
  permission. Confirmed by the owner 19 Dec and documented at `attendance.mts`
- **`verifyOfficeNetwork` gating every check-in path, GPS included.** Browser coordinates are
  client-controlled and the egress IP corroborates them. There is no geofence-only path
- The durable email outbox, the 18 applied migrations, and all audit-trail writes

---

## 5. Verified quality baseline

Measured on the merged code at commit `c0b7922`, not asserted:

| Check | Result |
|---|---|
| Typecheck · format · lint | 0 errors (154 warnings, all legacy-debt rules) |
| Server + policy tests | **79 + 15 passing** |
| e2e desktop / mobile | **32 / 33 passing** |
| axe colour-contrast, both themes | **0 violations** across 19 routes at 1440 and 390 |
| Database integrity audit | 81 pass / 0 fail / 0 warn |
| `npm audit --omit=dev` | 1 moderate, unfixed upstream |

**This baseline is the thing a transformation puts at risk**, and it is why sequencing matters.

### Known risks to any restyling work

1. **Source-grep contract tests.** `ui-contract.test.ts`, `multi-page-routing.test.ts` and
   `client/test/smoke.ts` assert on **literal UI copy, ARIA attributes, class names and API
   paths**. Renaming a label or moving a component fails them even when the app is fine. Every
   such change must update its assertion in the same commit.
2. **`globals.css` is layered by successive audit passes**, later blocks overriding earlier ones.
   A selector can appear 2–4 times with different values. Changing one occurrence often does
   nothing; `.history-empty small` was found exactly this way.
3. **Contrast is currently at zero violations.** Any palette or surface change re-opens it, and
   the scan takes ~8 minutes for both themes.

---

## 6. Capability assessment for §13–§15

Honest statement of what this environment can and cannot do:

| Capability | Status |
|---|---|
| CSS/SVG motion, choreography, reduced-motion | **Available now** — no new dependency needed |
| Framer Motion / layout animation / shared elements | **Needs a new dependency** (§22 approval) |
| 3D (Three.js / R3F), VFX, compositing | **Needs new dependencies**; bundle and performance cost against the §20.2 budgets |
| HyperFrames | **Not present in this repository.** Recorded per §14 as a limitation rather than assumed |
| Cinematic colour grading, pre-rendered assets | Possible as static assets; needs an asset pipeline that does not exist yet |
| Browser inspection (§24) | **Available** — Playwright + a built-in browser; already used for the contrast scans |

§20.2 sets LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 and "no continuous decorative motion on routine
screens". Several §13.3/§14 items are in direct tension with those budgets on routine routes, and
§4.4 resolves it: performance outranks cinematic effects. Level C belongs in the §29 showcase,
not in operational screens.

---

## 7. Stage 01 conclusion

Discovery is complete. Two things must be settled before Stage 02 (§22 requires approval for
creative direction, and §4.2 for scope):

1. **Timing against the 21 December go-live** — see `08-EXECUTION-STATUS.md`.
2. **The brand PDF**, which could not be read and which governs §7.
