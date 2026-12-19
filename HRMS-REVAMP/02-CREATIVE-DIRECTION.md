# 02 — Creative direction (Stage 02)

Three distinct concepts, applied to real screens with real data, scored against the §6.2 rubric.
Prototypes: **Falchion HRMS 2.0 creative concepts** (artifact `R4hmYwzS3pHfimiU7RfSHQ`).
No application code was changed.

---

## The concepts

### A — Obsidian Intelligence · 8.4

Deep charcoal environments, one warm key light from the upper left, gold reserved for the single
action that matters. The clock is the hero; everything else recedes into the dark.

**Strongest at:** brand presence, the employee's morning moment, motion potential — a dark stage
is where gold light sweeps and depth actually read.
**Weakest at:** administrator density. Making the time the hero starves the queue, and an
administrator works the queue all day.

### B — Platinum Architecture · 8.1

Editorial restraint. Platinum canvas, generous negative space, a single gold rule as the only
ornament, typography carrying the hierarchy.

**Strongest at:** legibility at high density, and feasibility — closest to what is already built,
so it is the cheapest to reach and the safest to verify.
**Weakest at:** presence. On its own the product reads as a well-set document rather than an
instrument, and it gives motion very little to work with.

### C — Falchion Command · 9.1

An operational command centre. Metrics grouped into one instrument cluster rather than scattered
cards, severity encoded as form as well as colour, and the decision attached to each row.

**Strongest at:** the work people actually do, originality, and scalability — the instrument
cluster absorbs new metrics without growing a new card each time.
**Weakest at:** restraint. It is the easiest of the three to overload, and it needs discipline to
keep sensitive screens (grievances, audit) quiet.

---

## Scores (§6.2 rubric)

| Criterion | Weight | A | B | C |
|---|---:|---:|---:|---:|
| Visual sophistication | 20% | 9 | 8 | 9 |
| Brand alignment | 20% | 9 | 8 | 9 |
| Enterprise usability | 20% | 7 | 9 | 9 |
| Originality | 15% | 8 | 7 | 9 |
| Motion potential | 10% | 9 | 6 | 9 |
| Technical feasibility | 10% | 8 | 10 | 9 |
| Scalability | 5% | 8 | 9 | 10 |
| **Weighted total** | **100%** | **8.4** | **8.1** | **9.1** |

---

## Recommendation — C, built on B's light discipline

An HRMS is a queue. C is the only concept that treats it as one, and that is why it wins on
enterprise usability without giving up craft. A matches it on brand and sophistication but orders
the page around the clock, which flatters the employee view and starves the administrator's. B is
the most readable and the cheapest to build, and it is the right basis for the light theme, but
alone it reads as a document rather than an instrument.

The combination is coherent rather than a compromise: **C's instrument clusters and severity
language, in A's obsidian environment for dark, on B's platinum canvas and type discipline for
light.** Gold stays scarce — identity, and one action per view.

§6.2 permits combining complementary elements where they form a coherent visual language. They do
here, because all three already share one palette and one type system.

---

## Open governance question — which colour is the accent

§7.3 says use gold for hierarchy and emphasis, and red selectively. **The code does the
opposite**, deliberately and with a comment:

```css
/* Accent: Saffron Red drives actions, selection, links and icons;
   status uses the brand green / yellow / red. */
--accent: var(--fx-saffron);
```

So today red is the action accent and gold is identity. That is defensible — a gold action on a
gold-accented brand surface is hard to make prominent — but it contradicts the directive, and it
decides what every button in the product looks like.

**This needs your ruling before Stage 03**, because the design tokens are built on it:

- **Keep the code's rule** (red actions, gold identity) — no migration, matches what exists.
- **Follow §7.3** (gold actions, red reserved) — a brand-level change touching every primary
  control, and it must clear AA on both themes, which `--fx-gold-text: #7a5c12` was added for.

---

## What is prototyped, and what is not

**Shown:** the attendance hero and the administrator queue, in all three concepts — the surfaces
that discriminate between the directions.

**Not shown, and not claimed:** authentication, leave, profiles, reports, settings and the mobile
set. §6.2 asks for prototypes across seven surfaces; choosing a direction does not require all of
them, and building twenty-one screens before the direction is settled would waste most of them.
They are prototyped immediately after approval, as the first package of Stage 03.
