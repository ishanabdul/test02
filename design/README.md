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
| `assets/inter-latin-wght-normal.woff2` | Inter variable font (OFL 1.1), self-hosted: body and tables |
| `assets/readex-pro-*-wght-normal.woff2` | Readex Pro variable font, Latin + Arabic (OFL 1.1): headings, navigation, brand |
| `screens/*.html` | The ten screens |
| `screenshots/` | Review captures at 1440×900, 834×1112, 390×844 |

## Direction 2: "Dojo indigo" (2026-12-12, replaces the warm-white direction)
The owner judged the first direction generic. Direction 2 takes its identity from the academy itself:

| Name | Value | Role |
|---|---|---|
| Indigo | `#18203A` | Sidebar, sign-in panel, primary buttons, headings tint (the dye of a gi) |
| Belt red | `#B3222A` | Brand only: logo mark, the belt stripe, the current-page marker. Never on buttons or status |
| Belt tip / tape | `#05070C` / `#CDB57A` | Black tip and rank tapes at the end of the belt stripe |
| Mat | `#EEF0F4` | Cool canvas (not cream) |
| Steel | `#586178` | Secondary text |
| Crimson | `#C0321F` | Errors and destructive actions, always with an icon and text |

- **Type:** Readex Pro (Latin + Arabic, OFL) for headings, navigation and the brand; Inter for body text
  and tables, because it has tabular figures for amounts (Readex Pro does not).
- **The one bold element:** the belt. A red stripe runs across the indigo sidebar under the academy name
  and ends in a black tip with two rank tapes; the sign-in screen shows the tied belt large. Everything
  else stays quiet: white cards with hairline borders on the mat canvas, no decorative shadows.
- **Why red is rare:** a red belt is the highest rank, so red marks only what matters most (brand, where
  you are). Buttons are indigo, so a normal action never looks like a destructive (crimson) one, which was
  a real ambiguity in direction 1 where brand red and error red were nearly the same colour.
- **Home page:** an Overview with a plain-language summary, a "needs attention" list (e.g. branches with
  no manager), the branch roster and the latest activity. Only real data; no invented KPIs.
- Contrast: all text pairs ≥ 4.5:1 (checked 2026-12-12: text on mat 14.8, steel on mat 5.4, white on
  indigo 16.1, sidebar text 9.7, sidebar muted 5.3).

The belt mark is a **placeholder** drawn from simple shapes. Replace it with the client's official logo
once supplied (open question 1).

## Rules (summary — full list in `.claude/skills/redbelt-ui-ux`)
- One primary button per screen. Destructive/financial actions state the amount and branch.
- Active branch scope always visible in the top bar; branch lists come from the API.
- Numbers right-aligned, tabular; text left-aligned; money as `AED 1,250.00` or column header "(AED)".
- Status = text + tint (+ icon for alerts); never colour alone.
- `--text-tertiary` (`--mat-500`, #5f677d) meets 4.5:1 on every background token, including `--bg-muted` (4.64:1). It was #6b7389 until 2026-12-14; that failed on the canvas (4.15:1), found by the axe scan.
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
