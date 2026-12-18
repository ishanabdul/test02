# Roll back a bad release

Database changes only ever add (expand first, remove much later), so the previous version keeps working
on the newer database.

1. Find the last good version: `git log --oneline -5`.
2. `git checkout <good commit> && docker compose build && docker compose up -d`.
3. Check `docker compose ps` and sign in.
4. Never undo a database migration by hand. If a migration itself is wrong, fix it with a new
   migration in a new release, with the owner's approval.
5. Note the rollback and its reason in docs/RELEASE-LOG.md.

Tip: tag each image before updating (`docker tag redbelt-erp:latest redbelt-erp:before-<date>`) and set
`IMAGE_TAG=before-<date>` in `.env` to go back without rebuilding.
