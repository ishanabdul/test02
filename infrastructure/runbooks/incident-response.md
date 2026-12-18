# Something is wrong

1. **Is it up?** `docker compose ps`. If `api` is unhealthy, `docker compose logs --tail 200 api`.
   A database problem shows as "Database unavailable" at `https://<domain>/api/v1/health`.
2. **Restart** a single service: `docker compose restart api` (or `web`, `proxy`). Data is not affected.
3. **Disk full?** `df -h`. Old backups beyond the off-server copy can be removed; never delete the
   `pgdata` volume.
4. **Bad release?** See [rollback-release.md](rollback-release.md).
5. **Wrong or lost data?** Stop and do not "fix" rows by hand. Financial, attendance and audit
   history is never deleted or edited; corrections go through the app (reversals, corrections) or a
   restored copy ([restore-database.md](restore-database.md)).
6. **Possible break-in?** Disable the affected users in the app, rotate secrets
   ([rotate-secrets.md](rotate-secrets.md)), keep logs and backups, check the Audit log, and tell the
   owner. Personal-data breaches may have to be reported under UAE law (legal advice, OD-015).
7. Write down what happened, when, and what was done in docs/RELEASE-LOG.md.

Contacts: fill in before go-live (Red Belt owner, CoreSoft on-call, hosting provider support).
