# Gate G1 review — architecture, design direction, open decisions, roadmap

_Prepared 2026-12-12 for the project owner. Plain-language summary; detail is in the linked documents._

## 1. Where we are
Steps 1–8 of the execution sequence are complete as **drafts**. No application code has been written —
by design: the master prompt requires approval before implementation, and the client's approved
requirements documents have not been received yet.

| Step | Output | Status |
|---|---|---|
| 1 Repository audit | PROJECT-AUDIT, CURRENT-STATE | Done — repository was empty (greenfield) |
| 2 Skills audit | ENGINEERING-TOOLING-INVENTORY | Done |
| 3 Tooling | superpowers reviewed (safe, recommended); Anthropic skills already present | Install is an owner action |
| 4 Project skills | CLAUDE.md + 10 `redbelt-*` skills | Done |
| 5 Requirements inspection | No SRS / TAIP / Excel available | **Blocked on OD-001** |
| 6 Business analysis | SRS (122 requirement ids), business rules, 24 open decisions, risk register, traceability | Draft |
| 7 Architecture | Architecture, database, API, security, deployment, DR; database spike **22/22 passing** | Draft |
| 8 UI/UX | Design system + 10 screens, checked at 3 screen sizes | Draft |

## 2. Decisions I need from you (in priority order)

| # | Decision | My recommendation | Why it matters |
|---|---|---|---|
| 1 | **OD-001** Share the approved SRS, technical plan, amendments and sample Excel files | Send documents; Excel via a private channel (not GitHub) | Current requirements are reconstructed from your prompt; real rules may differ |
| 2 | **OD-003** Approve the technology stack | Next.js + NestJS + PostgreSQL + Prisma, one modular application | Fixes the foundation for all later work. Common, well-supported tools; easy to hire for |
| 3 | **OD-020** Approve the release plan | R1 "Operate" (branches, students, classes, attendance, invoicing, payments, ledger) → R2 "Control" (expenses, refunds, reconciliation, payroll, offline) → R3 "Grow" (CRM, facilities, inventory, WhatsApp, gateway) | Gets daily operations live first; finance controls follow closely |
| 4 | **Design direction** | Approve or comment on the screens (see §4) | Everything else will be built in this style |
| 5 | **OD-008 – OD-013, OD-023** Finance rules (proration, discounts, refunds, VAT, rounding, revenue recognition) | Have your accountant review BUSINESS-RULES §Finance | These are blocking for Phase 5; I will not guess them |
| 6 | **OD-017 / OD-015** Hosting & data residency | AWS UAE or Azure UAE region; get quotes | Cost and legal; no money spent yet |
| 7 | **OD-021 / OD-022** Payment gateway, WhatsApp/email providers | Decide by Phase 8 | Interfaces are designed provider-neutral |

All 24 decisions with defaults: [OPEN-DECISIONS.md](OPEN-DECISIONS.md).

## 3. Architecture in one page
- **One web application** for all roles; no separate parent/coach apps.
- **Branches are data.** Opening a branch is a form in Settings. Nothing in the code knows how many
  branches exist or what they are called.
- **Permissions are enforced on the server and in the database**, four layers deep. Proven in the spike:
  a user scoped to 2 of 5 branches sees only those 2; a newly created branch is automatically visible to
  organisation-wide users and invisible to others; an unscoped connection sees nothing.
- **Real double-entry accounting.** The database itself refuses unbalanced journals, edits to posted
  entries, and postings into closed months. Corrections are reversals. Proven in the spike.
- **People span branches**: a student can be enrolled at several branches, a coach can work at several,
  payroll cost is split across branches.
- Detail: [ARCHITECTURE.md](ARCHITECTURE.md), [DATABASE.md](DATABASE.md), [SECURITY.md](SECURITY.md).

## 4. Design direction
Premium, quiet, operational: warm white, stone greys, charcoal text, one deep Red Belt red used sparingly.
Open `design/index.html` (or see `design/screenshots/`). Highlights:
- Dashboard compares branches with a consolidated total row.
- Student records show enrolments across branches; medical information is visibly restricted.
- Registration detects likely duplicates and reuses guardians for siblings.
- Coaches get a simplified navigation and a phone-friendly register that works offline.
- Recording a payment previews the exact ledger entry before posting.

Please confirm or supply: official logo, brand colour, Arabic requirement (OD-019).

## 5. What happens after approval
Phase 0 completion (monorepo scaffold, CI) → Phase 3 core foundation: authentication, roles and
permissions, branch management, audit log, with automated cross-branch security tests from day one.
See [IMPLEMENTATION-ROADMAP.md](IMPLEMENTATION-ROADMAP.md).

## 6. Risks worth your attention
Top risks: missing approved requirements (R-001), unapproved finance rules (R-002), cross-branch data
exposure (R-003, mitigated by design and tests), Excel data quality (R-005), UAE compliance (R-006 —
needs your advisers). Full list: [RISK-REGISTER.md](RISK-REGISTER.md).

## 7. Actions needed outside this session
1. **GitHub access**: pushing to `ishanabdul/test02` failed (403 — the Claude GitHub App doesn't have
   access to this repository). Reconnect GitHub at claude.ai and make sure the Claude GitHub App is
   installed on the repository. All work is committed locally on branch `claude/dazzling-hawking-vwma8g`.
2. Optional: install the superpowers plugin in your local Claude Code (instructions in the tooling inventory).
3. Optional: install Impeccable if you want it inventoried; it is not present in this environment.
