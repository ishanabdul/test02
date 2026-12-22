# Disaster Recovery

_Proposed targets (MP §15), not guarantees: availability 99.9%/month, RPO ≤ 15 min, RTO ≤ 4 h.
They must be validated on the chosen infrastructure by a timed restore test before go-live._

## 1. Backups
| Asset | Method | Frequency / retention (proposed) |
|---|---|---|
| PostgreSQL | Managed automated snapshots + continuous WAL archiving (PITR) | Daily snapshot, 35 days PITR; monthly snapshot retained 12 months (confirm with OD-015) |
| PostgreSQL logical | `pg_dump` to separate account/region, encrypted | Weekly, 13 weeks |
| Object storage | Versioning + cross-region replication | Continuous; versions 90 days |
| Config / IaC | Git | Every change |
| Secrets | Secrets manager with replication | Continuous |

Backups are encrypted, stored in a separate account with restricted delete permissions (protection
against ransomware/accidental deletion).

## 2. Scenarios
| Scenario | Response | Expected RPO/RTO |
|---|---|---|
| App instance failure | Load balancer health checks replace instance | 0 / minutes |
| Bad deploy | Roll back to previous image; migrations are expand-only | 0 / < 30 min |
| Accidental data change | PITR restore to a new instance, extract affected rows, reconcile via audit log | ≤ 15 min / ≤ 4 h |
| Database AZ failure | Multi-AZ automatic failover | ~0 / minutes |
| Region outage | Restore from cross-region backup into secondary region; DNS switch | ≤ 15 min (WAL shipping) or ≤ 24 h (daily dump) — **depends on chosen setup; decide with cost** |
| Credential compromise | Rotate secrets, revoke sessions, review audit log, notify per legal advice | — |

## 3. Restore testing
Quarterly: restore latest PITR into staging, run integrity checks (ledger balanced, row counts, trial
balance equals pre-restore report), record duration against RTO in RELEASE-LOG.

## 4. Runbooks (Phase 11, written 2026-12-18)
`infrastructure/runbooks/`: restore-database.md, rollback-release.md, rotate-secrets.md,
incident-response.md (contact list to fill in before go-live). For the single-server setup,
`infrastructure/backup.sh` (nightly `pg_dump`, checked, 14 days kept) and `infrastructure/restore.sh`
(restores into a new database only, then checks the ledger balances) were tested on 2026-12-18.
