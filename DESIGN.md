---
version: alpha
name: ELVON-STORE-design-system
description: Luxury-tech phone-accessories storefront. Near-black canvas bands (#181818) with white product bands, one action colour (ELVON red), sharp corners, hairline borders, photography first, calm motion. Synthesised from Ferrari (chiaroscuro, sparse red), DJI (photo tiles, sticky purchase bar, one action colour), Apple (white space, big type) and Tesla/Nike (full-bleed imagery) design notes from github.com/VoltAgent/awesome-design-md.
colors:
  canvas-dark: "#181818"
  surface-dark: "#232323"
  hairline-dark: "#303030"
  grey-on-dark: "#969696"
  primary: "#DA291C"
  primary-hover: "#B01E0A"
  canvas-light: "#FFFFFF"
  surface-light: "#F7F7F7"
  hairline-light: "#E6E6E6"
  ink: "#1D1D1F"
  ink-secondary: "#6E6E73"
  success: "#2BE37B"
typography:
  note: Arabic UI font stays as loaded in index.html; Latin labels use ui-monospace for tech chips. Headings weight 600-700, letter-spacing -0.025em; body 400-600.
rounded:
  card: 4px
  panel: 6px
  button: 2px
  chip: 2px
  nav-pill: 14px
spacing: { xs: 8px, sm: 16px, md: 24px, lg: 32px, xl: 48px }
---

# ELVON STORE design rules

## Principles
1. **Chiaroscuro**: dark bands (header, benefits strip, hero, footer, bottom nav, sticky buy bar) frame white product bands.
2. **One action colour**: `primary` red is for actions only (Shop, Add to cart, Order, active nav). Never use it for large fills outside hero glow.
3. **Photography first**: product images sit flat on `surface-light`, no heavy shadows. Shadows only on hover lift and floating bars.
4. **Sharp and precise**: 2px buttons, 4px cards, 6px panels, 1px hairlines. No pill buttons except status chips.
5. **Calm motion**: fade/rise on entry (CSS `animation-timeline: view()` where supported), press scale .975, hover lift -3px. Honour `prefers-reduced-motion`.
6. **Tech cues**: monospace chip "ELVON // ONLINE", red grid-glow in the hero, thin 3px free-shipping bar.

## Components
- **Hero** (`.ev3-hero`): dark, grid + red radial glow, gradient sub-headline, primary red rectangle + ghost outline button, trust row, "TOP PICK" featured product card.
- **Product card** (`.pc`): white, 1px `hairline-light`, 4px radius, square image on `surface-light`, bold price, square red add button, hover red border + soft shadow.
- **Section title** (`.ev-h2`): 3px red bar on the leading edge.
- **Bottom nav** (mobile): floating near-black glass, active item filled red.
- **Sticky buy bar** (product page, mobile): near-black, price white, primary red "اطلب دابا" + outline "زيد للسلة".
- **Forms** (cart/order): 4px inputs, 1px `#D2D2D2`, red focus ring.

## Do
- Keep text left to the stepped ink colours; use `grey-on-dark` on dark.
- Keep one primary CTA per view.
- Real product claims only (no invented specs).

## Don't
- Don't add new accent colours, gradients on buttons, or rounded pills.
- Don't put heavy shadows on cards.
- Don't animate layout properties; use opacity/transform only.

Implementation lives in the `ev3-apple` style block of `index.html` (layers: Apple base, tech hero, luxe, luxe v2).
