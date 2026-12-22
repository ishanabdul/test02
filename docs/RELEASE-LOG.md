# Release Log

## 2026-12-22 — Phone improvements (not deployed)

- On a phone, the attendance register (also the offline one) puts each student's name on its own line,
  with Present, Late, Absent and Excused across the full width as 44px buttons.
- The ERP can be added to a phone's home screen: it opens full screen with a belt icon on indigo, named
  "Red Belt". Icons come from the current belt mark (scripts/make-app-icons.mjs); they will be redrawn
  when the new logo arrives. Still not a store app: no notifications.

## 2026-12-18 — Phase 12: user manual and handover (not deployed)

- The user manual now explains every module, with 14 new screenshots: students, classes and attendance
  (also offline), memberships, finance, payroll, bookings, stock, messages, import.
- docs/HANDOVER.md lists what exists, the test evidence, the decisions Red Belt still has to make, and the
  steps that need the owner's approval (merge, hosting, real data, real messages and payments, go-live).

## 2026-12-18 — Phase 11: deployment package (not deployed)

- Everything needed to run the system on a server is in `infrastructure/`: one container image, a
  ready setup with the database, the app and automatic HTTPS, and a step-by-step guide.
- Nightly backup script (checked copies, 14 days kept) and a restore script that only restores into a
  new copy, never over the live data. Both were tested.
- Runbooks: restore, roll back an update, change passwords, what to do when something is wrong.
- Tested in a test environment only. No server, domain or hosting has been bought (OD-017).

## 2026-12-18 — Phase 10: quality, security and accessibility checks (not deployed)

- Every automated test was run: 150 unit, 338 integration (real database) and 63 browser tests. All passed.
- Security review of all the code on the branch: sign-in, sessions, permission checks, branch limits,
  online payment messages, imports and exports. No serious problems were found. No known weaknesses in
  the libraries used (`pnpm audit`).
- Every main screen checked for accessibility (WCAG 2.2 AA) on a computer and a phone. One fix: wide
  tables that scroll sideways on a phone can now be reached with the keyboard.
- Still to do before go-live: a scan of the hosted test site, a load test, and trial use by Red Belt staff.

## 2026-12-18 — Phase 9: student import from a spreadsheet (not deployed)

- **Import data** page (owner and general manager): download a template, upload a CSV (Excel: Save As,
  CSV UTF-8), and see every row checked: missing names, unknown branches, unreadable dates and phone
  numbers, and possible duplicates. Problem rows can be downloaded with the reasons, fixed and uploaded again.
- Nothing is added until **Import** is pressed (by a second person in production). Students and their
  guardians are created together, each tagged with the import; guardians already on record are reused.
- **Undo import** withdraws the imported students (nothing is deleted) as long as nothing was added to them yet.
- Defaults in OPEN-DECISIONS OD-047. Not yet: Excel files directly, enrolments, opening balances.

## 2026-12-18 — Phase 8: messages, online payments and journal export, in test mode (not deployed)

- **Nothing real is sent or charged.** WhatsApp, email and the payment provider are not chosen yet
  (OD-021, OD-022), so the system uses clearly labelled test stand-ins.
- **Message guardians** from a student's account (fee reminder, membership ending) and **Tell guardians**
  on a cancelled class session. WhatsApp only with the guardian's opt-in, otherwise email, otherwise
  logged as not sent. Every message is in the new **Messages** page (OD-046).
- **Pay online** on an invoice: creates a payment link; the **test checkout** lets staff act out a paid or
  declined card. A payment is recorded only from a signed provider message (forged, old or repeated ones
  are refused), exactly as a real provider will work.
- **Export journals (CSV)** on the Finance page for an outside accounting system.
- New permission `message.send` (owner, general manager, branch manager, receptionist).
- Settings: `PAYMENT_PROVIDER` (sandbox/off; off by default in production), `PAYMENT_WEBHOOK_SECRET`,
  `MESSAGE_PROVIDER` (log).

## 2026-12-18 — Phase 7: facility bookings and stock (not deployed)

- **Bookings** page: book a hall or mat for the academy or an outside hire, by branch and day. A facility
  can't be double-booked or booked while a class uses it (and a class can't be put over a booking).
  Cancelled bookings stay on record with the reason. The price is recorded only (OD-045).
- **Stock** page: item catalogue (organisation-wide), stock per branch with average cost and value, a Low
  badge at the reorder level, receive stock, give out or correct a count (reason required), move stock
  between branches, and the latest movements.
- **Sell from stock** on a student's account: one invoice at the student's home branch; stock goes out at
  average cost and the cost of sale is posted. Stock can never go below zero.
- Code review fixes: a coach's assignment is checked on the branch's own calendar day; an outside booking
  can't lose its customer name.

## 2026-12-18 — Phase 6: staff pay, leave and payroll (not deployed)

- Pay rates on each staff profile (monthly salary, per class taught, hourly), with history.
- Leave requests approved by a second person; unpaid leave comes off pay.
- Monthly payroll: worked out automatically, adjusted by hand, sent for approval, approved by a different
  person, finalised into the books split by branch, then marked paid. Payslips per person.
- Rules used are defaults, listed in OPEN-DECISIONS OD-044. No WPS file or gratuity yet (OD-014).

## 2026-12-18 — Phase 5: finance for the demo (not deployed)

- **Built with adjustable settings** (owner decision OD-043): Red Belt's finance rules are not confirmed
  yet, so each one is a setting or a safe default, listed in OPEN-DECISIONS (OD-008..013, OD-023 stay open).
- **Class-count plans**: a plan can include a number of classes (e.g. 8 a month); the profile shows
  "X of N classes used". Nothing blocks attendance when all are used.
- **Invoices** from the student's profile for a membership (with its registration fee) or other items;
  optional discount with a reason (above the discount limit needs a fee manager); VAT when switched on;
  printable invoice page; void an unpaid invoice (by reversal).
- **Payments** by cash, card, bank transfer or cheque; the oldest invoice is paid first and any extra is
  kept as credit; a repeated submission never charges twice. **Refunds** need a second person to approve.
- **Expenses**, the **Finance** page (money received, owed with ageing, income less expenses, invoices,
  payments, refunds, expenses) and **Finance settings** (VAT, days to pay, discount limit, accounts, months).
  The Overview shows invoiced and received this month and owed now.
- Every amount is posted to a double-entry ledger that always balances and cannot be edited; closed
  months take no new entries.
- **Code review fixes** (before release): zero invoices refused; duplicate or backdated payment choices
  handled; long lists and ageing totals no longer cut off; "this month" follows each branch's time zone;
  refunds give back their VAT share; no posting before a closed month; class counts moved to their own
  migration.

## 2026-12-17 — Phase 4: memberships, dashboard v1, offline attendance (not deployed)

- **Memberships**: plans per branch or for the whole organisation (length in months, price and
  registration fee stored as exact decimals with currency). Sell a membership against an enrolment, pause,
  resume (end date moves by the paused days), cancel with a last day and reason, renew from the day after
  the end. Two memberships for the same enrolment can never overlap (database rule). History is append-only.
  No discounts, proration or refunds: those rules are still open (OD-008..010). New open decisions
  OD-039 (pauses), OD-040 (cancel and renew), OD-041 (plans).
- **Dashboard v1** on the Overview page: active and new students, today's sessions and registers taken,
  attendance over 7 days, current and paused memberships, and memberships ending in the next 14 days with
  no renewal. Each figure only shows for people allowed to see it; branch scope is checked in the API.
- **Offline attendance** at `/offline`: registers for today and the next 7 days are kept on the device;
  marks made without a connection are saved on the device and sent when it returns. The server checks
  everything again; a mark that clashes with someone else's change or comes after the day is held for a
  manager under "Attendance to review" instead of overwriting (OD-042). Only attendance works offline.
- **Code review fixes** (before release): a renewed membership cannot be paused; a resume never runs past
  an ended enrolment; renewal locks the enrolment like a sale; applying a held mark checks the mark the
  manager saw and that the student is still on the register; a coach's quick second tap is not held as a
  clash; sign-out warns before deleting unsent marks, and a second person on the device never wipes them.

### Tests executed (local container, PostgreSQL 16, Node 22, Chromium)
| Suite | Command | Result |
|---|---|---|
| Lint / typecheck / format | `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Clean |
| Unit | `pnpm test` | **139 passed** (shared 12, api 127) |
| Integration (real Postgres) | `pnpm test:integration` | **226 passed** (13 files) |
| E2E (real API + database, Playwright) | `pnpm test:e2e` | **39 passed** (incl. going offline, reload served by the service worker, reconnect and send) |
| Schema drift | `pnpm --filter @redbelt/api run db:drift` | No difference (checked after each migration) |

## 2026-12-14 — Phase 4: students, catalogue, classes, enrolment and attendance (not deployed)

- **Students and guardians**: registration with duplicate warning, guardians and consent (OD-015a), medical
  section behind its own permission, emergency contacts, withdraw/reactivate with history kept.
- **Catalogue**: activities (initial list seeded once), levels, age groups, programmes per branch, ranks
  awarded and voided with history (OD-032).
- **Classes and timetable**: facilities per branch, classes with coaches and capacity, weekly times that
  generate sessions in the branch's time zone, one-off sessions, cancel and move with reasons, double
  booking of a class, facility or coach refused with the clashing dates (OD-033..035). Week timetable.
- **Enrolment and places**: students enrol in a programme at their registered branch (OD-036), get a
  place in a class up to its capacity, or join its waiting list when full; staff give places from the list
  (OD-037). Leaving a class keeps the history.
- **Attendance register** at `/sessions/{id}`: present, late, absent, excused; "mark the rest present";
  same-day changes are logged; after the day a change needs a correction with a reason (OD-006, OD-038);
  make-up students from other classes. Register links from the timetable and the class page.
- **Defect D-007** fixed: the class list was empty for organisation-wide users.

### Tests executed (local container, PostgreSQL 16, Node 22, Chromium)
| Suite | Command | Result |
|---|---|---|
| Lint / typecheck | `pnpm lint`, `pnpm typecheck` | Clean |
| Unit | `pnpm test` | **134 passed** (shared 12, api 122) |
| Integration (real Postgres) | `pnpm test:integration` | **189 passed** |
| E2E (real API + database, Playwright) | `pnpm test:e2e` | **30 passed** (with axe scans and phone-width checks) |
| Schema drift | `pnpm --filter @redbelt/api run db:drift` | No difference |

## 2026-12-14 — Phase 3 remainder (not deployed)

- **Structured logging** (SECURITY §7): pino JSON logs; NestJS logs go through it. One line per request
  with method, path (no query string), status, duration, request id and user id; never headers, cookies or
  bodies. Passwords, tokens, cookies, authorization, IBAN, Emirates ID and medical fields are redacted.
  `LOG_LEVEL` env variable.
- **Overview summary** `GET /api/v1/overview`: branch counts, staff count and managers per active branch,
  distinct people on current assignments, all limited to the caller's branch scope. The Overview page now
  makes one request instead of one per branch.
- **OpenAPI 3.1**: generated from route metadata, permissions and the zod schemas handlers already use.
  `pnpm openapi` writes `docs/api/openapi.json`; a unit test fails when it is stale; `/api/docs` serves it
  outside production. Response bodies are not described yet.
- **Accessibility**: axe-core scan (WCAG 2.2 A/AA tags) of every Phase 3 screen and sign-in in e2e. It found
  tertiary text at 4.15:1 on the page background; `--mat-500` darkened from #6b7389 to #5f677d (≥ 4.5:1 on
  every background). Manual keyboard and screen-reader pass still to do.

### Tests executed (local container, PostgreSQL 16, Node 22, Chromium)
| Suite | Command | Result |
|---|---|---|
| Lint / format / design assets / typecheck / build | `pnpm lint`, `pnpm format:check`, `pnpm design:check`, `pnpm typecheck`, `pnpm build` | Clean |
| Unit | `pnpm test` | **72 passed** (shared 12, api 60) |
| Integration (real Postgres) | `pnpm test:integration` | **78 passed** |
| E2E (real API + database, Playwright) | `pnpm test:e2e` | **12 passed** (adds the axe scan) |
| Dependency audit | `pnpm audit --prod --audit-level high` | No known vulnerabilities |

## 2026-12-12 — Design direction 2 "Dojo indigo" (not deployed)

The owner found direction 1 generic. New identity drawn from the academy: indigo structure, belt red used
only for the brand, the sidebar belt stripe and the current-page marker, indigo primary buttons (so normal
and destructive actions no longer share a red), Readex Pro headings (Latin + Arabic) with Inter for body
and tables. New sign-in screen (indigo panel with the tied belt), new Overview home page (summary, branches
without a manager, branch roster, latest activity; real data only), plain-language activity labels,
identifiers without monospace. Prototypes in `design/screens` updated to the same styles.

### Tests executed (local container)
| Suite | Command | Result |
|---|---|---|
| Lint / format / design assets / typecheck | `pnpm lint`, `pnpm format:check`, `pnpm design:check`, `pnpm typecheck` | Clean |
| E2E (real API + database) | `pnpm test:e2e` | **11 passed**: now also covers the Overview and the sign-in screen at 3 viewports; zero console errors, no horizontal scroll |
| Prototype captures | `node scripts/design-screenshots.js design/screenshots …` | **33/33**: 0 console errors, 0 px overflow |
| Contrast (WCAG AA) | inline check | 12/12 pairs ≥ 4.5:1 |

Self-critique fixes before commit: invisible belt tip on indigo, tagline over the belt art, a knot line
that read as a "no" sign, sidebar belt collapsing on tablet, brand text hidden on phone sign-in, system
wording in the activity list. Known limit: the Overview requests each active branch's staff list
separately; replace with a summary endpoint before branch counts reach the dozens.

## 2026-12-12 — Phase 3 web app (not deployed)

Added: `apps/web` (Next.js 16 / React 19) and `packages/ui`. Screens: sign-in, forced and voluntary
password change, app shell (sidebar, icon rail on tablet, bottom nav on mobile, branch scope in the top
bar), branches list and detail (details, staff, activity), staff/employees, users (one-time temporary
password, role grants per branch or organisation-wide, disable/enable, reset), roles (permission checklist),
audit log (filters, diff, load more). API: audit entries now include the actor's name and email.

### Tests executed (local container, PostgreSQL 16, Node 22, Chromium)
| Suite | Command | Result |
|---|---|---|
| Lint / format / design assets / typecheck | `pnpm lint`, `pnpm format:check`, `pnpm design:check`, `pnpm typecheck` | Clean |
| Unit | `pnpm test` | **63 passed** (shared 12, api 51) |
| Integration (real Postgres) | `pnpm test:integration` | **71 passed** |
| E2E (real API + database, Playwright) | `pnpm test:e2e` | **11 passed**: sign-in errors, forced change, create/edit/deactivate/activate branch, add employee + manager, create user + branch role, branch-scoped user sees one branch and is refused another, audit viewer; 6 screens × 3 viewports with zero console errors and no horizontal scroll |
| Dependency audit | `pnpm audit --prod --audit-level high` | No known vulnerabilities |

GitHub Actions: run 48957427397 on commit 32d8bad, all three jobs **success** (checks, web e2e, DB spike).
Not run: axe accessibility scan, screen-reader pass, load tests.

### Defects found and fixed
D-002 closed drawers visible; D-003 10 px mobile overflow; D-004 root build script; D-006 build-time
`API_URL`. D-005 (client IP behind the Next.js proxy) is mitigated by a deployment rule, to verify in staging.

## 2026-12-12 — Phase 0 tooling + Phase 3 core foundation API (not deployed)

Added: pnpm monorepo, CI workflow, `packages/shared`, `apps/api`, database schema and migrations (identity,
branches, staff assignments, audit, RLS). See CURRENT-STATE.md for endpoints.

### Tests executed (local container, PostgreSQL 16, Node 22)
| Suite | Command | Result |
|---|---|---|
| Lint / format / typecheck | `pnpm lint`, `pnpm format:check`, `pnpm typecheck` | Clean |
| Unit (shared) | `pnpm test` | **12 passed** |
| Unit (api) | `pnpm test` | **51 passed** |
| Integration (api, real Postgres) | `pnpm test:integration` | **71 passed** |
| Prisma schema vs SQL migrations | `pnpm db:drift` | No difference (and exit 2 confirmed on a deliberate mismatch) |
| Dependency audit | `pnpm audit --prod --audit-level high` | No known vulnerabilities (after `effect` override, GHSA-7589-6fvf-x4pw) |
| DB spike | `database/spikes/run_spike.sh` | **22 passed, 0 failed** |
| Mutation checks | CSRF check removed; RLS scope widened; repository filter removed | Each caught by at least one test (filter-only/RLS-only removal intentionally still safe: defence in depth) |

GitHub Actions: run 48954801406 on commit 24598b1, both jobs **success** (checks + DB spike).
Not run: e2e/UI tests (no web app yet), load tests.

### Reviews
- Security review (manual, against the security-review checklist): fixed CSRF token not recoverable after
  reload (now HMAC-derived from the session); documented `TRUST_PROXY_HOPS` and seed handling.
- Code review (8 findings): all fixed. Empty-permission roles caused 500; a manager could assign an
  invisible employee; DB constraint errors mapped to 500; seed entry guard could silently skip;
  employee visibility mismatch; unknown branch staff list 200; unbounded locked-login audit rows;
  proposed rules recorded as OD-025…OD-030.

## 2026-12-12 — Phase 0–2 deliverables (documentation, design; no application release)

Added: repository audit, tooling inventory, project skills, CLAUDE.md, draft SRS and business analysis,
architecture/database/API/security/deployment/DR docs, design system and ten screen prototypes,
database integrity spike.

### Tests executed
| Suite | Command | Result |
|---|---|---|
| DB integrity spike (PostgreSQL 16.15, local throwaway cluster) | `database/spikes/run_spike.sh` | First run: 14 passed, 8 failed (defect D-001). After fix: **22 passed, 0 failed** |
| Prototype screenshots: 11 pages × 3 viewports | `node scripts/design-screenshots.js design/screenshots design/screens/*.html design/index.html` | **33/33 captures: 0 console errors, 0 px horizontal overflow** (after fixes listed in design/README.md) |
| Token contrast (WCAG AA) | inline Python check | 12/12 pairs ≥ 4.5:1 after `--stone-500` change |

Not run: application unit/integration/e2e tests (no application code yet).
