# Running Red Belt ERP on a server

This folder runs the whole system on **one Linux server** with Docker: database, API, web app and an
HTTPS front door (Caddy, which gets the certificate by itself). It suits a sales demo, a staging site
for Red Belt's trial, or a small first production. **Choosing and paying for hosting is the owner's
decision (OD-017); nothing here has been bought or deployed.**

For a larger production setup, run the same image on a cloud container service with a managed
PostgreSQL 16 (automatic backups and point-in-time recovery) instead of the `db` service
(docs/DEPLOYMENT.md, docs/DISASTER-RECOVERY.md).

## What runs

| Service   | What it is                                                                           |
| --------- | ------------------------------------------------------------------------------------ |
| `db`      | PostgreSQL 16, data in the `pgdata` volume                                           |
| `migrate` | Runs once on every start: applies database changes, sets the app's database password |
| `api`     | The NestJS API (port 4000 inside the network only)                                   |
| `web`     | The Next.js web app (port 3000 inside the network only)                              |
| `proxy`   | Caddy on ports 80/443: HTTPS, forwards to `web`                                      |

Only ports 80 and 443 are open to the internet. The database is never exposed.

## First setup (about 30 minutes)

1. A server with Docker installed (2 vCPU, 4 GB RAM, 40 GB disk is enough to start), and a domain name
   (e.g. `erp.redbelt.ae`) whose DNS points at the server.
2. Copy the repository to the server, e.g. `/opt/redbelt`.
3. `cd /opt/redbelt/infrastructure && cp .env.example .env`, then edit `.env`:
   - `SITE_ADDRESS`: the domain name.
   - `POSTGRES_PASSWORD`, `APP_DB_PASSWORD`: two different long random values (`openssl rand -hex 32`).
   - Keep `PAYMENT_PROVIDER=off` (no real payment provider yet).
   - `chmod 600 .env`. Never commit or email this file.
4. Build and start: `docker compose build && docker compose up -d`.
   Behind a company proxy that inspects HTTPS, add its certificate:
   `docker build --secret id=extra_ca,src=proxy-ca.crt -f Dockerfile -t redbelt-erp ..`
5. Check: `docker compose ps` shows `api` healthy and `migrate` exited (0); open `https://<domain>`.
6. Create the first owner (run it yourself in a terminal; the password is printed once and must not
   end up in any log):
   ```
   set -a; . ./.env; set +a
   docker compose run --rm --no-deps \
     -e MIGRATION_DATABASE_URL="postgresql://postgres:${POSTGRES_PASSWORD}@db:5432/redbelt" \
     -e SEED_OWNER_EMAIL=owner@redbelt.ae migrate node apps/api/dist/seed/seed.js
   ```
   Sign in with that email and the temporary password; the system asks for a new password at once.
7. Set up the nightly backup (below) before entering real data.

### Demo site with sample branches

For a sales demo only, add the fictional sample branches by running the step 6 command with
`-e NODE_ENV=development -e SEED_SAMPLE=true` as well. The seed refuses this in production mode on
purpose. A demo site may set `PAYMENT_PROVIDER=sandbox` to show the test checkout; it is labelled as a
test everywhere and must never be used with real customers.

## Everyday operations

| Task                       | Command (in `infrastructure/`)                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| See status                 | `docker compose ps`                                                                       |
| Read logs                  | `docker compose logs -f api` (JSON; passwords, tokens and medical fields are redacted)    |
| Back up now                | `./backup.sh`                                                                             |
| Restore a backup to a copy | `./restore.sh backups/<file>.dump redbelt_restore_<date>`                                 |
| Install an update          | `git pull && docker compose build && docker compose up -d` (migrations run by themselves) |
| Stop everything            | `docker compose stop` (data is kept)                                                      |

Never run `docker compose down -v`: `-v` deletes the database volume.

## Backups

`./backup.sh` writes a compressed, checked copy of the database to `backups/` and keeps 14 days.
Schedule it nightly with cron:

```
15 2 * * *  cd /opt/redbelt/infrastructure && ./backup.sh >> backup.log 2>&1
```

A backup on the same server is lost with the server. Copy `backups/` daily to separate storage (a
different provider or account), encrypted. Test a restore every quarter
([runbooks/restore-database.md](runbooks/restore-database.md)).

## Runbooks

- [Restore the database](runbooks/restore-database.md)
- [Roll back a bad release](runbooks/rollback-release.md)
- [Change passwords and secrets](runbooks/rotate-secrets.md)
- [Something is wrong (incident)](runbooks/incident-response.md)

## Checked on 2026-12-18

Built and run in a test environment, not on a real server: image build, all five services healthy,
migrations applied, owner created, sign-in over HTTPS with the secure `__Host-` cookie, security
headers (HSTS, CSP, frame blocking), backup written and restored into a new database, restore over
the live database refused. The image is about 1.8 GB; slimming it is a later improvement.
