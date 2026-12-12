# Business Rules

Each rule is tagged:
- **[SRC]** stated in a source document (MP / MB) — implement as written.
- **[PROPOSED]** recommended default awaiting approval (see linked OD) — do **not** implement until approved,
  except where marked reversible.

## BR-BRN — Branches
| ID | Rule | Tag |
|---|---|---|
| BR-BRN-01 | Any number of branches may exist; adding one requires no code change. | SRC (MB) |
| BR-BRN-02 | A branch is never deleted. Deactivation records date, user and reason. | SRC (MB) |
| BR-BRN-03 | No new enrolments, sessions, invoices, bookings or stock receipts at an inactive branch. Historical records remain viewable, reportable and correctable (credit notes, reversals, attendance corrections) by authorised users. | PROPOSED (reversible) |
| BR-BRN-04 | Branch code is unique, immutable after first financial document (used in document numbers). | PROPOSED |
| BR-BRN-05 | Each branch has its own timezone (default Asia/Dubai) used to interpret business dates. | PROPOSED |
| BR-BRN-06 | Branch code and currency cannot be edited after creation (OD-025). | PROPOSED (implemented, reversible) |
| BR-BRN-07 | Staff assignments are never deleted; they end with an end date and reason. One current assignment per employee per branch; an employee may hold assignments at several branches. | PROPOSED (implemented) |

## BR-SEC — Access
| ID | Rule | Tag |
|---|---|---|
| BR-SEC-01 | Owner/Director: organisation-wide access. | SRC |
| BR-SEC-02 | Branch Manager: only assigned branches; not all branches by default. | SRC |
| BR-SEC-03 | Coach: only assigned classes and permitted student info. | SRC |
| BR-SEC-04 | Accountant: no HR or system administration by default. | SRC |
| BR-SEC-05 | Auditor: read-only within scope. | SRC |
| BR-SEC-06 | Maker–checker: the approver of a refund, payroll run, write-off, or import batch must differ from its creator. | PROPOSED (OD-010) |
| BR-SEC-07 | Records outside a user's scope are reported as "not found". | PROPOSED |

## BR-STU — Students & guardians
| ID | Rule | Tag |
|---|---|---|
| BR-STU-01 | A student may be enrolled at multiple branches and programmes simultaneously; each is a separate enrolment. | SRC (MB) |
| BR-STU-02 | A minor must have at least one guardian with phone before first enrolment. | PROPOSED |
| BR-STU-03 | Possible duplicate = same normalised name + DOB, or same guardian phone + similar name; user must confirm before creating. | PROPOSED |
| BR-STU-04 | Merge keeps the surviving record id; all references re-pointed; merged record retained as `merged_into`. | PROPOSED |
| BR-STU-05 | Withdrawal ends active enrolments with reason; history retained. | PROPOSED |

## BR-ATT — Attendance
| ID | Rule | Tag |
|---|---|---|
| BR-ATT-01 | Statuses: present, absent, late, excused. | SRC |
| BR-ATT-02 | One attendance record per student per session. | SRC |
| BR-ATT-03 | Corrections require a reason and keep the prior value. | SRC |
| BR-ATT-04 | Offline mode records attendance only — never finance, refunds, payroll or approvals. | SRC |
| BR-ATT-05 | Coach edit window: same day (OD-006). | PROPOSED |

## BR-CLS — Classes
| ID | Rule | Tag |
|---|---|---|
| BR-CLS-01 | A coach cannot be assigned to two sessions overlapping in time (any branch). | SRC |
| BR-CLS-02 | A facility cannot host two overlapping sessions/bookings. | SRC |
| BR-CLS-03 | Enrolment beyond capacity goes to the waiting list in FIFO order; promotion is offered, not automatic. | PROPOSED |

## BR-FIN — Finance (all [SRC] from MP §6.9 unless noted)
| ID | Rule | Tag |
|---|---|---|
| BR-FIN-01 | Every posted journal balances. | SRC |
| BR-FIN-02 | Posting is transactional with the source document. | SRC |
| BR-FIN-03 | Posted transactions cannot be overwritten or deleted. | SRC |
| BR-FIN-04 | Corrections by reversal or adjustment entries only. | SRC |
| BR-FIN-05 | Every financial action is audited. | SRC |
| BR-FIN-06 | Duplicate payments prevented (idempotency key + unique external reference). | SRC |
| BR-FIN-07 | Refunds require authorisation. | SRC |
| BR-FIN-08 | Closed periods are protected; reopening requires `finance.period.reopen` and is audited. | SRC + PROPOSED |
| BR-FIN-09 | Transactions keep original references. | SRC |
| BR-FIN-10 | Reports reconcile with the ledger. | SRC |
| BR-FIN-11 | Every ledger line carries a branch dimension. | SRC (MB) |
| BR-FIN-12 | Payment allocation order: oldest due invoice first unless user allocates manually. | PROPOSED |
| BR-FIN-13 | Overpayment held as customer credit (liability), not revenue. | PROPOSED |
| BR-FIN-14 | Invoice numbers: `INV-<branch code>-<sequence>`, gap-free per branch per year. | PROPOSED |
| BR-FIN-15 | Proration, discounts, VAT, rounding, revenue recognition: see OD-008, 009, 011, 012, 023. | OPEN |

## BR-PAY — Payroll
| ID | Rule | Tag |
|---|---|---|
| BR-PAY-01 | Workflow Draft → Review → Approval → Finalisation → Payslip. | SRC |
| BR-PAY-02 | Finalised payroll cannot be changed; corrections in a later period. | SRC |
| BR-PAY-03 | Payroll cost allocated to branches by sessions taught (per-class) or assignment percentage. | PROPOSED |
| BR-PAY-04 | No compliance claim (WPS etc.) without adviser confirmation. | SRC |

## BR-INV — Inventory
| ID | Rule | Tag |
|---|---|---|
| BR-INV-01 | Stock per branch = sum of movements; movements are append-only. | PROPOSED |
| BR-INV-02 | Transfer = paired out/in movements with one transfer reference; in-transit until received. | PROPOSED |
| BR-INV-03 | Stock may not go negative unless the item allows it. | PROPOSED |

## BR-MIG — Migration
| ID | Rule | Tag |
|---|---|---|
| BR-MIG-01 | Invalid rows are never discarded silently. | SRC |
| BR-MIG-02 | Historical balances never imported as new payments. | SRC |
| BR-MIG-03 | Unknown branch/activity in source data → reject row; never auto-create. | PROPOSED |
