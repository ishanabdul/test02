# Deployment

_Status: evaluation — no infrastructure has been provisioned and no paid commitment made._

## 1. Environments
| Env | Purpose | Data | Access |
|---|---|---|---|
| Development | Local + CI | Synthetic seeds only | Developers |
| Staging | UAT, migration rehearsals, security scans | Synthetic or anonymised copies (never raw production PII without approval) | CoreSoft + client testers |
| Production | Live | Real | Client users; CoreSoft break-glass with audit |

Separate cloud accounts/projects, databases, secrets and credentials per environment.

## 2. Hosting evaluation (to be confirmed with current provider pricing and the client — OD-017)

Prices change and must be obtained from each provider's calculator at decision time; none are quoted here.

| Criterion | AWS (me-central-1, UAE) | Azure (UAE North, Dubai) | Oracle Cloud (Dubai / Abu Dhabi) | PaaS without UAE region (e.g. Render, Railway, DigitalOcean) |
|---|---|---|---|---|
| In-country data residency | Yes | Yes | Yes | No |
| Managed PostgreSQL 16 with PITR | RDS / Aurora PostgreSQL | Azure Database for PostgreSQL Flexible Server | OCI Database with PostgreSQL | Yes (outside UAE) |
| Container hosting | ECS Fargate / App Runner availability to verify in region | Container Apps / App Service | OKE / Container Instances | Simple |
| Latency to Sharjah/UAQ | Lowest (in-country) | Lowest | Lowest | Higher (Europe/India) |
| Operational simplicity | Medium | Medium | Medium-low | High |
| Ecosystem / hiring | Largest | Large | Smaller | — |

**Recommendation (subject to approval):** AWS me-central-1 or Azure UAE North, chosen on the client's
existing relationships and quoted cost. If data residency (OD-015) is confirmed as not required, a simpler
PaaS could reduce cost — decision for the owner.

## 3. Target topology (provider-neutral)
- Web (Next.js) and API (NestJS) as containers, ≥ 2 instances behind a managed load balancer with TLS.
- Worker container (BullMQ jobs).
- Managed PostgreSQL 16, Multi-AZ, automated backups + PITR, encrypted at rest.
- Managed Redis.
- Private object storage bucket (versioning, encryption, no public access).
- Secrets manager; KMS keys for field encryption.
- CDN for static assets; WAF with rate rules.
- Monitoring: metrics, logs, traces, uptime checks, error tracking, alert routing to CoreSoft on-call.

## 4. CI/CD (GitHub Actions)
1. PR: install (frozen lockfile) → lint → typecheck → unit → integration (Postgres service) → build →
   `pnpm audit` → migration check on empty DB and on previous-release snapshot → e2e (Playwright) on preview.
2. Merge to `main`: build images (tagged by commit SHA), SBOM, push to registry → deploy to staging →
   smoke tests.
3. Production: manual approval gate (owner/CoreSoft lead) → run migrations (expand/contract pattern) →
   blue/green or rolling deploy → smoke tests → automatic rollback on failed health checks.

## 5. Migrations
Expand → deploy → backfill → contract across releases; never destructive in the same release that
stops using a column. Irreversible migrations require explicit approval.

## 6. Domain & TLS
Client-owned domain (e.g. `erp.<client-domain>`); DNS records created by client or with delegated access;
managed certificates with auto-renew.

## 7. Secret rotation
Database credentials and provider keys rotated at least annually and on staff change; rotation runbook
in `infrastructure/runbooks/` (Phase 11).
