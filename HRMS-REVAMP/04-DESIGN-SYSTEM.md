# 04 — Falchion Design System 2.0 (Stage 03)

Measured from the real stylesheets (`globals.css` + 51 CSS modules, 27,241 lines) on
2026-12-19, not proposed from theory. The earlier audit measured buttons and colour; it
explicitly declined to recommend spacing, shadow, type scale or icon sizing without
measurement. This is that measurement.

---

## Settled decisions

| Decision | Ruling |
|---|---|
| Creative direction | **Concept C** (Falchion Command) on B's light discipline, in A's obsidian for dark |
| Action accent | **Saffron red `#931314`** — confirmed by the owner, 19 Dec. Gold stays identity. No migration needed. |
| Earned Leave ceiling | 30 days (confirmed, already shipped in migration 018) |

---

## 1. What the measurements found

### Spacing has no rhythm — this is the core problem

`gap` values actually in use, by frequency:

| 10px | 8px | 12px | 7px | 9px | 6px | 5px | 14px | 18px | 11px | 16px | 4px |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 81 | 76 | 66 | 63 | 49 | 45 | 39 | 33 | 24 | 22 | 21 | 18 |

**Every integer from 4 to 18 is in use.** Single-value `padding` is the same: 18, 14, 16, 12,
10, 20, 15, 13, 9, 17, 11, 8.

**There are no spacing tokens.** `--space*` returns zero matches.

This is the measurable reason an interface reads as not-quite-premium. Nobody can point at it,
because no single value is wrong — but nothing lines up, so the eye never finds a rhythm.

### Type scale is dense and wide

| 12px | 11px | 13px | 14px | 15px | 17px | 24px | 23px | 16px | 28px | 20px | 18px |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 386 | 334 | 77 | 37 | 15 | 14 | 10 | 10 | 10 | 9 | 9 | 9 |

Sixteen-plus distinct sizes, dominated by **11px and 12px**. §9.2 proposes 16px standard body.
The product today runs four to five pixels smaller than that throughout.

### Radius and elevation drift from their own tokens

Tokens exist — `--radius-sm:10px`, `--radius-md:14px`, `--radius-lg:18px`;
`--shadow-xs/sm/md/lg` — but **14 distinct radius values** and **172 distinct `box-shadow`
declarations** are in the stylesheets. The tokens were added; adoption never finished.

### Motion has no tokens either

`--duration*` and `--ease*`: zero matches. 179 hand-written `transition` / `animation`
declarations, each with its own timing. 17 `prefers-reduced-motion` blocks already exist, which
is a good foundation to build on.

---

## 2. The scales

### 2.1 Spacing — 4px grid

```css
--space-1: 4px;    --space-2: 8px;    --space-3: 12px;   --space-4: 16px;
--space-5: 20px;   --space-6: 24px;   --space-8: 32px;   --space-10: 40px;
--space-12: 48px;  --space-16: 64px;
```

Off-grid values map to the nearest step: 5→4, 6→8, 7→8, 9→8, 10→**12**, 11→12, 13→12, 14→16,
15→16, 17→16, 18→**20**.

**The risk, stated plainly:** 10px is the single most common gap (81 uses) and it is off-grid.
Mapping it to 12 adds 2px in eighty-one places. That is a real, visible density change, and it
is the single largest source of visual diff in this whole system. It should land in one commit,
with a contrast and e2e pass after it, not be spread across many.

### 2.2 Type scale

| Role | Token | Size / line-height | Weight |
|---|---|---|---|
| Display | `--text-display` | 48 / 1.05 | 800 |
| Page title | `--text-title` | 30 / 1.15 | 800 |
| Section | `--text-section` | 22 / 1.25 | 700 |
| Subheading | `--text-subhead` | 18 / 1.35 | 700 |
| Body | `--text-body` | 15 / 1.55 | 400 |
| Compact | `--text-compact` | 13 / 1.5 | 400 |
| Caption | `--text-caption` | 12 / 1.45 | 500 |

**A deliberate deviation from §9.2, which you should accept or overrule.** The directive asks
for 16px standard body. I am proposing **15px**, because the product's current body is 11–12px
and going straight to 16 reflows every table, drawer and tab strip in a 28-route application —
at which point the spacing migration and the type migration land together and neither can be
reverted independently. 15px is a four-pixel improvement in readability that still fits the
existing density. 16px remains the right destination for a later pass.

Numerics use `--font-mono` with `font-variant-numeric: tabular-nums` wherever digits align in
columns — times, balances, report figures.

### 2.3 Radius — three values

```css
--radius-sm: 8px;    /* chips, pills, inputs, small controls */
--radius-md: 12px;   /* cards, panels, drawers — the default */
--radius-full: 999px;/* avatars and the punch button only */
```

Replaces 14 values. Note this redefines the existing `--radius-sm` (10→8) and `--radius-md`
(14→12), so every current consumer shifts. Intentional, and part of the same single commit as
spacing.

### 2.4 Elevation — five semantic levels

```css
--elev-0: none;                                    /* flush */
--elev-1: 0 1px 2px rgba(17,17,17,.05);            /* resting card */
--elev-2: 0 4px 14px rgba(17,17,17,.07);           /* raised, hover */
--elev-3: 0 12px 32px rgba(17,17,17,.10);          /* drawer, popover */
--elev-4: 0 24px 64px rgba(17,17,17,.16);          /* modal */
```

Dark theme re-tints these against the obsidian surfaces rather than reusing light shadows, which
read as grey smears on dark. **Focus rings are not elevation** and never come from these tokens.

### 2.5 Icons

One family already — `lucide-react`, so §9.5 is satisfied. Standardise size and stroke:

| Context | Size | Stroke |
|---|---:|---:|
| Inline with compact text | 14 | 1.75 |
| Default control | 18 | 1.75 |
| Section header | 22 | 1.5 |
| Feature / empty state | 32 | 1.5 |

---

## 3. Migration approach

§19.2 is explicit: do not remove legacy styling before its dependencies are migrated and
verified. So:

1. **Add** the token block. Nothing changes visually. Verify green.
2. **Migrate `globals.css` in waves**, by concern — spacing, then radius, then elevation — each
   wave one commit with a full verification pass.
3. **Migrate the 51 CSS modules** by route group, so a failure is isolated to one area.
4. **Only then** remove superseded declarations.

**`globals.css` is layered by successive audit passes**, later blocks overriding earlier ones. A
selector can appear two to four times with different values; changing the first occurrence often
does nothing. `.history-empty small` was found exactly this way — themed in a later block for the
element and its `<b>`, but not its `<small>`, which sat at 2.04:1 in dark until this week.

**Every wave needs:** typecheck, lint, 79 + 15 tests, client contract tests, e2e at 32 + 33, and
the ~8-minute contrast scan. The contract tests assert on literal UI copy and class names, so any
renamed class updates its assertion in the same commit.
