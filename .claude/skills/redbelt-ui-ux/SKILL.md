---
name: redbelt-ui-ux
description: The single design authority for the Red Belt ERP interface — tokens, components, layout, copy and accessibility. Use whenever building, styling or reviewing any screen, component, form, table, dashboard, empty/loading/error state, or responsive behaviour. Overrides other design skills where they conflict.
---

# Red Belt UI/UX

Source of truth: `design/tokens.css`, `design/components.css`, `design/README.md`, prototypes in
`design/screens/`. Implementation target: `packages/ui` (React + plain CSS: `design/` tokens/components synced by
`scripts/sync-design-assets.mjs`, checked in CI with `pnpm design:check`; no Tailwind, see design/README.md).

## Direction
Premium, minimal, operational. References for *feel* only: Linear (navigation), Stripe (financial
tables), Apple (type & restraint), Notion (organisation). Warm white canvas, soft grey surfaces, charcoal
text, one restrained red (`--rb-red-600`) used for primary actions and the active nav marker only.
Inter, tabular numerals for money. Lucide icons, 1.5px stroke, 16/20px.

## Rules
- One primary purpose and at most one primary button per screen.
- Status uses text + subtle tint, never colour alone. Red is brand, not error — errors use `--danger`.
- Tables: left-aligned text, right-aligned numbers, tabular-nums, 40px rows (32px dense), sticky header.
- Forms: one column, labels above, helper text below, validation on blur + submit, errors say how to fix.
- Destructive actions confirm with the object's name; financial actions show the amount and branch.
- Always show the active branch scope in the top bar; branch lists come from the API, never hardcoded.
- No gradients, glassmorphism, neon, heavy shadows, decorative charts, gratuitous motion (≤150ms fades).
- Every list has empty, loading (skeleton) and error states.
- Accessibility: WCAG 2.2 AA contrast, visible focus ring (`--focus`), full keyboard path, 44px touch
  targets on mobile, `prefers-reduced-motion` respected.
- Breakpoints: mobile < 768, tablet 768–1199 (sidebar collapses to icons), desktop ≥ 1200.

## Copy
Plain, short, sentence case. "Record payment", not "Submit". Dates `12 Dec 2026`; money `AED 1,250.00`.
Realistic sample data; never Lorem Ipsum.
