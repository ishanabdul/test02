# Deployment

_Status: evaluation — no infrastructure has been provisioned and no paid commitment made._

**Deployment package (Phase 11, 2026-12-18):** `infrastructure/` holds one container image
(`Dockerfile`), a single-server setup (`compose.yaml`: PostgreSQL 16, migrate job, API, web, Caddy for
HTTPS), backup and restore scripts, and runbooks. Step-by-step guide: `infrastructure/README.md`. It was
built and run in a test environment only (all services healthy, HTTPS sign-in, backup and restore).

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

Two database roles per environment:
- **Owner** (`MIGRATION_DATABASE_URL`): runs `prisma migrate deploy` and the seed. Never given to the API.
- **`redbelt_app`** (`DATABASE_URL`): created by the first migration with NOLOGIN; the operator sets its
  LOGIN password from the secret store once per environment (`ALTER ROLE redbelt_app LOGIN PASSWORD …`).
  No BYPASSRLS, no DELETE/TRUNCATE.

First-owner bootstrap: run the seed **interactively** with `SEED_OWNER_EMAIL` set. It prints a one-time
temporary password to the terminal, so never run it in CI or anywhere logs are kept. The owner must change it
at first sign-in. Never set `SEED_SAMPLE=true` in staging or production (the seed refuses in production).

## 5a. API runtime settings
- `TRUST_PROXY_HOPS` must equal the number of proxies/load balancers in front of the API. Otherwise every
  request appears to come from the load balancer, and the per-IP login rate limit becomes one limit shared
  by all users.
- **Client IP when the web app proxies the API (verified 2026-12-12).** The browser calls `/api/v1/*` on the
  web origin and Next.js forwards it to the API. Next.js passes the browser's `X-Forwarded-For` header
  through **unchanged and does not add the client address** (tested with an echo server). Therefore:
  - Next.js must never be exposed directly. Put a reverse proxy / load balancer in front that **appends**
    the real client IP to `X-Forwarded-For`, and set `TRUST_PROXY_HOPS=1` on the API (the one trusted hop is
    the Next.js server; the right-most entry, written by the load balancer, is the client).
  - Alternatively route `/api/v1/*` from the load balancer straight to the API (also `TRUST_PROXY_HOPS=1`).
  - With `TRUST_PROXY_HOPS=0` behind Next.js every user is recorded as the Next.js server (local dev only).
    Trusting more hops than really exist lets clients fake their IP.
  - Account lockout (5 failures → 15 min) is per account and does not depend on the IP.

## 5b. Web app settings
- `API_URL` (server-side only) is where Next.js forwards `/api/v1/*`. It is read at **build time**: Next.js
  writes rewrite targets into the build output. Build the web app per environment with the right `API_URL`,
  or the build will forward to the wrong API. `NEXT_TELEMETRY_DISABLED=1` is set in the package scripts.
- The web origin (scheme + host + port) must be listed in the API's `WEB_ORIGINS`.
- Rate limiting is in memory per instance; a shared Redis store is needed before running more than one
  instance.
- `WEB_ORIGINS` lists the exact web origins (scheme + host + port) allowed to make state-changing calls.

## 6. Domain & TLS
Client-owned domain (e.g. `erp.<client-domain>`); DNS records created by client or with delegated access;
managed certificates with auto-renew.

## 7. Secret rotation
Database credentials and provider keys rotated at least annually and on staff change; rotation runbook
in `infrastructure/runbooks/` (Phase 11).
