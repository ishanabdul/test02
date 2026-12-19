---
name: redbelt-finance
description: Double-entry accounting, invoicing, payments, refunds and financial reporting rules for the Red Belt ERP. Use for anything touching money: chart of accounts, journals, ledger, invoices, receipts, credit notes, refunds, expenses, suppliers, bank/cash, reconciliation, periods, trial balance, P&L, balance sheet, cash flow, or financial exports.
---

# Red Belt finance

Business rules: `docs/BUSINESS-RULES.md` §Finance. **Check OPEN-DECISIONS first** — VAT, refunds,
proration, discounts and revenue recognition are open until the accountant approves.

## Invariants (enforced in DB _and_ service)

1. A journal is `draft` → `posted` (→ `reversed`). Only `posted` lines count in reports.
2. Posted journal: Σdebit = Σcredit per currency, ≥2 lines, each line debit XOR credit > 0.
   Enforced by a deferred constraint trigger at commit.
3. Posted journals and lines are immutable (trigger blocks UPDATE/DELETE). Correction = reversal journal
   referencing the original + new journal.
4. Posting date must fall in an **open** accounting period for that organisation; closed period → 409.
5. Every journal line carries `branch_id` (accounting dimension) and optional `activity_id`, `cost_centre_id`.
6. Posting happens inside the same DB transaction as the business document (invoice, payment…).
7. Idempotency: payment creation requires an `Idempotency-Key`; unique `(source, external_ref)` blocks
   duplicate gateway payments.
8. Refunds and credit notes require `finance.refund.approve` by a different user than the requester.
9. Every document keeps original references (invoice ↔ payment allocations ↔ receipts ↔ journals).
10. Reports are computed from ledger lines, and a reconciliation test asserts AR subledger = AR control account.

## Arithmetic

Use `decimal.js` (or Prisma.Decimal) everywhere; round only at document line level using the currency's
minor units (AED = 2) with banker's rounding **only if** approved (default: half-up, OD-012).

## Never

Import historical balances as payments (use opening-balance journals); delete a posted document;
mark a gateway payment successful from a browser redirect.
