# 05 — Falchion motion system (Stage 03)

**Baseline:** no motion library is installed, no `--duration*` or `--ease*` tokens exist, and
there are 179 hand-written `transition` / `animation` declarations each with its own timing.
17 `prefers-reduced-motion` blocks already exist — a good foundation.

Everything below is **CSS and SVG only** and needs **no new dependency**, so it can be built
under §22 without further approval. What a library would add is listed at the end as a decision.

---

## 1. Tokens

```css
/* Durations — §13.4 */
--dur-instant: 80ms;    /* press, toggle, immediate acknowledgement */
--dur-micro:   140ms;   /* hover, focus, small state change */
--dur-base:    220ms;   /* standard transition, the default */
--dur-spatial: 320ms;   /* drawer, modal, anything that travels */
--dur-signature: 560ms; /* the attendance confirmation, once per action */

/* Easing */
--ease-standard: cubic-bezier(0.2, 0.8, 0.2, 1);  /* §13.4 candidate, adopted */
--ease-exit:     cubic-bezier(0.4, 0.0, 1, 1);    /* leaving is faster than arriving */
--ease-spring:   cubic-bezier(0.34, 1.4, 0.64, 1);/* one controlled overshoot, confirmation only */
```

One rule worth stating: **exits are faster than entrances.** A dialog that takes as long to
leave as to arrive feels sticky.

## 2. The three levels (§13.1–13.3)

**Level A — Operational.** Buttons, inputs, hover, tabs, rows, validation, toasts.
`--dur-micro` or `--dur-base`, `--ease-standard`, always interruptible. Transform and opacity
only. This covers most of the product and is where the perceived quality actually comes from.

**Level B — Signature.** Attendance confirmation, dashboard entrance, drawer open, theme switch.
Coordinated, `--dur-spatial` to `--dur-signature`. Used on a handful of surfaces, never on a list.

**Level C — Cinematic.** The §29 showcase only. **Not in operational screens** — §4.4 puts
performance above cinematic effect, and §20.2 forbids continuous decorative motion on routine
screens.

## 3. The signature moment — attendance confirmation

The one interaction every employee performs daily, and the place to spend the motion budget.

| Step | Start | Duration | What |
|---|---:|---:|---|
| Press acknowledgement | 0 | 80ms | Button scales to 0.98 — fires on press, before the request |
| Pending | 80ms | — | Label becomes "Recording…", control disabled, spinner |
| **Server confirms** | — | — | **Nothing below runs until the API returns** |
| Ring draw | 0 | 420ms | SVG `stroke-dashoffset` sweeps gold around the control |
| Check mark | 180ms | 240ms | Path draws inside the ring |
| Time settles | 300ms | 260ms | Authoritative recorded time counts into place, tabular-nums |
| Related figures | 420ms | 240ms | Hours-today and streak update |

§12.4 is explicit and this honours it: **the confirmation sequence runs only after real backend
confirmation.** No optimistic success. On failure the press acknowledgement reverses and an
inline error appears — the existing durable-outbox and error paths are untouched.

## 4. Dashboard entrance (§13.6)

Shell 0/200 · heading 40/240 · hero 100/400 · metrics 180/320 · supporting 240/320 ·
charts 300/450.

Two constraints: content is **readable and actionable throughout** — elements animate from a
visible resting state, never from `opacity: 0` awaiting an observer — and the entrance **does not
replay on ordinary back-navigation**, only on a genuine first mount.

## 5. Reduced motion

Honoured, not approximated. Under `prefers-reduced-motion: reduce`:

- Every duration collapses to `1ms`; no translation, no scale, no ring sweep
- The confirmation still **changes state visibly** — the check mark and recorded time appear at
  once, because the feedback is functional, not decorative
- Entrance choreography is skipped entirely; the page renders at its resting state

## 6. Performance rules

Animate **transform and opacity only**. No animated `width`, `height`, `top`, `left`,
`box-shadow` or `background-position` — they trigger layout or paint on every frame. Use
`will-change` sparingly and remove it after. No continuous decorative motion on operational
screens. Against §20.2: CLS ≤ 0.1 means entrance animation must not move layout, so it
translates within space already reserved.

## 7. What a library would add (§22 decision)

| Want | Needs | Cost |
|---|---|---|
| Hover, focus, press, toasts, tabs, drawer, the confirmation sequence, dashboard entrance | **Nothing — CSS/SVG** | 0 kB |
| Shared-element transition directory → profile (§12.9) | Framer Motion | ~35 kB gz |
| Layout animation on reorder/filter | Framer Motion | same |
| Charts (§12.12) | A charting library | none installed today |
| 3D (§14.4) | Three.js + R3F | ~150 kB+ gz, tension with §20.2 |

**Recommendation:** build the whole motion system CSS-only first. It covers every item in §13.1
and §13.2 except shared-element transitions. Revisit a library once the system is in and the
performance budget has been measured with real numbers rather than estimated.
