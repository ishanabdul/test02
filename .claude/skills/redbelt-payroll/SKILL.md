---
name: redbelt-payroll
description: Payroll rules for the Red Belt ERP — compensation types, payroll periods, the Draft→Review→Approval→Finalisation→Payslip workflow, allocations to branches, and accounting integration. Use when touching salaries, hourly/per-class pay, commissions, allowances, deductions, leave adjustments, payslips or WPS.
---

# Red Belt payroll

## Compensation components (configurable per employee, effective-dated)

fixed_monthly · hourly (timesheet hours) · per_class (held class sessions taught, from attendance module) ·
commission (rule-based, OD-016) · allowance · deduction · leave_adjustment · other_approved_adjustment.

## Workflow (state machine, enforced in service + DB check)

`draft → in_review → approved → finalised` (+ `payslips_issued`). Backwards moves only before
`finalised` and only with a reason. Approver ≠ preparer. Finalised runs are immutable; corrections go into
the next period as adjustment lines referencing the original run.

## Calculation

Pure functions in `packages/shared/payroll` taking inputs → line items; no DB access; exhaustive unit tests
with fixed fixtures. Decimal arithmetic, round per line to 2 dp.

## Branch allocation

Cost per employee is split across branches by: actual per-class sessions taught per branch (per-class pay),
otherwise `employee_branch_assignments.allocation_percent` effective in the period. Allocations must total
100% — validated before approval.

## Accounting

On finalisation emit `PayrollFinalised`; finance posts salary expense (per branch) / payroll payable.
Payment run posts payable / bank.

## Compliance

UAE WPS SIF export, gratuity and leave entitlements need confirmation from a qualified adviser (OD-014).
Do not claim compliance. Do not finalise real payroll without explicit owner approval.
