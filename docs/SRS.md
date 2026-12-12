# Software Requirements Specification — Red Belt Academy ERP

| | |
|---|---|
| Version | 0.1 DRAFT — derived, not yet approved |
| Date | 2026-12-12 |
| Sources | **MP** = CoreSoft master execution prompt (§ refs); **MB** = Multi-branch architecture brief |
| Status | The client's approved SRS / Technical Architecture plan were not available (OD-001). When provided, this document will be reconciled and every conflict logged in OPEN-DECISIONS.md. |

Priority: **M** must (MVP), **S** should (release 1), **C** could (later). "Open" = depends on an open decision.

## 1. Purpose and scope

One centralised, cloud-hosted, responsive web ERP for all internal operations of Red Belt Academy across
a dynamically configurable number of branches. No separate parent, student or coach apps (MP §1).
Planning figures — 1,500+ students, 20+ coaches, 10+ activities — are capacity targets, not limits.

## 2. Users

Owner/Director, General Manager, Branch Manager, Receptionist, Coach/Instructor, Accountant, HR/Payroll,
Inventory Administrator, Auditor (MP §8). Roles are configurable; requirements below refer to permissions.

## 3. Functional requirements

### 3.1 Branches (BRN)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| BRN-001 | Authorised admins create branches with code, name, address, contact, timezone, currency, opening date. No limit on count. | M | MB, MP §5 |
| BRN-002 | Edit branch details; changes audited. | M | MB |
| BRN-003 | Activate/deactivate a branch with reason; deactivation never deletes data; inactive branches stay reportable. | M | MB |
| BRN-004 | Assign branch managers, receptionists, coaches and other employees through assignment records with dates. | M | MB |
| BRN-005 | Configure activities/programmes offered per branch. | M | MB |
| BRN-006 | Configure facilities per branch. | M | MB |
| BRN-007 | Configure branch-level fee structures where authorised (overrides organisation defaults). | M | MB |
| BRN-008 | Branch reports, selected-branch comparison and consolidated reports. | M | MB |
| BRN-009 | No code change needed to open a branch: no hardcoded branch count, name, id or branch-specific logic. | M | MB |

### 3.2 Security & access (SEC)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| SEC-001 | Configurable role-based permissions covering view, create, edit, approve, finalise, export, delete (only where authorised), manage settings. | M | MP §8 |
| SEC-002 | Role assignments are organisation-wide or per branch; a user may hold different roles at different branches. | M | MB |
| SEC-003 | Branch scope enforced in backend services and database queries; frontend filtering is never relied on. | M | MB, MP §8 |
| SEC-004 | Coaches access only assigned classes and permitted student information. | M | MB |
| SEC-005 | Accountants do not automatically receive HR or administration access. | M | MP §8 |
| SEC-006 | Auditor: read-only within authorised scope. | M | MB |
| SEC-007 | Secure authentication: hashed passwords, session management, secure reset, rate limiting, MFA for privileged roles (Open: OD-018). | M | MP §10 |
| SEC-008 | Audit log of all create/update/approve/finalise/export actions with user, time, branch, before/after. | M | MP §6.9, §10 |
| SEC-009 | Medical/safety, HR, payroll and financial data restricted by dedicated permissions. | M | MP §6.2, §6.11 |
| SEC-010 | OWASP Top 10 controls (input validation, output encoding, CSRF, headers, secure cookies, upload checks). | M | MP §10 |

### 3.3 Students (STU) and guardians (GRD)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| STU-001 | Create student records with unique, human-readable student ID. | M | MP §6.2 |
| STU-002 | Profile: name, DOB, gender, contact, address, photo, notes, documents. | M | MP §6.2 |
| STU-003 | Emergency contacts. | M | MP §6.2 |
| STU-004 | Medical and safety information with restricted access. | M | MP §6.2 |
| STU-005 | Enrolments per branch × programme; a student may hold enrolments at several branches. | M | MB |
| STU-006 | Attendance history, fee history, registration and withdrawal history on the profile. | M | MP §6.2 |
| STU-007 | Duplicate detection on create/import. | M | MP §6.2 |
| STU-008 | Controlled merge of duplicate records (authorised, audited, reversible references kept). | S | MP §6.2 |
| GRD-001 | Guardians stored separately from students; many students per guardian; many guardians per student. | M | MP §6.3 |
| GRD-002 | Relationship flags per link: primary contact, billing contact, emergency contact, pickup authorised. | M | MP §6.3 |
| GRD-003 | No parent portal. | M | MP §1, §6.3 |

### 3.4 Activities & programmes (ACT)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| ACT-001 | Configurable activities (initial list: Karate, Taekwondo, Kung Fu, Kalari, MMA, Kickboxing, Badminton, Inline skating, Roller skating) — data, not code. | M | MP §1, §6.4 |
| ACT-002 | Programmes, levels, age groups, class types, skill categories configurable. | M | MP §6.4 |
| ACT-003 | Rank/grade progression per activity (e.g. belts) | S, Open OD-005 | inferred |

### 3.5 Classes & timetable (CLS)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| CLS-001 | Create classes with branch, programme, coach(es), facility, capacity. | M | MP §6.5 |
| CLS-002 | Recurring schedules and one-time classes; sessions generated from schedules. | M | MP §6.5 |
| CLS-003 | Cancel and reschedule sessions with reason; notify affected guardians (via NTF). | M | MP §6.5 |
| CLS-004 | Enrol students into classes within capacity; waiting list when full. | M | MP §6.5 |
| CLS-005 | Coach availability. | S | MP §6.5 |
| CLS-006 | Conflict detection preventing coach, facility and class double-booking. | M | MP §6.5 |

### 3.6 Attendance (ATT)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| ATT-001 | Record attendance per session: present, absent, late, excused. | M | MP §6.6 |
| ATT-002 | Class register with bulk entry. | M | MP §6.6 |
| ATT-003 | Corrections with mandatory reason; user + timestamp tracked; history kept. | M | MP §6.6 |
| ATT-004 | Duplicate attendance entries prevented. | M | MP §6.6 |
| ATT-005 | Restrictions: coaches → assigned classes; receptionists → authorised branches. | M | MP §6.6 |
| ATT-006 | Attendance reports and history. | M | MP §6.6 |
| ATT-007 | PWA offline attendance: view cached schedules/class lists, record offline, queue, show sync status, UUID + device metadata, duplicate/conflict handling, server validation, audit. | S | MP §6.6 |
| ATT-008 | Offline mode excludes all financial, refund, payroll and approval actions. | M | MP §6.6 |

### 3.7 Membership & fees (MEM)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| MEM-001 | Membership plans (monthly, quarterly, annual, as configured), registration fees. | M | MP §6.7 |
| MEM-002 | Discounts, sibling discounts, promotions — rules Open (OD-009). | M | MP §6.7 |
| MEM-003 | Pause, suspension, renewal, expiry, cancellation lifecycle. | M | MP §6.7 |
| MEM-004 | Refund rules — Open (OD-010). | M | MP §6.7 |
| MEM-005 | Proration — Open (OD-008). | M | MP §6.7 |
| MEM-006 | Outstanding balances and fee reminders. | M | MP §6.7 |

### 3.8 Admissions & CRM (CRM)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| CRM-001 | Enquiries with lead source, branch, activity interest, assigned employee. | S | MP §6.8 |
| CRM-002 | Trial classes, follow-ups, reminders, lead history. | S | MP §6.8 |
| CRM-003 | Convert enquiry to student + guardian + enrolment without retyping. | S | MP §6.8 |
| CRM-004 | Lost-lead reasons and conversion reports. | S | MP §6.8 |

### 3.9 Finance & accounting (FIN)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| FIN-001 | Configurable chart of accounts. | M | MP §6.9 |
| FIN-002 | Double-entry journals; posted journals must balance. | M | MP §6.9 rule 1 |
| FIN-003 | Transactional posting. | M | rule 2 |
| FIN-004 | Posted transactions immutable; corrections by reversal/adjustment. | M | rules 3–4 |
| FIN-005 | Student invoices, receipts, payment allocation, credit notes. | M | MP §6.9 |
| FIN-006 | Refunds with authorisation. | M | rule 7 |
| FIN-007 | Expenses, suppliers, accounts payable. | M | MP §6.9 |
| FIN-008 | Bank and cash accounts; cash reconciliation. | M | MP §6.9 |
| FIN-009 | Accounting periods; closed periods protected. | M | rule 8 |
| FIN-010 | Branch accounting dimension on every ledger line. | M | MB |
| FIN-011 | Trial balance, P&L, balance sheet, cash flow; reconcile to ledger. | M | rule 10 |
| FIN-012 | Duplicate payment prevention. | M | rule 6 |
| FIN-013 | Every financial action auditable; original references retained. | M | rules 5, 9 |
| FIN-014 | Controlled Excel import/export of financial data. | M | MP §6.9 |
| FIN-015 | Provider-neutral accounting software export adapter. | C | MP §6.9 |
| FIN-016 | VAT handling — Open (OD-011). | M | inferred (UAE) |

### 3.10 Payment gateway (PGW)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| PGW-001 | Provider-independent interface: initiate, status, refund. | S | MP §6.10 |
| PGW-002 | Webhooks with signature verification, idempotency, replay protection. | S | MP §6.10 |
| PGW-003 | Payment success only from verified server-side confirmation, never browser redirect. | M | MP §6.10 |
| PGW-004 | Pending/failed payment handling; reconciliation with settlement reports. | S | MP §6.10 |

### 3.11 Staff & coaches (HR)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| HR-001 | Employee and coach profiles, employment info, status, emergency contacts, documents. | M | MP §6.11 |
| HR-002 | Branch assignments (multi-branch), activities and qualifications. | M | MB, MP §6.11 |
| HR-003 | Availability and class allocations. | S | MP §6.11 |
| HR-004 | Leave and staff attendance. | S | MP §6.11 |
| HR-005 | Sensitive HR information restricted. | M | MP §6.11 |

### 3.12 Payroll (PAY)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| PAY-001 | Compensation: fixed monthly, hourly, per-class, commission, allowances, deductions, leave adjustments, other approved adjustments. | M | MP §6.12 |
| PAY-002 | Workflow Draft → Review → Approval → Finalisation → Payslip. | M | MP §6.12 |
| PAY-003 | Finalised payroll immutable. | M | MP §6.12 |
| PAY-004 | Payslips, salary history, payroll reports. | M | MP §6.12 |
| PAY-005 | Payroll cost allocated to branches. | M | MB |
| PAY-006 | Journal integration. | M | MP §6.12 |
| PAY-007 | WPS / statutory compliance — requires adviser confirmation (OD-014). | S | MP §6.12 |

### 3.13 Facilities (FAC)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| FAC-001 | Facilities/courts per branch; bookable slots. | S | MP §6.13 |
| FAC-002 | Internal and authorised external bookings, pricing, cancellations. | S | MP §6.13 |
| FAC-003 | Coach/referee allocation to bookings. | C | MP §6.13 |
| FAC-004 | Conflict prevention (no overlapping bookings). | M | MP §6.13 |

### 3.14 Inventory (INV)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| INV-001 | Items, categories, suppliers. | S | MP §6.14 |
| INV-002 | Purchases, receipts, issues, adjustments, transfers between branches. | S | MP §6.14 |
| INV-003 | Branch-level stock from an append-only movement ledger. | S | MP §6.14, MB |
| INV-004 | Reorder levels; valuation (method Open OD-013). | S | MP §6.14 |

### 3.15 Notifications (NTF)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| NTF-001 | Integration-ready WhatsApp (official API) and email services with templates. | S | MP §6.15 |
| NTF-002 | Fee reminders, admission follow-ups, class, attendance, booking, payment notifications, admin alerts. | S | MP §6.15 |
| NTF-003 | Opt-in/out and send log; no real sends without approval. | M | MP §17 |

### 3.16 Reports & dashboard (RPT)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| RPT-001 | Executive dashboard: active students, admissions, attendance, revenue collected, outstanding, expenses, branch performance, today's classes, coach utilisation, pending approvals, alerts; filters date/branch/activity. | M | MP §6.1 |
| RPT-002 | Reports: students, admissions, attendance, fees, revenue, outstanding, expenses, P&L, branch, coach, payroll, inventory, facility utilisation. | M | MP §6.16 |
| RPT-003 | Filters: branch (single/multi/all), date range, activity; historical including inactive branches. | M | MB |
| RPT-004 | Controlled exports (permission `report.export`, audited). | M | MP §6.16 |

### 3.17 Data migration (MIG)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| MIG-001 | Import pipeline: profile, map, validate, preview, approve, commit, rollback where possible, reconcile. | M | MP §11 |
| MIG-002 | Rejected rows recorded with reasons; nothing discarded silently. | M | MP §11 |
| MIG-003 | Historical balances imported as opening balances, never as payments. | M | MP §11 |
| MIG-004 | Test migration before production migration. | M | MP §11 |

### 3.18 UI/UX (UX)
| ID | Requirement | Pri | Source |
|---|---|---|---|
| UX-001 | Premium minimal design system (tokens + shared components) defined before full build. | M | MP §7 |
| UX-002 | Collapsible sidebar navigation with progressive disclosure. | M | MP §7.4 |
| UX-003 | Desktop-first, tablet-friendly, mobile-responsive. | M | MP §1 |
| UX-004 | WCAG 2.2 AA contrast, keyboard navigation, visible focus. | M | MP §7.5 |
| UX-005 | Ten initial screens prototyped and reviewed before full build. | M | MP §7.6 |

## 4. Non-functional requirements (NFR)
| ID | Requirement | Source |
|---|---|---|
| NFR-001 | Proposed availability 99.9% monthly (target, not guarantee) | MP §15 |
| NFR-002 | Proposed RPO ≤ 15 min, RTO ≤ 4 h | MP §15 |
| NFR-003 | p95 API latency < 500 ms for common reads at 2× planning volumes (proposed) | proposed |
| NFR-004 | Separate dev, staging, production with separate credentials and data | MP §15 |
| NFR-005 | Automated backups with tested restores | MP §9, §15 |
| NFR-006 | Structured logging, error tracking, uptime monitoring | MP §9 |
| NFR-007 | Precise monetary types; no floating point money | MP §9 |
| NFR-008 | Consistent time zones (branch timezone, UTC storage) and currencies | MP §9 |
| NFR-009 | English UI; Arabic/RTL readiness — Open (OD-019) | inferred (UAE) |
