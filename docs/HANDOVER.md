# Handover

_2026-12-18. Prepared at the end of Phase 12 for the owner (CoreSoft) and, later, Red Belt Academy._

## What exists

The Red Belt Academy ERP is built and tested, and has not been deployed anywhere yet. It covers:

| Area | Main screens |
|---|---|
| Branches, staff, users, roles, audit log | Branches, Staff, Users, Roles, Audit log |
| Students and guardians, medical, consent | Students, Register student, student page |
| Programmes, classes, timetable, enrolment, waiting lists | Activities and levels, Programmes, Classes, Timetable |
| Attendance, corrections, offline registers | Session register, Offline registers, Attendance to review |
| Memberships (class-count plans) | Membership plans, student page |
| Finance: invoices, payments, credit, refunds, expenses, month close, journal export | Finance, Finance settings, invoice page |
| HR and payroll: pay rates, leave, payroll with second approver, payslips | Staff (person), Payroll |
| Facility bookings | Bookings |
| Stock: items, suppliers, receiving, transfers, sales to students | Stock, student account |
| Messages and online payments (test mode only) | Messages, invoice page, test checkout |
| Import of students and guardians from CSV | Import data |

All code is on branch `claude/dazzling-hawking-vwma8g` of `ishanabdul/test02`. It has not been merged to `main`.

## Evidence (2026-12-18)

- 150 unit, 338 integration (real PostgreSQL 16) and 63 browser tests passed; accessibility (WCAG 2.2 AA)
  checked on every main screen, desktop and phone; security review with no high-confidence findings;
  `pnpm audit --prod` clean. See docs/RELEASE-LOG.md and docs/SECURITY.md.
- The deployment package (infrastructure/) was built and run in a test environment: HTTPS sign-in,
  migrations, first owner, backup and restore all worked.

## Documents

| For | Where |
|---|---|
| Staff using the system | User manual (Claude Doc, linked from the project), screenshots in the project files `user-manual/screenshots/` |
| Running it on a server | infrastructure/README.md and infrastructure/runbooks/ |
| What is built and what is next | docs/CURRENT-STATE.md, docs/IMPLEMENTATION-ROADMAP.md |
| Rules that still need Red Belt's answer | docs/OPEN-DECISIONS.md |
| Developers | README.md, CLAUDE.md, docs/ARCHITECTURE.md, docs/DATABASE.md, docs/API-STANDARDS.md, docs/api/openapi.json |

## Before real use: decisions Red Belt must make

Everything below runs on a safe default today and is a setting or a small change once answered.

| Who answers | Decisions |
|---|---|
| Red Belt owner | Branch list (OD-002), first-release scope (OD-020), who may open branches (OD-024), Arabic (OD-019), two-step sign-in (OD-018), hosting and budget (OD-017) |
| Red Belt accountant | Part-month fees (OD-008), discounts (OD-009), refunds (OD-010), VAT (OD-011), rounding (OD-012), stock valuation (OD-013), revenue timing (OD-023) |
| HR adviser | WPS, gratuity, leave (OD-014), commissions (OD-016), payroll defaults (OD-044) |
| Legal / data protection | PDPL, data residency, retention, consent (OD-015) |
| Owner, with quotes | Payment provider (OD-021), WhatsApp and email providers (OD-022), message wording (OD-046) |
| Owner, with Red Belt's files | Import format and a test migration (OD-047, OD-001) |

## Steps that need the owner's approval

Nothing below has been done:

1. Merge the branch into `main` (or open a pull request for review).
2. Buy hosting and a domain, and set up a staging site (OD-017).
3. Import Red Belt's real records.
4. Switch on real messages or real card payments.
5. Finalise a real payroll.
6. Go live.

## Known limits

CRM (enquiries, trials), wider reports and Excel export, credit notes, bank reconciliation, profit and loss
and balance sheet screens, enrolment and opening-balance import, MFA and email password reset are not built.
The container image is about 1.8 GB and can be slimmed. Redis and background jobs are planned but not yet
needed by any feature.
