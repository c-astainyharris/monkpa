---
name: "MonKpa Design System"
description: "A trustworthy, mobile-first Liberian digital accommodation and local business marketplace built on deep forest green, warm off-white surfaces, and crisp sans-serif typography."
---

## Overview

MonKpa ("Find your room. See it's real. Call the owner.") is a Liberian digital accommodation and local business discovery platform designed primarily for budget Android phones (360px–430px) and responsive desktop dashboards. The visual identity is warm, grounded, and civic-minded—feeling like a reliable local utility rather than a luxury real estate portal.

The design system uses a **Corporate / Modern** foundation with restrained tonal layering, crisp borders, and zero decorative clutter. It avoids excessive gradients, glassmorphism, overly rounded pill shapes, and cartoon illustrations in favor of authentic residential photography, clear status badges, and high-contrast, scannable typography.

## Colors

The palette anchors on **Deep Forest Green** (`#012D1D` and `#1B4332`) for primary actions, brand trust, and header identity, paired with **Fresh Green** (`#006E2D`) for verified badges, active availability, and secondary accents. Surfaces sit on a **Warm Off-White** (`#FAF9F6`) ground with pure white (`#FFFFFF`) elevated cards and **Dark Charcoal** (`#1A1C1A`) primary text.

- **Primary:** Deep forest green for primary CTAs, active navigation, and brand authority.
- **Secondary:** Fresh green for positive confirmations, verified badges, and availability indicators.
- **Warning (Amber):** Reserved strictly for pending review states, 14-day availability reminders, and anti-scam caution banners.
- **Error (Red):** Reserved strictly for scam reports, overdue/expired warnings, and destructive actions.

```yaml
colors:
  warning: "#92400E"
  on-warning: "#FFFFFF"
  warning-container: "#FEF3C7"
  on-warning-container: "#78350F"
  success: "#15803D"
  on-success: "#FFFFFF"
  success-container: "#DCFCE7"
  on-success-container: "#14532D"
  light:
    primary: "#012D1D"
    on-primary: "#FFFFFF"
    primary-container: "#1B4332"
    on-primary-container: "#E6F4EC"
    secondary: "#006E2D"
    on-secondary: "#FFFFFF"
    secondary-container: "#DCFCE7"
    on-secondary-container: "#004D1F"
    tertiary: "#401B1B"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#5A302F"
    on-tertiary-container: "#FDE8E7"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FAF9F6"
    on-background: "#1A1C1A"
    surface: "#FAF9F6"
    surface-dim: "#DBDAD7"
    surface-bright: "#FAF9F6"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F4F3F0"
    surface-container: "#EFEEEB"
    surface-container-high: "#E9E8E5"
    surface-container-highest: "#E3E2DF"
    on-surface: "#1A1C1A"
    surface-variant: "#DDE4DE"
    on-surface-variant: "#414844"
    outline: "#717973"
    outline-variant: "#C1C8C2"
    inverse-surface: "#2F312F"
    inverse-on-surface: "#F2F1EE"
    inverse-primary: "#A5D0B9"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#A5D0B9"
    on-primary: "#0E3727"
    primary-container: "#1B4332"
    on-primary-container: "#CFE8DA"
    secondary: "#62DF7D"
    on-secondary: "#003914"
    secondary-container: "#1CA64D"
    on-secondary-container: "#00250B"
    tertiary: "#F5B7B4"
    on-tertiary: "#4C2524"
    tertiary-container: "#5A302F"
    on-tertiary-container: "#FDE8E7"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#121412"
    on-background: "#E3E2DF"
    surface: "#121412"
    surface-dim: "#121412"
    surface-bright: "#383938"
    surface-container-lowest: "#0D0F0D"
    surface-container-low: "#1A1C1A"
    surface-container: "#1F201E"
    surface-container-high: "#292A29"
    surface-container-highest: "#343533"
    on-surface: "#E3E2DF"
    surface-variant: "#414844"
    on-surface-variant: "#C1C8C2"
    outline: "#8B938D"
    outline-variant: "#414844"
    inverse-surface: "#E3E2DF"
    inverse-on-surface: "#2F312F"
    inverse-primary: "#3F6653"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

**Jost** provides a clear, geometric sans-serif voice for display and section headings, while **Radio Canada Big** delivers high-legibility neo-grotesque body copy tuned for small Android screens (360px–430px) and low-DPI displays. **Red Hat Mono** handles reference codes, OTP inputs, and transaction IDs. All currency values (`USD` and `LRD`) use `tabular-nums` for clean vertical alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Jost"
    fontSize: 40px
    fontWeight: 700
    lineHeight: 46px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Jost"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Jost"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg-mobile:
    fontFamily: "Jost"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.15px
  headline-md:
    fontFamily: "Jost"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Radio Canada Big"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Radio Canada Big"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Radio Canada Big"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0px
  body-md:
    fontFamily: "Radio Canada Big"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Radio Canada Big"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Radio Canada Big"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Radio Canada Big"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.25px
  label-sm:
    fontFamily: "Radio Canada Big"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Red Hat Mono"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.5px
```

## Layout & Spacing

MonKpa follows a **Mobile-First Fluid Grid** (360px–430px single-column with 16px page margins and 44px+ touch targets) that expands to a **Fixed-Max-Width Grid** (max 1200px) with 2-column and 3-column listing grids on tablet and desktop, and a persistent left sidebar (240px) on desktop dashboards. All spacing adheres to a 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 16px
```

## Elevation & Depth

Hierarchy relies on **Tonal Layers** and **Low-Contrast Outlines** rather than heavy drop shadows or frosted glass. Cards sit on `surface-container-lowest` (`#FFFFFF`) over a `surface` (`#FAF9F6`) ground with subtle `1px` `outline-variant` (`#C1C8C2`) borders. Sticky mobile bottom navigation and desktop top bars use crisp 1px borders and solid backgrounds—never `backdrop-blur`.

## Shapes

Corners are structured and practical—moderately rounded to feel welcoming without looking bubbly or toy-like. Buttons and inputs use `8px` (`DEFAULT`), listing cards use `12px` (`md`), and modals/sheets use `16px` (`lg`).

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Interactions feel brisk and lightweight so the app stays responsive on entry-level Android hardware. Feedback on taps and toggles completes in `100ms`, while drawers and modals enter in `200ms` with smooth deceleration. Nothing loops or animates purely for decoration.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Plain-spoken, warm, and direct. Write the way people in Monrovia and across Liberia talk about rooms—clear, practical, and free of corporate jargon.
- **Capitalisation:** Sentence case for headings, buttons, and navigation labels; Title Case for proper nouns (counties, communities, and MonKpa product tiers like **Phone Confirmed**, **Verified**, and **MonKpa Certified**).
- **Terminology:** Always say **Empty Room** (not "Single Unit"), **Community** (not "Neighborhood"), **Lister** or **Owner** (not "Vendor"), and **Seekers** (not "Buyers").
- **Button labels:** Action-oriented verbs (`Find a room`, `Call owner`, `WhatsApp owner`, `Confirm still available`, `Post a listing`).
- **Numbers & currency:** Display prices in `USD` (`$25/month`) or `LRD` (`L$4,500/month`) as entered, with `tabular-nums` and clear rental periods.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Alert** → `@components/alert.html` — `alert-info`
- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
