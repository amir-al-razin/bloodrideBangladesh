# BloodRide BD - Design System (Pure Tonal Sora)

BloodRide BD uses the **Pure Tonal Sora** (`S2` + `B1` + `P1`) visual system: calm, borderless tonal surfaces, high-contrast obsidian anchors, surgical crimson emergency actions, and precision controls designed for fast Dhaka hospital triage and mobile use.

## Color Palette

| Token | Hex | Role |
|---|---|---|
| `--paper` (`--canvas`, `--white`) | `#ffffff` | Primary page canvas and light secondary button fill inside stone cards |
| `--stone` (`--plane`, `--gray`) | `#f2f4f7` | Borderless tonal card surface, KPI tiles, pill-tab tracks, telemetry strips |
| `--input-bg` | `#eef0f5` | Borderless tonal inputs, selects, steppers, blood capsules, segmented tracks |
| `--btn-secondary-canvas` | `#e6ebf2` | Secondary button fill when sitting directly on `#ffffff` canvas |
| `--ink` (`--dark`, `--black`) | `#0a0d12` | Primary text, solid obsidian focal anchor cards, primary dark buttons |
| `--ink-2` | `#28303f` | Secondary strong body copy |
| `--dark-2` | `#1e2636` | Dark button hover background |
| `--dark-muted` | `#b4bdd0` | Secondary copy inside `#0a0d12` obsidian cards (WCAG AA >= 7:1) |
| `--muted` | `#525b6c` | Secondary copy and input placeholders (WCAG AA >= 5.5:1 on paper, stone, and input-bg) |
| `--border` (`--border-subtle`) | `#e2e6ee` | Subtle internal horizontal list dividers and table row hairlines only |
| `--crimson` (`--red`) | `#be123c` | Surgical crimson: primary blood emergency actions, active blood capsules, alert badges |
| `--crimson-dark` (`--red-dark`) | `#9f1239` | Crimson hover/pressed state |
| `--crimson-tint` (`--red-tint`) | `#ffe4e8` | Crimson alert/status tonal surface fill |
| `--crimson-border` | `#fecdd3` | Crimson semantic accent tint border when needed |
| `--emerald` (`--green`) | `#13793b` | Clinical emerald: verified eligibility, shelf stock available, self-travel |
| `--emerald-tint` (`--green-tint`) | `#dcfce7` | Emerald confirmation tonal surface fill |
| `--emerald-border` | `#bbf7d0` | Emerald semantic accent border |
| `--ochre` (`--amber`) | `#b45309` | Warning ochre: overdue escalations, safety-net fallbacks, caution notices |
| `--ochre-tint` (`--amber-tint`) | `#fef3c7` | Ochre warning tonal surface fill |
| `--ochre-border` | `#fde68a` | Ochre semantic accent border |
| `--cobalt` (`--blue`) | `#1d4ed8` | Cobalt rider: active rider dispatch, route state, pickup leg |
| `--cobalt-tint` (`--blue-tint`) | `#dbeafe` | Cobalt rider tonal surface fill |
| `--cobalt-border` | `#bfdbfe` | Cobalt semantic accent border |
| `--teal` | `#0f766e` | Hospital blood bank staff actor marker |
| `--teal-tint` | `#ccfbf1` | Teal subtle actor badge fill |

## Typography

- **Headings & Brand:** `Sora` (`--font-sora`), weights `600`, `700` (`h1`, `h2`, `h3`, `.logo`).
- **UI & Body:** `DM Sans` (`--font-dm`), weights `400`, `500`, `600`, `700` (`body`, paragraphs, labels, buttons, inputs, selects, tabs).
- **Mono & Tabular Numerals:** `IBM Plex Mono` (`--font-mono`), weights `500`, `600`, `700` with `font-variant-numeric: tabular-nums` on `.tabular`, `.code-readout`, `.pin-input`, `.kpi-value`, `.capsule`, `.stepper-val`, `BR001`-`BR047` rule IDs, UHIDs, fares, and timers.
- **Bengali Script:** `Hind Siliguri` (`--font-hind`), weights `400`, `500`, `600`, `700`, applied automatically via `:lang(bn)`.

### Type Scale

- Hero Display (`.hero h1` on `/`): `clamp(1.95rem, 3.6vw, 2.75rem)` (`31.2px` to `44px`), `Sora` weight `700`, line-height `1.08`, letter-spacing `-0.03em`
- Page Headline (`h1`): `clamp(1.6rem, 2.8vw, 2.15rem)` (`25.6px` to `34.4px`), `Sora` weight `700`, line-height `1.12`, letter-spacing `-0.025em`
- Section Heading (`h2`): `1.2rem` (`19.2px`), `Sora` weight `700`, line-height `1.25`, letter-spacing `-0.015em`
- Card Heading (`h3`): `1.0625rem` (`17px`), `Sora` weight `600`, line-height `1.3`
- Lead Copy (`.lead`): `clamp(0.97rem, 1.4vw, 1.05rem)` (`15.5px` to `16.8px`), `DM Sans` weight `400`, line-height `1.56`, max-width `60ch`
- Body Copy: `0.9375rem` to `1rem` (`15px` to `16px`), line-height `1.55`
- Small / Meta / Chips / Badges: `0.8125rem` to `0.875rem` (`13px` to `14px`) - never below `12px` (`0.75rem`)
- Code Readout (`.code-readout`): `clamp(1.85rem, 4.5vw, 2.5rem)` (`29.6px` to `40px`), `IBM Plex Mono` weight `700`, letter-spacing `0.18em`

## Radius Scale

- `4px`: Checkbox accents
- `9px`: Brand logo mark (`.logo-mark`)
- `12px`: Inputs (`.input`, `.pin-input`), `.telemetry`, `.notice`, `.code-readout`, `.thumb`, `.upload`, `.stock-chip`
- `14px` (`--radius`): Cards (`.card`, `.dark-card`, `.step-card`), `.kpi-cell`, `.banner`, `.drawer-panel`, `.group-badge`
- `20px`: Printable QR poster frame (`.poster .qr`)
- `24px`: Dev sandbox floating sheet (`.dev-sandbox-panel`, development only)
- `999px` / `100px`: Pill buttons (`.btn`), `.capsule`, `.seg-track`, `.seg-opt`, `.stepper`, `.stepper-btn`, `.pill-badge`, `.tag`, `.nav-pill`

## Surface Hierarchy & `B1` Surface-Aware Buttons

1. **Borderless Tonal Planes:** Cards use `#f2f4f7` (`--stone`) directly on `#ffffff` (`--paper`) with zero `1px` or `2px` outline borders. Interactive cards lift slightly (`translateY(-2px)`) without darkening the card fill.
2. **Solid Obsidian Focal Anchors (`.dark-card`, `.card.accent`):** `#0a0d12` (`--ink`) background with `#ffffff` headings and `#b4bdd0` (`--dark-muted`) secondary copy. Default buttons invert cleanly (`#ffffff` fill, `#0a0d12` text).
3. **`B1` Solid Ink Snap Secondary Buttons (`.btn.ghost`, `.btn.secondary`):**
   - On `#ffffff` canvas: `#e6ebf2` fill, `#0a0d12` text, snaps to `#0a0d12` / `#ffffff` on hover.
   - Inside `#f2f4f7` cards or bands: `#ffffff` fill, `#0a0d12` text, snaps to `#0a0d12` / `#ffffff` on hover.
   - Inside `#0a0d12` dark cards: `rgba(255, 255, 255, 0.15)` fill, `#ffffff` text, snaps to `#ffffff` / `#0a0d12` on hover.

## `P1` Form Controls

- **Fitted Blood Capsules (`.capsules` + `.capsule`):** Natural-width `44px` pills in `IBM Plex Mono` weight `700` instead of full-width brick grids, paired with a single borderless `.telemetry` strip underneath.
- **Component & Request Mode Selects (`select.input`):** Clean `48px` tonal `#eef0f5` selects with custom chevron.
- **Inline Bags Stepper (`.stepper`):** `48px` pill container (`[- 1 +]`) sitting directly alongside the Component select.
- **Slim Segmented Pill Track (`.seg-track` + `.seg-opt`):** Compact pill switcher for urgency, sign-in mode, scenarios, actor lenses, and dashboard tabs.
- **Auto-Advancing Numeric PIN Pad (`.pin-pad` + `.pin-pad-slot`):** Tactile 4- or 6-digit slots (`56px` height, `IBM Plex Mono`, `1.45rem`) supporting single-tap entry, paste, SMS one-time-code autofill, and dark surface mode (`.pin-pad.dark` inside `.dark-card`).

## Vector Map & Mobile Thumb-Zone Primitives

- **Uber-Style Vector Map (`.vector-map-wrap`):** Borderless MapLibre GL + OpenFreeMap Positron style recolored to Pure Tonal Sora (`#f2f4f7` ground, `#d6e2f0` water, `#e7efe9` parks, `#e5e9f0` buildings), noisy POIs hidden, Latin/English labels prioritized, `#ffffff` + `#0a0d12` route halo/line, `.vm-hud-top` floating ETA/status pills (`>= 12.5px` monospace/DM Sans), `.vm-pin-*` callout pins, 60fps bearing-interpolated rider puck, and Esri World Light Gray Canvas fallback when WebGL is unavailable. Sits as a flat sibling on `#ffffff` canvas (never nested inside a `.card`).
- **Mobile Thumb-Zone Bar (`.mobile-bottom-bar` + `.has-bottom-bar`):** Fixed frosted-white bottom action dock on `<= 720px` viewports with `env(safe-area-inset-bottom)` padding and matching `.has-bottom-bar` bottom spacer so scroll content is never occluded.
- **Quick Action Pill Row (`.nav-action-bar`):** Minimum `44px` pill row for one-handed mobile actions (`Navigate`, `Call donor`, `Refresh GPS`).

## Structural & Anti-Slop Rules

- **Zero nested cards:** Never nest rounded/bordered boxes inside another rounded card. Use `.divider-list` hairlines (`1px solid var(--border)`) or flat layouts inside cards.
- **Zero kickers above headings:** Headings lead cleanly without tiny tracked uppercase kickers or pills stacked directly above them.
- **Zero numbered section labels:** Never render decorative `01` / `02` / `03` labels on headings or steps.
- **Zero side-tab accent borders:** Never place `border-left: 4px/6px solid ...` on rounded boxes.
- **Zero em dashes (`\u2014`):** Always use plain `-` across copy, code, and comments.
- **Minimum 44px mobile touch targets:** All interactive buttons, inputs, capsules, stepper buttons, tabs, and nav links maintain at least `44px` tap height on mobile.
