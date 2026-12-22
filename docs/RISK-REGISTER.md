# Risk Register

Scale: Likelihood (L) and Impact (I) 1–5; Score = L×I. Review at every phase gate.

| ID | Risk | Category | L | I | Score | Mitigation | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| R-001 | Approved SRS, Technical Architecture plan, amendments and Excel records are not available; requirements are derived from the master prompt only | Requirements | 5 | 5 | 25 | Draft SRS marked as derived; all consequential rules in OPEN-DECISIONS; reconcile when documents arrive (OD-001) | Owner / PM | Open |
| R-002 | Financial rules (refunds, proration, discounts, VAT, revenue recognition) implemented on assumptions | Finance | 4 | 5 | 20 | No finance posting rules coded until accountant signs off BUSINESS-RULES §Finance (OD-008–OD-013) | Owner + accountant | Open |
| R-003 | Branch-scope bypass (IDOR) exposes another branch's students, medical or financial data | Security | 3 | 5 | 15 | Scope enforced in repository layer + Postgres RLS as defence in depth; automated cross-branch denial tests for every endpoint | Tech lead | Open |
| R-004 | Ledger imbalance or mutation of posted entries | Finance integrity | 2 | 5 | 10 | DB constraint trigger: posted journals balanced and immutable; reversal-only corrections; property tests | Tech lead | Open |
| R-005 | Excel data quality (duplicates, missing fields, inconsistent balances) delays go-live | Migration | 4 | 4 | 16 | Staged import with preview, rejects file, reconciliation report; test migration before production | PM | Open |
| R-006 | UAE regulatory obligations (WPS payroll, VAT, PDPL data protection, record retention) mis-handled | Compliance | 3 | 5 | 15 | No compliance claims; owner to engage qualified advisers (OD-014, OD-015); configurable retention | Owner | Open |
| R-007 | Payment gateway / WhatsApp provider undecided → late integration surprises | Integration | 4 | 3 | 12 | Provider-independent ports; sandbox adapters; provider selection as open decision | Owner | Open |
| R-008 | Offline attendance creates duplicates/conflicts | Data integrity | 3 | 3 | 9 | Client UUID idempotency, unique (session, student), server-side validation, conflict queue | Tech lead | Open |
| R-009 | Scope size vs. delivery time — 16 modules | Delivery | 4 | 4 | 16 | Phased delivery with gates; MVP slice agreed with owner (OD-020) | PM | Open |
| R-010 | Design skills with conflicting rules (Taste Skill gate) degrade UI consistency | Tooling | 2 | 2 | 4 | Single design authority (`redbelt-ui-ux`); taste gate not armed | Tech lead | Mitigated |
| R-011 | Single-currency assumption breaks if a branch outside UAE opens | Architecture | 1 | 3 | 3 | Currency stored on every monetary record and branch; v1 restricts to org base currency | Tech lead | Mitigated by design |
| R-012 | Hosting region / data residency not decided | Infrastructure | 3 | 4 | 12 | Evaluate UAE-region providers (DEPLOYMENT.md); owner decision OD-017 | Owner | Open |
| R-013 | Key-person dependency: knowledge only in AI sessions | Maintainability | 3 | 3 | 9 | Everything committed: docs, CURRENT-STATE, ADRs in ARCHITECTURE.md | PM | Mitigated |
| R-014 | Sensitive data in logs or third-party AI/image tools | Privacy | 2 | 4 | 8 | Log redaction policy; never send client data to generation tools | Tech lead | Open |
