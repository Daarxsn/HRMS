# 08 — Execution status

Statuses use the §23 vocabulary. Nothing is marked complete without evidence.

| Stage | Status | Evidence |
|---|---|---|
| **01 — Discovery & baseline** | **Implemented** | `01-BASELINE-AUDIT.md`, `06-SCREEN-INVENTORY.md`. Read-only; no code changed. |
| **02 — Creative direction & UX architecture** | **Under verification** | `02-CREATIVE-DIRECTION.md` + prototype artifact. Three concepts built and scored; C recommended. Awaiting your approval of the direction and the accent ruling. |
| **03 — Design system & motion laboratory** | **Under verification** | `04-DESIGN-SYSTEM.md`, `05-MOTION-SYSTEM.md`. Scales measured from 27,241 lines of real CSS and derived; motion system specified CSS-only, no dependency needed. Not yet implemented in code. |
| 04 — Complete product design | Not started | |
| 05 — Production engineering | Not started | |
| 06 — Cinematic integration | Not started | |
| 07 — Independent QA & hardening | Not started | Requires a reviewer who is not the implementing agent (§26). |
| 08 — Handover & release | Not started | |

---

## Decision 1 — Sequencing against the 21 December go-live

**The conflict, stated plainly.** Go-live is **Monday 21 December**. This was written on
**Saturday 19 December**. Sunday is a non-working day under the company's own Mon–Sat policy, so
there is roughly **one working day** left. The directive is an eight-stage programme whose Stage
02 alone requires three distinct creative concepts with comparable prototypes across seven
screens in two themes.

It cannot be delivered before Monday, and a partial delivery is worse than none: the current code
is verified (79 + 15 tests, 32/33 e2e, zero contrast violations) and the launch depends on that
verification holding.

Three honest options:

**A — Transform after launch (recommended).** Ship Monday on the verified build. Begin Stage 02
immediately afterwards, on a branch, with the benchmark (`NewUI` task T-33, never started)
feeding the creative direction. T-33 exists precisely to inform this, and designing "premium"
without it is guesswork.

**B — A contained token pass before launch.** Spacing, shadow, type scale and icon sizing — the
dimensions the earlier audit explicitly left unmeasured, and genuinely what separates "consistent"
from "premium". Token-level only, no restructuring. Still requires a full re-verification cycle
including the ~8-minute contrast scan, and still carries real risk one day out.

**C — Start full transformation now.** Not recommended. It would put an unverified UI into
Monday's launch.

**Blocked until this is decided**, because it determines whether Stage 02 output targets a
pre-launch or post-launch branch.

## Decision 2 — The brand guidelines PDF

`client/FX Brand Guidelines.pdf` could not be read: subset font encoding defeats text extraction
and `pdftoppm` is not installed. §7.1 makes official brand documentation authoritative, so §7
cannot be signed off until its contents are known.

The palette has been verified against the official SVG assets and the implemented `--fx-*` tokens
instead, and they agree on gold `#daaf51` and charcoal `#111111`. **Needed:** either the official
palette, type scale and logo rules confirmed in text, or authorization to install a PDF renderer.

## Decision 3 — Dependencies (§22) — partly resolved

**Resolved:** the motion system is specified CSS/SVG-only and needs nothing new. It covers every
item in §13.1 and §13.2 except shared-element transitions. See `05-MOTION-SYSTEM.md`.

**Still open:** charts, shared-element transitions, and 3D.

No motion library is installed. Scope beyond CSS/SVG motion requires new dependencies, which §22
classes as requiring explicit approval:

| Need | Dependency | Cost |
|---|---|---|
| Layout / shared-element / spring motion | Framer Motion (~35 kB gz) | Moderate |
| Charts (§12.12) | A charting library | Moderate; none installed today |
| 3D (§14.4) | Three.js + R3F (~150 kB+ gz) | Heavy; tension with §20.2 |
| HyperFrames (§14) | **Not present in this repository** | Recorded as a limitation per §14 |

§4.4 ranks performance above cinematic effects, and §20.2 forbids continuous decorative motion on
routine screens. Level C therefore belongs in the §29 showcase, not in operational routes.

---

## What has been done, and what has not

**Done:** Stage 01 in full — technical discovery, documentation review with independent
verification, 28-route inventory, component gap analysis, protected-functionality contract,
verified quality baseline, capability assessment.

**Not done, and not claimed:** no creative concepts, no prototypes, no design system work, no
screen designs, no implementation, no motion, no cinematic production, no showcase. Per §31 the
work does not stop at planning — but per §22 Stage 02 needs the decisions above first, and
"absence of approval is not authorization".
