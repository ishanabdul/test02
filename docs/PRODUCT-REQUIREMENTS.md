# Product Requirements

## Problem
Red Belt Academy runs multiple branches, 10+ activities, 1,500+ students and 20+ coaches on Excel and
manual processes. Information is fragmented by branch and person; finance has no ledger; attendance,
fees and payroll are hard to reconcile; management has no reliable cross-branch view.

## Product
One secure, responsive web ERP that every staff role uses daily, with each role seeing only what its
permissions and branch assignments allow. It becomes the financial source of truth.

## Out of scope
Parent/student/coach mobile apps or portals; public website; e-commerce; replacing a statutory
accounting system's filing functions (ERP produces exports instead).

## Personas and their key jobs

| Persona | Typical day | Top jobs | Success looks like |
|---|---|---|---|
| Receptionist (one or two branches) | Front desk, walk-ins, payments | Register student + guardian, enrol, take payment, print receipt, check today's classes | New student registered and paid in under 3 minutes without training |
| Coach | Teaches several classes, possibly at 2 branches | See today's classes, mark attendance (even with weak Wi-Fi) | Register marked in < 30 s for a 20-student class |
| Branch Manager | Runs a branch | Monitor attendance, outstanding fees, schedule, staff | Knows branch health at a glance each morning |
| Accountant | Finance across branches | Invoices, receipts, expenses, reconciliations, period close, reports | Month-end close with balanced trial balance and reconciled bank/cash |
| HR/Payroll | Monthly | Staff records, leave, payroll run, payslips | Payroll prepared from data, approved and finalised with no spreadsheet |
| General Manager | Organisation | Compare branches, approve, fix problems | Decisions based on consolidated, trustworthy numbers |
| Owner/Director | Strategic | Revenue, growth, profitability by branch & activity | Can open a new branch from Settings, same day |
| Inventory Admin | Uniforms/equipment | Receive, transfer, adjust, reorder | Accurate stock per branch |
| Auditor | Periodic | Read-only review, audit trail | Can trace any number to source documents |

## Release proposal (pending OD-020)

| Release | Contents |
|---|---|
| R1 "Operate" | Auth/RBAC/branches, students & guardians, activities/programmes, classes & timetable, attendance (online), memberships & invoicing, payments (manual methods), ledger + core financial reports, dashboard, Excel import of students |
| R2 "Control" | Expenses/AP/suppliers, refunds/credit notes, bank & cash reconciliation, period close, staff & coaches, payroll, offline attendance PWA |
| R3 "Grow" | CRM/admissions, facilities & court booking, inventory, notifications (WhatsApp/email), payment gateway, accounting export |

## Success metrics (proposed)
- 100% of active students and enrolments in the ERP within 30 days of go-live.
- Daily attendance recorded for ≥ 95% of held sessions.
- Month-end trial balance balanced and AR reconciled every month.
- Zero critical security or financial-integrity defects open in production.
