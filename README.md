# Red Belt Academy ERP

Centralised, cloud-hosted, multi-branch academy management ERP for Red Belt Academy (UAE),
developed by CoreSoft Technologies LLC.

**Status:** Phases 3 to 11 built and tested (academy operations, finance, payroll, bookings, stock,
messages and online payments in test mode, data import, deployment package). Not deployed anywhere yet.
See [docs/CURRENT-STATE.md](docs/CURRENT-STATE.md).

Quick start (Node 22, pnpm 10, PostgreSQL 16 binaries or Docker):

```bash
pnpm install
pnpm db:dev:start                       # Postgres on 127.0.0.1:55433
cp apps/api/.env.example apps/api/.env
pnpm db:dev:bootstrap                   # migrate + roles + sample branches + owner (prints a one-time password)
pnpm --filter @redbelt/api dev          # API on http://localhost:4000/api/v1
pnpm test && pnpm test:integration
```

| Area                          | Where                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Current state & how to resume | [docs/CURRENT-STATE.md](docs/CURRENT-STATE.md)                                                                                 |
| Requirements                  | [docs/SRS.md](docs/SRS.md), [docs/BUSINESS-RULES.md](docs/BUSINESS-RULES.md), [docs/OPEN-DECISIONS.md](docs/OPEN-DECISIONS.md) |
| Architecture                  | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE.md](docs/DATABASE.md), [docs/SECURITY.md](docs/SECURITY.md)       |
| Roadmap                       | [docs/IMPLEMENTATION-ROADMAP.md](docs/IMPLEMENTATION-ROADMAP.md)                                                               |
| Design system & prototypes    | [design/](design/README.md) — open `design/index.html`                                                                         |
| Database integrity spike      | `database/spikes/run_spike.sh` (needs PostgreSQL 16 binaries)                                                                  |
| Running on a server           | [infrastructure/README.md](infrastructure/README.md)                                                                           |
| Instructions for Claude Code  | [CLAUDE.md](CLAUDE.md), `.claude/skills/redbelt-*`                                                                             |
