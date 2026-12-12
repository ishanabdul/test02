# Red Belt Academy ERP — Design system v0.1 (draft for review)

Static HTML/CSS prototypes of the design system and the ten initial screens (master prompt §7.6).
**No backend, sample data only.** Open `design/index.html` in a browser; every screen links from there.

## Files
| Path | Purpose |
|---|---|
| `tokens.css` | Primitive → semantic → component tokens (colour, type, spacing, radius, elevation, motion, layout) |
| `components.css` | Shared components: shell, sidebar, top bar, buttons, inputs, selects, segmented control, cards, stats, tables, badges, tags, alerts, toasts, tabs, drawer, dialog, empty and loading states, responsive rules |
| `assets/shell.js` | Renders the identical sidebar/top bar on every screen (becomes a React layout in `packages/ui`) |
| `assets/icons.svg`, `icons.js` | Lucide 1.90.0 subset (ISC licence) |
| `assets/inter-latin-wght-normal.woff2` | Inter variable font (OFL 1.1), self-hosted |
| `screens/*.html` | The ten screens |
| `screenshots/` | Review captures at 1440×900, 834×1112, 390×844 |

## Direction
Warm white canvas (`#FCFBF9`), soft stone surfaces, charcoal text (`#1C1B19`), a single deep Red Belt
red (`#8F1D21`) for primary actions, the active nav marker and brand mark — never for errors.
Errors use a distinct crimson (`#B42318`) **with an icon and text**. Inter at 14px body with tabular
numerals for every amount. Fine 1px borders, almost no shadow, no gradients or decorative charts.

The brand mark is a placeholder (red square with a belt). **Replace with the client's official logo**
once supplied; no new logo should be invented.

## Rules (summary — full list in `.claude/skills/redbelt-ui-ux`)
- One primary button per screen. Destructive/financial actions state the amount and branch.
- Active branch scope always visible in the top bar; branch lists come from the API.
- Numbers right-aligned, tabular; text left-aligned; money as `AED 1,250.00` or column header "(AED)".
- Status = text + tint (+ icon for alerts); never colour alone.
- `--text-tertiary` must not be used on `--bg-muted` (contrast 4.44:1); use `--text-secondary` there.
- Breakpoints: mobile < 768 (bottom nav, 44px targets), tablet 768–1199 (icon sidebar), desktop ≥ 1200.

## Screens and what each demonstrates
| # | Screen | Shows |
|---|---|---|
| 1 | Login | Minimal sign-in, MFA notice for privileged roles |
| 2 | Dashboard | KPI strip, branch comparison with consolidated total, today's classes, approvals, alerts, coach utilisation; date/activity filters |
| 3 | Student list | Search, branch/activity/status filters, multi-branch enrolments per student |
| 4 | Student profile | Enrolments at two branches, guardians with role flags, restricted medical card, fees, balance |
| 5 | Registration | Step progress, duplicate detection, guardian reuse across siblings, inline validation |
| 6 | Attendance register | Coach view, P/L/A/E bulk marking, **offline state** and sync status, edit window |
| 7 | Finance dashboard | Period summary, AR aging by branch, recent transactions, period status, trial balance check |
| 8 | Invoice & payment | Invoice lines with discount, payment drawer with **ledger preview**, history with journal ref |
| 9 | Timetable | Week grid, filters, full/cancelled/conflict states, cross-branch coach conflict alert |
| 10 | Coach dashboard | Role-specific navigation, today's classes across branches, incomplete register reminder |

## Verification performed (2026-12-12)
Command: `node scripts/design-screenshots.js design/screenshots design/screens/*.html design/index.html`
(Chromium via pre-installed Playwright).

| Check | Result |
|---|---|
| Console errors, 11 pages × 3 viewports | 0 errors |
| Horizontal overflow at 390 / 834 / 1440 px | 0 px on all 33 captures (after fixing grid min-width and an unwrapped table) |
| Token contrast (WCAG 2.2 AA, 4.5:1) | 12/12 checked pairs pass after darkening `--stone-500` to `#716d66` |
| Visual review by Claude of screenshots | Fixed: table text wrapping, ragged stat borders on tablet, overlapping prototype label, clipped timetable blocks, ambiguous "full" colour, mobile register layout, mobile nav labels, login label collision |

Not yet done: automated axe-core audit, screen-reader pass, keyboard-only walkthrough, real-device
testing, owner/client design review. These are required before the design gate (G1) closes.

## Decision: plain CSS instead of Tailwind (2026-12-12)
The web app uses `tokens.css` and `components.css` from this folder directly (copied into `packages/ui`
by `scripts/sync-design-assets.mjs`; `pnpm design:check` fails CI if the copies drift).
Why: the prototypes are already written in these classes, so one CSS source serves both the reviewed
prototypes and the app, with no second mapping of tokens to utility classes to keep in step. Cost: none
(no extra dependency). Risk: class names are global; app-only additions live in `packages/ui/src/styles/app.css`.
Revisit if component styling grows beyond what plain CSS keeps tidy.

## Open design questions for the owner
1. Official logo and any brand colour codes (the red used here is a proposal).
2. Arabic/RTL needed at launch? (layout already uses logical CSS properties — OD-019)
3. Dashboard density: is one KPI strip + tables the right level, or are trend charts expected?
